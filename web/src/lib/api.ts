export const API = (import.meta.env.PUBLIC_API_BASE || '').replace(/\/$/, '');

export interface Cover { id: string; width?: number; height?: number; dominant?: string; lqip?: string }

export interface Project {
  id: string; slug: string; title: string; summary: string; body?: string;
  year: number; role: string; stack: string[]; links: { label: string; url: string }[];
  cover: Cover | null;
}

export interface Post {
  id: string; slug: string; title: string; excerpt: string; body?: string;
  tags: string[]; publishedAt: string; cover: Cover | null;
}

async function get<T>(path: string): Promise<T> {
  const res = await fetch(`${API}${path}`);
  if (!res.ok) throw Object.assign(new Error(`Request failed (${res.status})`), { status: res.status });
  return res.json() as Promise<T>;
}

export const getProjects = () => get<Project[]>('/projects');
export const getProject = (slug: string) => get<Project>(`/projects/${encodeURIComponent(slug)}`);
export const getPosts = () => get<Post[]>('/posts');
export const getPost = (slug: string) => get<Post>(`/posts/${encodeURIComponent(slug)}`);
export const cvUrl = () => `${API}/cv`;

export async function sendContact(body: Record<string, unknown>) {
  const res = await fetch(`${API}/contact`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new Error((data as { error?: string }).error || 'The message could not be sent.');
  }
}

/** Builds an <img> for a processed image, with its colour and blurred preview shown while it loads. */
export function image(cover: Cover, alt: string, sizes = '(max-width: 760px) 100vw, 50vw'): HTMLImageElement {
  const img = document.createElement('img');
  const base = `${API}/media/${encodeURIComponent(cover.id)}`;
  img.src = `${base}/medium`;
  img.srcset = `${base}/thumb 480w, ${base}/medium 960w, ${base}/large 1800w`;
  img.sizes = sizes;
  img.alt = alt;
  img.loading = 'lazy';
  img.decoding = 'async';
  if (cover.width && cover.height) { img.width = cover.width; img.height = cover.height; }
  if (cover.dominant) img.style.backgroundColor = cover.dominant;
  if (cover.lqip?.startsWith('data:image/webp;base64,')) img.style.backgroundImage = `url("${cover.lqip}")`;
  img.className = 'media';
  img.addEventListener('load', () => img.classList.add('is-loaded'), { once: true });
  return img;
}

export const projectHref = (slug: string) =>
  import.meta.env.DEV ? `/work/project/?slug=${encodeURIComponent(slug)}` : `/work/${encodeURIComponent(slug)}/`;
export const postHref = (slug: string) =>
  import.meta.env.DEV ? `/lab/post/?slug=${encodeURIComponent(slug)}` : `/lab/${encodeURIComponent(slug)}/`;

/** Slug from /work/<slug>/ (production rewrite) or ?slug= (local dev). */
export const slugFromLocation = (section: 'work' | 'lab') => {
  const q = new URLSearchParams(location.search).get('slug');
  if (q) return q;
  const m = location.pathname.match(new RegExp(`^/${section}/([^/]+)/?$`));
  return m && m[1] !== 'project' && m[1] !== 'post' ? decodeURIComponent(m[1]) : '';
};

export const formatDate = (iso: string) =>
  iso ? new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '';
