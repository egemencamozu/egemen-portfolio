import { app, type HttpRequest } from '@azure/functions';
import { createHash, randomUUID } from 'node:crypto';
import { clean, get, query, upsert } from '../lib/cosmos.js';
import { coverInfo, type Media, type Post, type Project } from '../lib/content.js';
import { HttpError, handle, json, readJson, redirect } from '../lib/http.js';
import { presignDownload } from '../lib/s3.js';
import { email, str } from '../lib/validate.js';

const CACHE = { 'Cache-Control': 'public, max-age=60' };

async function covers(ids: string[]) {
  const wanted = [...new Set(ids.filter(Boolean))];
  if (!wanted.length) return new Map<string, Media>();
  const media = await query<Media>('media', 'ARRAY_CONTAINS(@ids, c.id)', [{ name: '@ids', value: wanted }]);
  return new Map(media.map((m) => [m.id, m]));
}

// ---------------- projects ----------------

app.http('projects-list', {
  methods: ['GET'],
  route: 'projects',
  authLevel: 'anonymous',
  handler: handle(async () => {
    const list = await query<Project>('project', 'c.published = true', [], 'ORDER BY c["order"] ASC');
    const media = await covers(list.map((p) => p.coverMediaId));
    return json(
      200,
      list.map(({ body: _body, ...p }) => ({ ...clean(p), cover: coverInfo(media.get(p.coverMediaId)) })),
      CACHE,
    );
  }),
});

app.http('projects-get', {
  methods: ['GET'],
  route: 'projects/{slug}',
  authLevel: 'anonymous',
  handler: handle(async (req) => {
    const [p] = await query<Project>('project', 'c.slug = @s AND c.published = true', [{ name: '@s', value: req.params.slug }]);
    if (!p) throw new HttpError(404, 'Project not found.');
    const media = await covers([p.coverMediaId]);
    return json(200, { ...clean(p), cover: coverInfo(media.get(p.coverMediaId)) }, CACHE);
  }),
});

// ---------------- notes (posts) ----------------

app.http('posts-list', {
  methods: ['GET'],
  route: 'posts',
  authLevel: 'anonymous',
  handler: handle(async () => {
    const list = await query<Post>('post', 'c.published = true', [], 'ORDER BY c.publishedAt DESC');
    return json(200, list.map(({ body: _body, ...p }) => clean(p)), CACHE);
  }),
});

app.http('posts-get', {
  methods: ['GET'],
  route: 'posts/{slug}',
  authLevel: 'anonymous',
  handler: handle(async (req) => {
    const [p] = await query<Post>('post', 'c.slug = @s AND c.published = true', [{ name: '@s', value: req.params.slug }]);
    if (!p) throw new HttpError(404, 'Note not found.');
    const media = await covers([p.coverMediaId]);
    return json(200, { ...clean(p), cover: coverInfo(media.get(p.coverMediaId)) }, CACHE);
  }),
});

// ---------------- media from the private bucket ----------------
// The bucket is never public: each request gets a short-lived signed URL.

app.http('media-get', {
  methods: ['GET'],
  route: 'media/{id}/{variant}',
  authLevel: 'anonymous',
  handler: handle(async (req) => {
    const m = await get<Media>('media', req.params.id);
    if (!m || m.status !== 'ready' || m.purpose !== 'image') throw new HttpError(404, 'Image not found.');
    const v = m.variants?.[req.params.variant];
    if (!v) throw new HttpError(404, 'Unknown image size.');
    return redirect(await presignDownload(v.key, 3600), 3000);
  }),
});

app.http('cv-get', {
  methods: ['GET'],
  route: 'cv',
  authLevel: 'anonymous',
  handler: handle(async () => {
    const setting = await get<{ id: string; pk: 'setting'; mediaId: string }>('setting', 'cv');
    const m = setting && (await get<Media>('media', setting.mediaId));
    if (!m || m.status !== 'ready') throw new HttpError(404, 'No CV uploaded yet.');
    return redirect(await presignDownload(m.key, 300, 'Egemen-Camozu-CV.pdf'));
  }),
});

// ---------------- contact form ----------------

const ipHash = (req: HttpRequest) =>
  createHash('sha256')
    .update((req.headers.get('x-forwarded-for') ?? '').split(',')[0].split(':')[0].trim() + 'egemen-portfolio')
    .digest('hex')
    .slice(0, 24);

app.http('contact', {
  methods: ['POST'],
  route: 'contact',
  authLevel: 'anonymous',
  handler: handle(async (req, ctx) => {
    const b = await readJson(req, 12_000);
    // Bots fill the hidden field or submit instantly; pretend success so they move on.
    if (b.website || (typeof b.startedAt === 'number' && Date.now() - b.startedAt < 2500)) return json(202, { ok: true });

    const msg = {
      id: randomUUID(),
      pk: 'message' as const,
      name: str(b.name, 'Name', { max: 100 }),
      email: email(b.email),
      body: str(b.message, 'Message', { min: 5, max: 4000 }),
      ip: ipHash(req),
      read: false,
      createdAt: new Date().toISOString(),
    };

    const hourAgo = new Date(Date.now() - 3600_000).toISOString();
    const recent = await query('message', 'c.ip = @ip AND c.createdAt > @t', [
      { name: '@ip', value: msg.ip },
      { name: '@t', value: hourAgo },
    ]);
    if (recent.length >= 3) throw new HttpError(429, 'You have sent a few messages already. Please try again later.');

    await upsert(msg);
    ctx.log('New contact message', msg.id);
    return json(201, { ok: true });
  }),
});
