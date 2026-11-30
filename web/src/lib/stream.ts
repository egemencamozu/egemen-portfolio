// Text on the site arrives the way a language model writes: word by word.
// The words are already in the HTML (readable without JavaScript, by search
// engines and screen readers); this only animates them in, quickly.

const words = (el: Element, counter: { i: number }) => {
  for (const node of [...el.childNodes]) {
    if (node.nodeType === Node.TEXT_NODE) {
      const parts = (node.textContent ?? '').split(/(\s+)/);
      const frag = document.createDocumentFragment();
      for (const part of parts) {
        if (!part) continue;
        if (/^\s+$/.test(part)) { frag.append(part); continue; }
        const s = document.createElement('span');
        s.className = 'tok';
        s.style.setProperty('--i', String(counter.i++));
        s.textContent = part;
        frag.append(s);
      }
      node.replaceWith(frag);
    } else if (node.nodeType === Node.ELEMENT_NODE && !(node as Element).classList.contains('tok')) {
      words(node as Element, counter);
    }
  }
};

export function streamIn(root: ParentNode = document) {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  let offset = 0;
  root.querySelectorAll<HTMLElement>('[data-stream]:not([data-streamed])').forEach((el) => {
    el.dataset.streamed = '';
    const counter = { i: 0 };
    words(el, counter);
    // long paragraphs speed up so nothing takes more than ~0.8s to appear
    const step = Math.max(6, Math.min(32, 700 / Math.max(1, counter.i)));
    el.style.setProperty('--step', `${step}ms`);
    el.style.setProperty('--offset', `${offset}ms`);
    el.classList.add('is-streaming');
    offset += Math.min(500, counter.i * step * 0.6);
  });
}
