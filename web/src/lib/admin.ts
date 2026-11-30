// Admin panel: Microsoft Entra ID sign-in with MSAL (authorization code + PKCE),
// then every API call carries an access token the backend validates.
import { InteractionRequiredAuthError, PublicClientApplication, type AccountInfo } from '@azure/msal-browser';
import { API } from './api';
import { track } from './analytics';

const CLIENT_ID = import.meta.env.PUBLIC_ENTRA_CLIENT_ID;
const TENANT_ID = import.meta.env.PUBLIC_ENTRA_TENANT_ID;
const SCOPE = `api://${CLIENT_ID}/access_as_admin`;

let msal: PublicClientApplication;
let account: AccountInfo | null = null;

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const h = <K extends keyof HTMLElementTagNameMap>(tag: K, props: Record<string, unknown> = {}, ...kids: (Node | string)[]) => {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === 'on') for (const [ev, fn] of Object.entries(v as Record<string, EventListener>)) e.addEventListener(ev, fn);
    else if (k in e) (e as unknown as Record<string, unknown>)[k] = v;
    else e.setAttribute(k, String(v));
  }
  e.append(...kids);
  return e;
};
const status = (msg: string) => ($('admin-status').textContent = msg);

async function token(): Promise<string> {
  try {
    return (await msal.acquireTokenSilent({ scopes: [SCOPE], account: account! })).accessToken;
  } catch (e) {
    if (e instanceof InteractionRequiredAuthError) await msal.acquireTokenRedirect({ scopes: [SCOPE] });
    throw e;
  }
}

async function call<T = unknown>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(`${API}/manage${path}`, {
    ...init,
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${await token()}`, ...(init.headers ?? {}) },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((data as { error?: string }).error || `Request failed (${res.status})`);
  return data as T;
}

// ------------------------------------------------------------------ uploads

interface Media { id: string; filename: string; status: string; purpose: string; createdAt: string; error?: string }

async function upload(file: File, purpose: 'image' | 'cv', onState: (s: string) => void): Promise<Media> {
  onState('Preparing upload…');
  const { mediaId, uploadUrl } = await call<{ mediaId: string; uploadUrl: string }>('/uploads', {
    method: 'POST',
    body: JSON.stringify({ filename: file.name, contentType: file.type, size: file.size, purpose }),
  });
  onState('Uploading to storage…');
  const put = await fetch(uploadUrl, { method: 'PUT', headers: { 'Content-Type': file.type }, body: file });
  if (!put.ok) throw new Error(`Upload failed (${put.status})`);
  track('upload_image', { purpose });
  onState('Processing on AWS Lambda…');
  for (let i = 0; i < 45; i++) {
    await new Promise((r) => setTimeout(r, 1500));
    const m = await call<Media>(`/media/${mediaId}`);
    if (m.status === 'ready') return m;
    if (m.status === 'failed') throw new Error(`Processing failed: ${m.error ?? 'unknown error'}`);
  }
  throw new Error('Processing is taking longer than expected. Check the Images tab in a minute.');
}

const thumb = (id: string) => `${API}/media/${encodeURIComponent(id)}/thumb`;

// ------------------------------------------------------------------ content forms

type FieldSpec = { name: string; label: string; type?: 'text' | 'textarea' | 'number' | 'checkbox' | 'cover'; rows?: number; required?: boolean };

const SPECS: Record<'projects' | 'posts', FieldSpec[]> = {
  projects: [
    { name: 'title', label: 'Title', required: true },
    { name: 'slug', label: 'URL slug (leave empty to generate)' },
    { name: 'summary', label: 'One-line summary', type: 'textarea', rows: 2, required: true },
    { name: 'body', label: 'Story (Markdown)', type: 'textarea', rows: 12 },
    { name: 'year', label: 'Year', type: 'number' },
    { name: 'role', label: 'Your role' },
    { name: 'stack', label: 'Built with (comma separated)' },
    { name: 'links', label: 'Links, one per line: Label | https://…', type: 'textarea', rows: 3 },
    { name: 'coverMediaId', label: 'Cover image', type: 'cover' },
    { name: 'order', label: 'Order (lower comes first)', type: 'number' },
    { name: 'published', label: 'Published', type: 'checkbox' },
  ],
  posts: [
    { name: 'title', label: 'Title', required: true },
    { name: 'slug', label: 'URL slug (leave empty to generate)' },
    { name: 'excerpt', label: 'Excerpt', type: 'textarea', rows: 2, required: true },
    { name: 'body', label: 'Text (Markdown)', type: 'textarea', rows: 18, required: true },
    { name: 'tags', label: 'Tags (comma separated)' },
    { name: 'coverMediaId', label: 'Cover image', type: 'cover' },
    { name: 'published', label: 'Published', type: 'checkbox' },
  ],
};

type Item = Record<string, unknown> & { id: string; title: string; published?: boolean; slug?: string };

const toForm = (name: string, v: unknown): string =>
  name === 'stack' || name === 'tags' ? ((v as string[] | undefined) ?? []).join(', ')
  : name === 'links' ? ((v as { label: string; url: string }[] | undefined) ?? []).map((l) => `${l.label} | ${l.url}`).join('\n')
  : v === undefined || v === null ? '' : String(v);

const fromForm = (spec: FieldSpec[], form: HTMLFormElement) => {
  const fd = new FormData(form);
  const out: Record<string, unknown> = {};
  for (const f of spec) {
    const raw = String(fd.get(f.name) ?? '');
    if (f.type === 'checkbox') out[f.name] = fd.get(f.name) === 'on';
    else if (f.name === 'stack' || f.name === 'tags') out[f.name] = raw.split(',').map((s) => s.trim()).filter(Boolean);
    else if (f.name === 'links') out[f.name] = raw.split('\n').map((l) => l.split('|').map((s) => s.trim())).filter((p) => p[0] && p[1]).map(([label, url]) => ({ label, url }));
    else if (f.type === 'number') out[f.name] = raw === '' ? undefined : Number(raw);
    else out[f.name] = raw;
  }
  return out;
};

async function contentPanel(kind: 'projects' | 'posts', root: HTMLElement) {
  const noun = kind === 'projects' ? 'project' : 'note';
  root.replaceChildren(h('p', { className: 'muted' }, 'Loading…'));
  const items = await call<Item[]>(`/${kind}`);
  const list = h('ul', { className: 'adm-list' });
  for (const it of items) {
    list.append(
      h('li', {},
        h('span', {}, it.title, ' ', h('span', { className: 'tag' }, it.published ? 'published' : 'draft')),
        h('span', { className: 'row' },
          h('button', { className: 'btn', type: 'button', on: { click: () => editor(kind, root, it) } }, 'Edit'),
          h('button', { className: 'btn', type: 'button', on: { click: async () => {
            if (!window.confirm(`Delete “${it.title}”?`)) return;
            await call(`/${kind}/${it.id}`, { method: 'DELETE' });
            status(`Deleted ${noun}.`);
            contentPanel(kind, root);
          } } }, 'Delete'),
        ),
      ),
    );
  }
  root.replaceChildren(
    h('div', { className: 'row', style: 'justify-content:space-between;margin-bottom:12px' },
      h('h2', {}, kind === 'projects' ? 'Projects' : 'Notes'),
      h('button', { className: 'btn solid', type: 'button', on: { click: () => editor(kind, root) } }, `New ${noun}`),
    ),
    items.length ? list : h('p', { className: 'muted' }, `No ${kind} yet.`),
  );
}

async function editor(kind: 'projects' | 'posts', root: HTMLElement, item?: Item) {
  const spec = SPECS[kind];
  const images = await call<Media[]>('/media').catch(() => [] as Media[]);
  const form = h('form', { className: 'adm-form', novalidate: true });
  for (const f of spec) {
    const id = `f-${f.name}`;
    const value = toForm(f.name, item?.[f.name]);
    if (f.type === 'checkbox') {
      form.append(h('label', { className: 'row' }, h('input', { type: 'checkbox', id, name: f.name, checked: item ? item[f.name] === true : false }), f.label));
      continue;
    }
    let input: HTMLElement;
    if (f.type === 'textarea') input = h('textarea', { id, name: f.name, rows: f.rows ?? 4, value });
    else if (f.type === 'cover') {
      const sel = h('select', { id, name: f.name }, h('option', { value: '' }, 'No image'),
        ...images.filter((m) => m.status === 'ready').map((m) => h('option', { value: m.id, selected: m.id === value }, `${m.filename} (${m.createdAt.slice(0, 10)})`)));
      const prev = h('img', { alt: '', width: 160, style: 'border-radius:6px;display:' + (value ? 'block' : 'none'), src: value ? thumb(value) : '' }) as HTMLImageElement;
      sel.addEventListener('change', () => { const v = (sel as HTMLSelectElement).value; prev.style.display = v ? 'block' : 'none'; if (v) prev.src = thumb(v); });
      input = h('div', { style: 'display:grid;gap:10px' }, sel, prev, h('span', { className: 'small muted' }, 'Upload new images in the Images tab.'));
    } else input = h('input', { id, name: f.name, type: f.type === 'number' ? 'number' : 'text', value, required: !!f.required });
    form.append(h('div', { className: 'field-input' }, h('label', { htmlFor: id }, f.label), input));
  }
  form.append(h('div', { className: 'row' },
    h('button', { className: 'btn solid', type: 'submit' }, item ? 'Save changes' : `Create`),
    h('button', { className: 'btn', type: 'button', on: { click: () => contentPanel(kind, root) } }, 'Cancel'),
  ));
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      status('Saving…');
      const body = JSON.stringify(fromForm(spec, form as HTMLFormElement));
      await call(item ? `/${kind}/${item.id}` : `/${kind}`, { method: item ? 'PUT' : 'POST', body });
      status('Saved.');
      contentPanel(kind, root);
    } catch (err) { status((err as Error).message); }
  });
  root.replaceChildren(h('h2', { style: 'margin-bottom:16px' }, item ? `Edit: ${item.title}` : `New ${kind === 'projects' ? 'project' : 'note'}`), form);
}

// ------------------------------------------------------------------ images, cv, messages

async function imagesPanel(root: HTMLElement) {
  const input = h('input', { type: 'file', accept: 'image/jpeg,image/png,image/webp,image/avif,image/gif', id: 'img-file' }) as HTMLInputElement;
  const state = h('p', { className: 'small', role: 'status' });
  const grid = h('div', { className: 'adm-grid' });
  const refresh = async () => {
    const list = await call<Media[]>('/media');
    grid.replaceChildren(...list.map((m) => h('figure', {},
      m.status === 'ready' ? h('img', { src: thumb(m.id), alt: m.filename, loading: 'lazy' }) : h('div', { className: 'skeleton', style: 'aspect-ratio:4/3;height:auto' }),
      h('figcaption', {}, `${m.filename} · ${m.status}`))));
  };
  input.addEventListener('change', async () => {
    const file = input.files?.[0];
    if (!file) return;
    try {
      await upload(file, 'image', (s) => (state.textContent = s));
      state.textContent = 'Done: resized and ready to use as a cover.';
      refresh();
    } catch (err) { state.textContent = (err as Error).message; }
    input.value = '';
  });
  root.replaceChildren(
    h('h2', { style: 'margin-bottom:12px' }, 'Images'),
    h('p', { className: 'muted' }, 'Uploads go straight to a private S3 bucket; a Lambda function makes the web sizes.'),
    h('div', { className: 'field-input', style: 'max-width:420px;margin-bottom:8px' }, h('label', { htmlFor: 'img-file' }, 'Upload an image (max 15 MB)'), input),
    state, grid,
  );
  refresh();
}

async function cvPanel(root: HTMLElement) {
  const input = h('input', { type: 'file', accept: 'application/pdf', id: 'cv-file' }) as HTMLInputElement;
  const state = h('p', { className: 'small', role: 'status' });
  input.addEventListener('change', async () => {
    const file = input.files?.[0];
    if (!file) return;
    try {
      await upload(file, 'cv', (s) => (state.textContent = s));
      state.textContent = 'Your new CV is live on the About page.';
    } catch (err) { state.textContent = (err as Error).message; }
  });
  root.replaceChildren(
    h('h2', { style: 'margin-bottom:12px' }, 'CV'),
    h('p', { className: 'muted' }, 'The most recent PDF you upload is what visitors download.'),
    h('div', { className: 'field-input', style: 'max-width:420px' }, h('label', { htmlFor: 'cv-file' }, 'Upload CV (PDF)'), input),
    state,
    h('p', {}, h('a', { href: `${API}/cv`, target: '_blank', rel: 'noopener' }, 'Open the current CV')),
  );
}

async function messagesPanel(root: HTMLElement) {
  root.replaceChildren(h('p', { className: 'muted' }, 'Loading…'));
  const list = await call<{ id: string; name: string; email: string; body: string; createdAt: string; read: boolean }[]>('/messages');
  root.replaceChildren(
    h('h2', { style: 'margin-bottom:12px' }, 'Messages'),
    ...(list.length ? list.map((m) => h('div', { className: 'adm-msg' },
      h('div', { className: 'row', style: 'justify-content:space-between' },
        h('strong', {}, `${m.name} `, h('a', { href: `mailto:${m.email}` }, m.email)),
        h('span', { className: 'small muted' }, new Date(m.createdAt).toLocaleString(), m.read ? '' : ' · new')),
      h('p', {}, m.body),
      h('div', { className: 'row' },
        !m.read ? h('button', { className: 'btn', type: 'button', on: { click: async () => { await call(`/messages/${m.id}`, { method: 'PUT', body: '{}' }); messagesPanel(root); } } }, 'Mark as read') : '',
        h('button', { className: 'btn', type: 'button', on: { click: async () => { if (window.confirm('Delete this message?')) { await call(`/messages/${m.id}`, { method: 'DELETE' }); messagesPanel(root); } } } }, 'Delete'),
      ))) : [h('p', { className: 'muted' }, 'No messages yet.')]),
  );
}

// ------------------------------------------------------------------ boot

const PANELS: Record<string, (root: HTMLElement) => Promise<void>> = {
  projects: (r) => contentPanel('projects', r),
  posts: (r) => contentPanel('posts', r),
  images: imagesPanel,
  cv: cvPanel,
  messages: messagesPanel,
};

function openTab(name: string) {
  document.querySelectorAll<HTMLButtonElement>('[role="tab"]').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.tab === name)));
  const root = $('panel');
  PANELS[name](root).catch((e: Error) => { root.replaceChildren(h('p', {}, e.message)); });
}

export async function startAdmin() {
  if (!CLIENT_ID || !TENANT_ID) {
    status('Admin sign-in is not configured (PUBLIC_ENTRA_CLIENT_ID / PUBLIC_ENTRA_TENANT_ID).');
    return;
  }
  msal = new PublicClientApplication({
    auth: {
      clientId: CLIENT_ID,
      authority: `https://login.microsoftonline.com/${TENANT_ID}`,
      redirectUri: `${location.origin}/admin/`,
      postLogoutRedirectUri: `${location.origin}/`,
    },
    cache: { cacheLocation: 'sessionStorage' },
  });
  await msal.initialize();
  try {
    const result = await msal.handleRedirectPromise();
    if (result?.account) msal.setActiveAccount(result.account);
  } catch (e) {
    status(`Sign-in failed: ${(e as Error).message}`);
  }
  account = msal.getActiveAccount() ?? msal.getAllAccounts()[0] ?? null;

  $('sign-in').addEventListener('click', () => msal.loginRedirect({ scopes: [SCOPE] }));
  if (!account) return;

  try {
    const me = await call<{ name: string }>('/me');
    $('who').textContent = `Signed in as ${me.name}`;
  } catch (e) {
    status((e as Error).message);
    return;
  }
  $('signed-out').hidden = true;
  $('app').hidden = false;
  $('sign-out').addEventListener('click', () => msal.logoutRedirect({ account: account! }));
  document.querySelectorAll<HTMLButtonElement>('[role="tab"]').forEach((b) => b.addEventListener('click', () => openTab(b.dataset.tab!)));
  openTab('projects');
}
