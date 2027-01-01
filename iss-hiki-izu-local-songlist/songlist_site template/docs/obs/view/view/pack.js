import { loadFile } from '../../link.js';
import { parsePack } from '../../pack.js';
import { ctx, viewKey, FALLBACK, JACKETS } from './state.js';

export async function getPack(id) {
  if (ctx.packs.has(id)) return ctx.packs.get(id);
  let pack = null;
  try {
    if (id.startsWith('my:')) pack = parsePack(await loadFile(viewKey, id.replace(':', '-')));
    else if (/^[a-z0-9-]+$/.test(id)) {
      const res = await fetch(`designs/${id}.html`);
      if (res.ok) pack = parsePack(await res.text());
    }
  } catch (_) { /* 読めないデザインは、下で標準のものに替える */ }
  if (!pack) return id === FALLBACK ? null : getPack(FALLBACK);
  ctx.packs.set(id, pack);
  return pack;
}

/* ---- 中身の流し込み ---- */
export function jacketOf(title) {     // 曲名から毎回同じ絵を選ぶ
  let h = 7;
  for (const ch of title) h = (h * 31 + ch.codePointAt(0)) >>> 0;
  return `art/${JACKETS[(h >>> 5) % JACKETS.length]}.webp`;
}
