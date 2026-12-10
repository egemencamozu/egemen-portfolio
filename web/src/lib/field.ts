// The neural field: one set of points that is the whole site's picture.
// It is Egemen's portrait on the home page, project clusters on Work,
// network layers in the Lab and a listening ring on Contact. The canvas
// persists across page navigations, so the points morph instead of reloading.

export type Shape = 'portrait' | 'aside' | 'clusters' | 'layers' | 'ring' | 'drift';

export interface FieldOptions {
  shape: Shape;
  /** Centre of the figure as a fraction of the viewport. */
  x: number;
  y: number;
  /** Size as a fraction of the smaller viewport side. */
  scale: number;
  /** 0..1, how strong the points are drawn (lower behind long text). */
  dim: number;
  /** For "clusters": how many. */
  count?: number;
}

type V3 = [number, number, number];

interface Pt {
  x: number; y: number; z: number;
  vx: number; vy: number; vz: number;
  tx: number; ty: number; tz: number;
  delay: number;
  group: number;
}

const rand = (a: number, b: number) => a + Math.random() * (b - a);
const gauss = () => {
  let u = 0, v = 0;
  while (!u) u = Math.random();
  while (!v) v = Math.random();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
};

// ---------- the default portrait: a head and shoulders as a signed distance field ----------
// Replaced by /portrait.json (points from a 3D scan) when that file exists.
const smin = (a: number, b: number, k: number) => {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - h * h * k * 0.25;
};
const ell = (x: number, y: number, z: number, cx: number, cy: number, cz: number, a: number, b: number, c: number) => {
  const X = (x - cx) / a, Y = (y - cy) / b, Z = (z - cz) / c;
  return (Math.sqrt(X * X + Y * Y + Z * Z) - 1) * Math.min(a, b, c);
};
const head = (x: number, y: number, z: number) => {
  let d = ell(x, y, z, 0, 0.32, -0.02, 0.5, 0.58, 0.56);
  d = smin(d, ell(x, y, z, 0, -0.08, 0.08, 0.36, 0.4, 0.42), 0.18);
  d = smin(d, ell(x, y, z, 0, 0.12, 0.5, 0.06, 0.15, 0.1), 0.08);
  d = smin(d, ell(x, y, z, 0, -0.16, 0.42, 0.13, 0.05, 0.06), 0.06);
  d = smin(d, ell(x, y, z, 0.5, 0.14, 0, 0.06, 0.14, 0.1), 0.06);
  d = smin(d, ell(x, y, z, -0.5, 0.14, 0, 0.06, 0.14, 0.1), 0.06);
  d = smin(d, ell(x, y, z, 0, -0.58, -0.04, 0.2, 0.4, 0.2), 0.2);
  d = smin(d, ell(x, y, z, 0, -1.1, -0.05, 1.05, 0.32, 0.42), 0.3);
  d = Math.max(d, -ell(x, y, z, 0.18, 0.18, 0.44, 0.08, 0.05, 0.06));
  d = Math.max(d, -ell(x, y, z, -0.18, 0.18, 0.44, 0.08, 0.05, 0.06));
  return Math.max(d, -(y + 1.32));
};

function sdfPortrait(n: number): V3[] {
  const out: V3[] = [];
  for (let tries = 0; out.length < n && tries < 2e6; tries++) {
    const x = rand(-1.2, 1.2), y = rand(-1.4, 1.2), z = rand(-0.8, 0.8);
    if (Math.abs(head(x, y, z)) < 0.012) out.push([x, y + 0.15, z]);
  }
  while (out.length < n) out.push(out[(Math.random() * out.length) | 0] ?? [0, 0, 0]);
  return out;
}

const resample = (src: V3[], n: number): V3[] =>
  Array.from({ length: n }, (_, i) => {
    const p = src[(i * 7919) % src.length];
    return [p[0] + gauss() * 0.004, p[1] + gauss() * 0.004, p[2] + gauss() * 0.004];
  });

// ---------- other shapes ----------
const clusterCentres = (count: number): V3[] =>
  Array.from({ length: count }, (_, i) => {
    const a = (i / count) * Math.PI * 2 + 0.6;
    const r = count > 1 ? 0.75 : 0;
    return [Math.cos(a) * r, Math.sin(a) * r * 0.75, Math.sin(a * 2) * 0.25];
  });

const shapes = {
  clusters: (n: number, count: number) => {
    const c = clusterCentres(count);
    return Array.from({ length: n }, (_, i): V3 => {
      const k = c[i % count];
      return [k[0] + gauss() * 0.17, k[1] + gauss() * 0.14, k[2] + gauss() * 0.17];
    });
  },
  layers: (n: number) =>
    Array.from({ length: n }, (_, i): V3 => {
      const L = i % 4, units = [6, 10, 10, 4][L];
      return [(L - 1.5) * 0.62 + gauss() * 0.012, ((Math.floor(Math.random() * units) + 0.5) / units - 0.5) * 1.7 + gauss() * 0.02, rand(-0.25, 0.25)];
    }),
  ring: (n: number) =>
    Array.from({ length: n }, (): V3 => {
      const a = Math.random() * Math.PI * 2, r = 0.95 + gauss() * 0.04;
      return [Math.cos(a) * r, Math.sin(a) * r, gauss() * 0.05];
    }),
  drift: (n: number) => Array.from({ length: n }, (): V3 => [rand(-1.8, 1.8), rand(-1.1, 1.1), rand(-0.8, 0.8)]),
};

// =====================================================================

class Field {
  private cv!: HTMLCanvasElement;
  private cx!: CanvasRenderingContext2D;
  private pts: Pt[] = [];
  private portrait: V3[] = [];
  private n = 0;
  private W = 0; private H = 0;
  private yaw = -0.35; private pitch = 0.06; private vyaw = 0.0016; private vpitch = 0;
  private mx = -1e4; private my = -1e4;
  private drag: { x: number; y: number } | null = null;
  private opts: FieldOptions = { shape: 'portrait', x: 0.66, y: 0.5, scale: 0.34, dim: 1 };
  private lay = { x: 0.66, y: 0.5, s: 0.34, dim: 1 };
  private highlighted: number | null = null;
  private listen = 0;
  private frame = 0;
  private ink = '#141414';
  private accent = '#2948ff';
  private reduced = false;
  private started = false;
  onFirstInteract: (() => void) | null = null;

  init(canvas: HTMLCanvasElement) {
    if (this.started) return;
    this.started = true;
    this.cv = canvas;
    this.cx = canvas.getContext('2d')!;
    const mq = matchMedia('(prefers-reduced-motion: reduce)');
    this.reduced = mq.matches;
    mq.addEventListener('change', (e) => (this.reduced = e.matches));
    matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => this.readColours());
    this.readColours();

    const weak = (navigator.hardwareConcurrency || 4) <= 4 || innerWidth < 700;
    this.n = weak ? 2600 : 4200;
    this.portrait = sdfPortrait(this.n);
    // Start as a scattered cloud that pulls itself together on first paint.
    const start = shapes.drift(this.n);
    this.pts = start.map(([x, y, z]) => ({ x: x * 1.6, y: y * 1.6, z, vx: 0, vy: 0, vz: 0, tx: x, ty: y, tz: z, delay: 0, group: 0 }));
    // Aim at the current shape now: set() only retargets when the shape changes,
    // so a first visit to a page whose shape is the default would never form.
    this.retarget();

    fetch('/portrait.json')
      .then((r) => (r.ok ? r.json() : null))
      .then((pts: V3[] | null) => {
        if (Array.isArray(pts) && pts.length > 200) {
          this.portrait = resample(pts, this.n);
          if (this.opts.shape === 'portrait' || this.opts.shape === 'aside') this.retarget();
        }
      })
      .catch(() => undefined);

    this.resize();
    addEventListener('resize', () => this.resize());
    addEventListener('pointermove', (e) => {
      this.mx = e.clientX; this.my = e.clientY;
      if (this.drag) {
        this.vyaw = (e.clientX - this.drag.x) * 0.0045;
        this.vpitch = (e.clientY - this.drag.y) * 0.003;
        this.drag = { x: e.clientX, y: e.clientY };
      }
    }, { passive: true });
    document.addEventListener('pointerleave', () => { this.mx = this.my = -1e4; });
    canvas.addEventListener('pointerdown', (e) => {
      this.drag = { x: e.clientX, y: e.clientY };
      canvas.setPointerCapture(e.pointerId);
      canvas.classList.add('is-dragging');
      if (this.onFirstInteract) { this.onFirstInteract(); this.onFirstInteract = null; }
    });
    const up = () => { this.drag = null; canvas.classList.remove('is-dragging'); };
    canvas.addEventListener('pointerup', up);
    canvas.addEventListener('pointercancel', up);
    requestAnimationFrame(this.tick);
  }

  /** Called by each page (via data attributes on <main>) after navigation. */
  set(o: Partial<FieldOptions>) {
    const before = this.opts;
    this.opts = { ...this.opts, ...o };
    if (before.shape !== this.opts.shape || before.count !== this.opts.count) this.retarget(true);
  }

  highlight(group: number | null) { this.highlighted = group; }
  pulse() { this.listen = 1; }

  private readColours() {
    const cs = getComputedStyle(document.documentElement);
    this.ink = cs.getPropertyValue('--ink').trim() || this.ink;
    this.accent = cs.getPropertyValue('--accent').trim() || this.accent;
  }

  private retarget(scatter = false) {
    const { shape, count = 4 } = this.opts;
    const n = this.n;
    const target: V3[] =
      shape === 'portrait' || shape === 'aside' ? this.portrait
      : shape === 'clusters' ? shapes.clusters(n, Math.max(1, count))
      : shape === 'layers' ? shapes.layers(n)
      : shape === 'ring' ? shapes.ring(n)
      : shapes.drift(n);
    this.pts.forEach((p, i) => {
      [p.tx, p.ty, p.tz] = target[i];
      p.group = shape === 'clusters' ? i % Math.max(1, count) : -1;
      p.delay = scatter && !this.reduced ? Math.random() * 36 : 0;
      if (scatter && !this.reduced) { p.vx += rand(-0.05, 0.05); p.vy += rand(-0.05, 0.05); p.vz += rand(-0.05, 0.05); }
    });
  }

  private resize() {
    const dpr = Math.min(2, devicePixelRatio || 1);
    this.W = innerWidth; this.H = innerHeight;
    this.cv.width = this.W * dpr; this.cv.height = this.H * dpr;
    this.cx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  private tick = () => {
    const { cx, W, H, pts } = this;
    this.frame++;
    // ease the layout toward the page's settings
    const L = this.lay, o = this.opts, e = this.reduced ? 1 : 0.06;
    L.x += (o.x - L.x) * e; L.y += (o.y - L.y) * e; L.s += (o.scale - L.s) * e; L.dim += (o.dim - L.dim) * e;
    const cX = W * L.x, cY = H * L.y, S = Math.min(W, H) * L.s;

    if (!this.reduced) {
      this.yaw += this.vyaw;
      this.pitch = Math.max(-0.6, Math.min(0.6, this.pitch + this.vpitch));
      this.vpitch *= 0.9;
      if (!this.drag) this.vyaw += (0.0016 - this.vyaw) * 0.02;
    }
    const cyw = Math.cos(this.yaw), syw = Math.sin(this.yaw), cp = Math.cos(this.pitch), sp = Math.sin(this.pitch);
    const project = (x: number, y: number, z: number): [number, number, number, number] => {
      const X = x * cyw + z * syw;
      let Z = -x * syw + z * cyw;
      const Y = y * cp - Z * sp;
      Z = y * sp + Z * cp;
      const f = 3.4 / (3.4 - Z);
      return [cX + X * S * f, cY - Y * S * f, Z, f];
    };

    cx.clearRect(0, 0, W, H);
    const R = 90, R2 = R * R, near: [number, number][] = [];
    const bins: [number, number, number][][] = [[], [], [], []];
    const hot: [number, number, number][] = [];
    const listen = this.listen, ring = o.shape === 'ring';

    for (const p of pts) {
      if (p.delay > 0) p.delay--;
      else { p.vx += (p.tx - p.x) * 0.018; p.vy += (p.ty - p.y) * 0.018; p.vz += (p.tz - p.z) * 0.018; }
      if (ring && listen > 0.01) {
        const a = Math.atan2(p.y, p.x), w = Math.sin(this.frame * 0.3 + a * 6) * 0.0025 * listen;
        p.vx += Math.cos(a) * w; p.vy += Math.sin(a) * w;
      }
      p.vx *= 0.86; p.vy *= 0.86; p.vz *= 0.86;
      p.x += p.vx; p.y += p.vy; p.z += p.vz;

      const q = project(p.x, p.y, p.z);
      const dx = q[0] - this.mx, dy = q[1] - this.my, d2 = dx * dx + dy * dy;
      if (d2 < R2 && !this.drag && !this.reduced) {
        const k = (1 - d2 / R2) * 0.012 * (Math.random() + 0.5);
        p.vx += (dx / R) * k; p.vy -= (dy / R) * k; p.vz += rand(-k, k);
        if (near.length < 14) near.push([q[0], q[1]]);
      }
      if (this.highlighted !== null && p.group === this.highlighted) hot.push([q[0], q[1], q[3]]);
      else bins[Math.max(0, Math.min(3, ((q[2] + 1.2) / 2.4 * 4) | 0))].push([q[0], q[1], q[3]]);
    }

    const dimmed = this.highlighted !== null ? 0.45 : 1;
    cx.fillStyle = this.ink;
    bins.forEach((bin, i) => {
      cx.globalAlpha = (0.22 + i * 0.2) * L.dim * dimmed;
      for (const q of bin) { const s = 1.1 * q[2] + i * 0.25; cx.fillRect(q[0], q[1], s, s); }
    });
    if (hot.length) {
      cx.fillStyle = this.accent; cx.globalAlpha = 0.9 * L.dim;
      for (const q of hot) { const s = 1.6 * q[2]; cx.fillRect(q[0], q[1], s, s); }
    }

    // the cursor behaves like an attention head: it links to the points it looks at
    if (near.length) {
      cx.strokeStyle = this.accent; cx.lineWidth = 0.8;
      for (const [x, y] of near) {
        cx.globalAlpha = Math.max(0, 1 - Math.hypot(x - this.mx, y - this.my) / R) * 0.8 * L.dim;
        cx.beginPath(); cx.moveTo(this.mx, this.my); cx.lineTo(x, y); cx.stroke();
      }
      cx.globalAlpha = L.dim; cx.fillStyle = this.accent;
      cx.beginPath(); cx.arc(this.mx, this.my, 3, 0, Math.PI * 2); cx.fill();
    }

    // faint connections between neighbouring layers in the Lab
    if (o.shape === 'layers' && this.frame % 2 === 0) {
      cx.globalAlpha = 0.08 * L.dim; cx.strokeStyle = this.accent; cx.lineWidth = 0.6;
      for (let i = 0; i < 70; i++) {
        const a = pts[(i * 131 + this.frame * 3) % pts.length], b = pts[(i * 977 + 7) % pts.length];
        const gap = Math.abs(a.tx - b.tx);
        if (gap > 0.5 && gap < 0.7) {
          const qa = project(a.x, a.y, a.z), qb = project(b.x, b.y, b.z);
          cx.beginPath(); cx.moveTo(qa[0], qa[1]); cx.lineTo(qb[0], qb[1]); cx.stroke();
        }
      }
    }
    cx.globalAlpha = 1;
    this.listen *= 0.97;
    requestAnimationFrame(this.tick);
  };
}

export const field = new Field();

/** Reads the shape settings a page declares on <main data-field="..."> */
export function applyPageField() {
  const main = document.querySelector<HTMLElement>('main[data-field]');
  if (!main) return;
  const narrow = innerWidth < 760;
  const d = main.dataset;
  const num = (v: string | undefined, f: number) => (v === undefined || v === '' ? f : Number(v));
  field.highlight(null);
  field.set({
    shape: (d.field as Shape) || 'drift',
    x: narrow ? num(d.fieldXMobile, 0.5) : num(d.fieldX, 0.66),
    y: narrow ? num(d.fieldYMobile, 0.3) : num(d.fieldY, 0.5),
    scale: narrow ? num(d.fieldScaleMobile, 0.36) : num(d.fieldScale, 0.34),
    dim: num(d.fieldDim, 1),
    count: d.fieldCount ? Number(d.fieldCount) : undefined,
  });
}
