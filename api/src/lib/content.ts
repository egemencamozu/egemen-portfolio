import { randomUUID } from 'node:crypto';
import { HttpError } from './http.js';
import { int, slugify, str, tags } from './validate.js';
import { query, type Doc } from './cosmos.js';

export interface Project extends Doc {
  pk: 'project';
  slug: string;
  title: string;
  summary: string;
  body: string;
  year: number;
  role: string;
  stack: string[];
  links: { label: string; url: string }[];
  coverMediaId: string;
  order: number;
  published: boolean;
  updatedAt: string;
}

export interface Post extends Doc {
  pk: 'post';
  slug: string;
  title: string;
  excerpt: string;
  body: string;
  tags: string[];
  coverMediaId: string;
  published: boolean;
  publishedAt: string;
  updatedAt: string;
}

export interface Media extends Doc {
  pk: 'media';
  purpose: 'image' | 'cv';
  status: 'uploading' | 'ready' | 'failed';
  key: string;
  filename: string;
  contentType: string;
  size: number;
  createdAt: string;
  width?: number;
  height?: number;
  dominant?: string;
  lqip?: string;
  variants?: Record<string, { key: string; width: number; height: number }>;
  error?: string;
}

const links = (v: unknown) => {
  if (v === undefined) return [];
  if (!Array.isArray(v)) throw new HttpError(400, 'links must be a list.');
  return v.slice(0, 4).map((l, i) => {
    const url = str((l as Record<string, unknown>)?.url, `links[${i}].url`, { max: 300 });
    if (!/^https:\/\//.test(url)) throw new HttpError(400, `links[${i}].url must start with https://`);
    return { label: str((l as Record<string, unknown>)?.label, `links[${i}].label`, { max: 40 }), url };
  });
};

async function uniqueSlug(kind: 'project' | 'post', wanted: string, id: string) {
  const base = slugify(wanted) || kind;
  const taken = new Set(
    (await query<{ id: string; slug: string }>(kind, 'STARTSWITH(c.slug, @s)', [{ name: '@s', value: base }])).filter((d) => d.id !== id).map((d) => d.slug),
  );
  let slug = base;
  for (let n = 2; taken.has(slug); n++) slug = `${base}-${n}`;
  return slug;
}

export async function parseProject(b: Record<string, unknown>, existing?: Project): Promise<Project> {
  const id = existing?.id ?? randomUUID();
  const title = str(b.title, 'Title', { max: 120 });
  return {
    id,
    pk: 'project',
    title,
    slug: await uniqueSlug('project', str(b.slug, 'Slug', { max: 80, optional: true }) || title, id),
    summary: str(b.summary, 'Summary', { max: 280 }),
    body: str(b.body, 'Body', { max: 8000, optional: true }),
    year: int(b.year, 'Year', new Date().getFullYear()),
    role: str(b.role, 'Role', { max: 120, optional: true }),
    stack: tags(b.stack),
    links: links(b.links),
    coverMediaId: str(b.coverMediaId, 'Cover image', { max: 60, optional: true }),
    order: int(b.order, 'Order', 100),
    published: b.published === true,
    updatedAt: new Date().toISOString(),
  };
}

export async function parsePost(b: Record<string, unknown>, existing?: Post): Promise<Post> {
  const id = existing?.id ?? randomUUID();
  const title = str(b.title, 'Title', { max: 160 });
  const published = b.published === true;
  return {
    id,
    pk: 'post',
    title,
    slug: await uniqueSlug('post', str(b.slug, 'Slug', { max: 80, optional: true }) || title, id),
    excerpt: str(b.excerpt, 'Excerpt', { max: 300 }),
    body: str(b.body, 'Body', { max: 30000 }),
    tags: tags(b.tags),
    coverMediaId: str(b.coverMediaId, 'Cover image', { max: 60, optional: true }),
    published,
    publishedAt: existing?.publishedAt || (published ? new Date().toISOString() : ''),
    updatedAt: new Date().toISOString(),
  };
}

/** Small, public description of an image so the front end can show a placeholder before it loads. */
export const coverInfo = (m?: Media) =>
  m && m.status === 'ready' && m.purpose === 'image'
    ? { id: m.id, width: m.width, height: m.height, dominant: m.dominant, lqip: m.lqip }
    : null;
