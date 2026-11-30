// Admin endpoints. Every handler starts with requireAdmin(): a valid Entra ID
// token for this API with the access_as_admin scope and the Admin role.
// (Routes cannot start with "admin" - Azure Functions reserves that prefix.)
import { app } from '@azure/functions';
import { randomUUID } from 'node:crypto';
import { requireAdmin } from '../lib/auth.js';
import { clean, get, query, remove, upsert } from '../lib/cosmos.js';
import { parsePost, parseProject, type Media, type Post, type Project } from '../lib/content.js';
import { HttpError, handle, json, readJson } from '../lib/http.js';
import { presignUpload } from '../lib/s3.js';
import { IMAGE_TYPES, MAX_UPLOAD_BYTES, safeFilename, str } from '../lib/validate.js';

app.http('manage-me', {
  methods: ['GET'],
  route: 'manage/me',
  authLevel: 'anonymous',
  handler: handle(async (req) => {
    const t = await requireAdmin(req);
    return json(200, { name: t.name ?? t.preferred_username ?? 'Admin' });
  }),
});

// ---------------- projects & notes: same shape of CRUD ----------------

function crud<T extends Project | Post>(kind: T['pk'], route: string, parse: (b: Record<string, unknown>, existing?: T) => Promise<T>) {
  app.http(`manage-${route}-list`, {
    methods: ['GET', 'POST'],
    route: `manage/${route}`,
    authLevel: 'anonymous',
    handler: handle(async (req) => {
      await requireAdmin(req);
      if (req.method === 'GET') return json(200, (await query<T>(kind, '', [], 'ORDER BY c.updatedAt DESC')).map(clean));
      const doc = await parse(await readJson(req));
      return json(201, clean(await upsert(doc)));
    }),
  });

  app.http(`manage-${route}-item`, {
    methods: ['GET', 'PUT', 'DELETE'],
    route: `manage/${route}/{id}`,
    authLevel: 'anonymous',
    handler: handle(async (req) => {
      await requireAdmin(req);
      const existing = await get<T>(kind, req.params.id);
      if (!existing) throw new HttpError(404, 'Not found.');
      if (req.method === 'GET') return json(200, clean(existing));
      if (req.method === 'DELETE') {
        await remove(kind, existing.id);
        return json(200, { ok: true });
      }
      return json(200, clean(await upsert(await parse(await readJson(req), existing))));
    }),
  });
}

crud<Project>('project', 'projects', parseProject);
crud<Post>('post', 'posts', parsePost);

// ---------------- uploads ----------------
// 1. Browser asks here for a presigned URL  2. PUTs the file straight to S3
// 3. S3 triggers the Lambda  4. Lambda calls /api/internal/media-processed

app.http('manage-uploads', {
  methods: ['POST'],
  route: 'manage/uploads',
  authLevel: 'anonymous',
  handler: handle(async (req) => {
    await requireAdmin(req);
    const b = await readJson(req);
    const purpose = b.purpose === 'cv' ? 'cv' : 'image';
    const contentType = str(b.contentType, 'contentType', { max: 100 });
    const size = Number(b.size);
    if (purpose === 'image' && !IMAGE_TYPES.includes(contentType)) throw new HttpError(400, 'Use a JPEG, PNG, WebP, AVIF or GIF image.');
    if (purpose === 'cv' && contentType !== 'application/pdf') throw new HttpError(400, 'The CV must be a PDF.');
    if (!Number.isInteger(size) || size <= 0 || size > MAX_UPLOAD_BYTES) throw new HttpError(400, 'Files can be at most 15 MB.');

    const id = randomUUID();
    const filename = safeFilename(str(b.filename, 'filename', { max: 200 }));
    const media: Media = {
      id,
      pk: 'media',
      purpose,
      status: 'uploading',
      key: `uploads/${id}/${filename}`,
      filename,
      contentType,
      size,
      createdAt: new Date().toISOString(),
    };
    await upsert(media);
    return json(201, { mediaId: id, uploadUrl: await presignUpload(media.key, contentType, size) });
  }),
});

app.http('manage-media', {
  methods: ['GET'],
  route: 'manage/media',
  authLevel: 'anonymous',
  handler: handle(async (req) => {
    await requireAdmin(req);
    return json(200, (await query<Media>('media', "c.purpose = 'image'", [], 'ORDER BY c.createdAt DESC OFFSET 0 LIMIT 60')).map(clean));
  }),
});

app.http('manage-media-item', {
  methods: ['GET'],
  route: 'manage/media/{id}',
  authLevel: 'anonymous',
  handler: handle(async (req) => {
    await requireAdmin(req);
    const m = await get<Media>('media', req.params.id);
    if (!m) throw new HttpError(404, 'Not found.');
    return json(200, clean(m));
  }),
});

// ---------------- messages from the contact form ----------------

app.http('manage-messages', {
  methods: ['GET'],
  route: 'manage/messages',
  authLevel: 'anonymous',
  handler: handle(async (req) => {
    await requireAdmin(req);
    const list = await query<Record<string, unknown> & { id: string; pk: 'message' }>('message', '', [], 'ORDER BY c.createdAt DESC OFFSET 0 LIMIT 100');
    return json(200, list.map(({ ip: _ip, ...m }) => clean(m)));
  }),
});

app.http('manage-messages-item', {
  methods: ['PUT', 'DELETE'],
  route: 'manage/messages/{id}',
  authLevel: 'anonymous',
  handler: handle(async (req) => {
    await requireAdmin(req);
    const m = await get('message', req.params.id);
    if (!m) throw new HttpError(404, 'Not found.');
    if (req.method === 'DELETE') await remove('message', m.id);
    else await upsert({ ...m, read: true });
    return json(200, { ok: true });
  }),
});
