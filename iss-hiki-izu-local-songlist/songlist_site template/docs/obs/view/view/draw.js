import { loadFile } from '../../link.js';
import { getPack } from './pack.js';
import { build } from './fill.js';
import { changing, enter, fit, leave, outside, patch, refresh, settleLetters } from './update.js';
import { ctx, viewKey, fixedDesign, FADE_MS, root, sheet } from './state.js';

export async function draw(s) {
  const turn = ++ctx.latest;     // 読み込み中に次の内容が来たら、古い方は捨てる
  const next = await getPack(fixedDesign || s.design);
  let picture = ctx.photo;
  if (s.imageId !== ctx.photoId) {
    picture = s.imageId ? await loadFile(viewKey, `image-${s.imageId}`).catch(() => null) : '';
    if (turn !== ctx.latest) return;
    // 読めなかった時は番号を控えず、次に描く時にもう一度読む
    if (picture == null) picture = ''; else ctx.photoId = s.imageId;
  }
  if (turn !== ctx.latest || !next) return;
  ctx.photo = picture;

  const card = s.visible ? build(next, s) : null;
  const key = card ? next.css + card.outerHTML : '';
  if (key === ctx.shown) return;           // 見た目が同じなら何もしない
  const first = !ctx.shown;
  ctx.shown = key;
  // 絵の大きさで配置が変わるので、読み終わってから組む（読めない絵は待ち続けない）
  const ready = () => card && Promise.race([Promise.allSettled([...card.querySelectorAll('img')].map(i => i.decode())), new Promise(r => setTimeout(r, 800))]);

  // 同じデザインのままなら、消さずに変わった所だけを書き換える
  if (card && ctx.clean && !ctx.timer && ctx.pack === next) {
    await ready();
    if (ctx.shown !== key || ctx.timer) return;
    const live = root.firstElementChild;
    const pictures = new Set(outside(card, 'img').map(i => i.getAttribute('src')));
    const words = changing(live, card);
    const photos = outside(live, 'img').filter(i => !pictures.has(i.getAttribute('src')));
    if (words.length || photos.length) {
      await leave(words, photos);
      if (ctx.shown !== key || ctx.timer) return;      // 続けて押された。消えた文字は、次の描画が出し直す
    }
    settleLetters();
    const before = new Map([...outside(live, '[data-text]')].map(el => [el, words.includes(el) ? null : el.textContent]));
    outside(live, 'img').forEach(i => before.set(i, ''));
    const copy = card.cloneNode(true);
    patch(live, ctx.clean, card);
    ctx.clean = copy;
    ctx.leaving.forEach(a => a.cancel());
    ctx.leaving = [];
    refresh();
    enter(before);
    return;
  }

  clearTimeout(ctx.timer);
  root.classList.add('is-hidden');
  ctx.timer = setTimeout(async () => {
    await ready();
    if (ctx.shown !== key) return;
    ctx.timer = 0;
    ctx.pack = next;
    if (sheet.textContent !== next.css) sheet.textContent = next.css;
    ctx.clean = card?.cloneNode(true) || null;
    root.replaceChildren(...(card ? [card] : []));
    fit();
    if (card) root.classList.remove('is-hidden');
  }, first ? 0 : FADE_MS);
}
