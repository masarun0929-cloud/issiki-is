/**
 * デザイン1つ＝HTMLファイル1つ（書き方は view/designs/README.md）。
 * 文字列を読み取り、表示に使える形にする。スクリプトや外部への通信は取り除く。
 */
const num = (el, name, fallback) => {
  const n = Number(el.getAttribute(name));
  return Number.isFinite(n) && n >= 80 && n <= 4000 ? n : fallback;
};

/**
 * CSS から外部読み込み（@import と外部URLの url()）を取り除く。
 * data: と、同じサイト内の相対パス・#参照はそのまま残す。
 */
export function cleanCss(css) {
  return String(css || '')
    .replace(/@import[^;]*;?/gi, '')
    .replace(/url\(\s*(?:"([^"]*)"|'([^']*)'|([^)\s]*))\s*\)/gi, (whole, dq, sq, bare) => {
      const value = String(dq ?? sq ?? bare ?? '').trim();
      const external = /^(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(value) && !/^data:/i.test(value);
      return external ? 'none' : whole;
    });
}

export function parsePack(text, parse = (html) => new DOMParser().parseFromString(html, 'text/html')) {
  const doc = parse(String(text));
  const root = doc.querySelector('obs-design');
  if (!root) throw new Error('デザインのファイルではありません');
  const all = node => [...node.querySelectorAll('*')].flatMap(el => [el, ...(el.content ? all(el.content) : [])]);
  for (const el of all(root)) {
    if (/^(script|iframe|object|embed|link|meta|base|form|audio|video)$/i.test(el.localName)) { el.remove(); continue; }
    for (const { name, value } of [...el.attributes]) {
      if (/^on/i.test(name) || /^\s*(javascript|https?):|^\s*\/\//i.test(value)) { el.removeAttribute(name); continue; }
      if (name === 'style' || /url\s*\(|@import/i.test(value)) {
        const clean = cleanCss(value);
        if (clean !== value) el.setAttribute(name, clean);
      }
    }
  }
  const css = cleanCss([...root.querySelectorAll('style')].map(s => { s.remove(); return s.textContent; }).join('\n'));
  const body = root.firstElementChild;
  if (!body || !root.querySelector('[data-text="title"]')) throw new Error('曲名を出す場所（data-text="title"）がありません');
  const width = num(root, 'width', 480);
  const height = num(root, 'height', 640);
  const color = root.getAttribute('color') || '';
  return {
    name: (root.getAttribute('name') || '名前なし').slice(0, 40),
    group: root.getAttribute('group') || '', enter: root.getAttribute('enter') || '',
    width, height, css, body,
    maxWidth: num(root, 'max-width', width),
    minHeight: num(root, 'min-height', height),
    maxHeight: num(root, 'max-height', height),
    bottom: root.getAttribute('align') === 'bottom',
    color: /^#[0-9a-f]{6}$/i.test(color) ? color : '#6fb7ff',
    alpha: root.hasAttribute('alpha') ? Math.min(100, Math.max(0, Number(root.getAttribute('alpha')) || 0)) : 90,
  };
}
