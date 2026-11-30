import { HttpError } from './http.js';

export const str = (v: unknown, field: string, { max = 200, min = 0, optional = false } = {}): string => {
  if (v === undefined || v === null || v === '') {
    if (optional) return '';
    throw new HttpError(400, `${field} is required.`);
  }
  if (typeof v !== 'string') throw new HttpError(400, `${field} must be text.`);
  const s = v.trim();
  if (s.length < min) throw new HttpError(400, `${field} is too short.`);
  if (s.length > max) throw new HttpError(400, `${field} must be at most ${max} characters.`);
  return s;
};

export const slugify = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFKD')
    .replace(/ı/g, 'i')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);

export const tags = (v: unknown): string[] => {
  if (v === undefined) return [];
  if (!Array.isArray(v)) throw new HttpError(400, 'tags must be a list.');
  return v.slice(0, 12).map((t, i) => str(t, `tags[${i}]`, { max: 40 }));
};

export const int = (v: unknown, field: string, fallback: number): number => {
  if (v === undefined || v === null || v === '') return fallback;
  const n = Number(v);
  if (!Number.isInteger(n)) throw new HttpError(400, `${field} must be a whole number.`);
  return n;
};

export const email = (v: unknown): string => {
  const s = str(v, 'Email', { max: 254 });
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s)) throw new HttpError(400, 'Email address looks wrong.');
  return s;
};

export const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/avif', 'image/gif'];
export const MAX_UPLOAD_BYTES = 15 * 1024 * 1024;

export const safeFilename = (name: string) =>
  name.replace(/[^A-Za-z0-9._-]+/g, '-').replace(/^[-.]+/, '').slice(-80) || 'file';
