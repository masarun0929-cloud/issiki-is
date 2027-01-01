import { sung } from '../../setlist.js';
import { fill } from './fill.js';
import { fitOnce, flow, place } from './layout.js';
import { ctx, LEAVE_MS, root } from './state.js';

/** 書き換えた後に、はみ出しを見直す */
export function refresh() {
  for (const [el, t] of ctx.texts) if (!root.contains(el)) { t.job?.stop(); ctx.texts.delete(el); }
  for (const [box, l] of ctx.lists) if (!root.contains(box)) { l.stop(); ctx.lists.delete(box); }
  root.querySelectorAll('[data-fit]').forEach(el => { const job = fitOnce(el); if (job && !job.running) job.start(); });
  root.querySelectorAll('[data-list]').forEach(box => { if (box.querySelector('.rows')) flow(box); });
}

/** 大きさが変わった時は、全部組み直す */
export function fit() {
  ctx.texts.forEach(t => t.job?.stop());
  ctx.lists.forEach(l => l.stop());
  ctx.texts.clear();
  ctx.lists.clear();
  if (!ctx.pack || !root.firstElementChild) return;
  place();
  refresh();
}

/* ---- 変わった所だけの書き換え ---- */
export const keyOf = n => `${n.nodeName}|${n.dataset?.part || ''}|${n.dataset?.text || ''}|${n.nodeName === 'IMG' ? n.getAttribute('src') : ''}`;

/** old（前に組んだもの）と fresh（今組んだもの）の違いだけを、画面の live に移す。
 *  live には大きさ合わせの結果も付いているので、違いのない所には触れない */
export function patch(live, old, fresh) {
  if (old.nodeType !== 1) {
    if (old.data !== fresh.data) live.data = fresh.data;
    return;
  }
  for (const name of new Set([...old.getAttributeNames(), ...fresh.getAttributeNames()])) {
    const value = fresh.getAttribute(name);
    if (old.getAttribute(name) === value) continue;
    if (name === 'class') {
      live.classList.remove(...old.classList);
      live.classList.add(...fresh.classList);
    } else if (name === 'style') {
      for (const p of [...old.style]) live.style.removeProperty(p);
      for (const p of [...fresh.style]) live.style.setProperty(p, fresh.style.getPropertyValue(p));
    } else if (value == null) live.removeAttribute(name);
    else live.setAttribute(name, value);
  }
  const a = [...old.childNodes], b = [...fresh.childNodes], now = [...live.childNodes];
  let i = 0;
  for (const node of b) {
    const at = a.findIndex((n, k) => k >= i && keyOf(n) === keyOf(node));
    if (at < 0) { live.insertBefore(node, now[i] || null); continue; }
    while (i < at) now[i++].remove();
    patch(now[i], a[i], node);
    i++;
  }
  while (i < a.length) now[i++].remove();
}

/* ---- 曲が替わる時の動き ----
 * 文字の替わった所だけを動かす。曲を足しただけの時は、何も起きない */
export const OUT = 'cubic-bezier(.2, .8, .25, 1)';
export const STYLES = {        // from は文字が現れる前の姿。gap は1文字ごとの遅れ
  rise: { from: { opacity: 0, translate: '0 .55em' }, gap: 38, ms: 420 },
  pop: { from: { opacity: 0, scale: '.3', translate: '0 .3em' }, gap: 42, ms: 460, easing: 'cubic-bezier(.3, 1.7, .5, 1)' },
  float: { from: { opacity: 0, translate: '0 .9em', rotate: '14deg' }, gap: 55, ms: 620 },
  star: { from: { opacity: 0, scale: '1.7', filter: 'blur(5px) brightness(2)' }, gap: 48, ms: 520, spark: true },
  ink: { from: { opacity: 0, filter: 'blur(7px)', scale: '1.12' }, gap: 80, ms: 700 },
  flip: { from: { opacity: 0, transform: 'perspective(300px) rotateX(-95deg)' }, gap: 45, ms: 380 },
};
export const STYLE_OF = { '宇宙・星': 'star', '空・虹': 'float', '海・水': 'float', 'ガラス・水・泡': 'float', '和': 'ink', 'ファンタジー': 'star',
  '街と暮らし': 'flip', 'デフォルメ': 'pop', 'ゲーム': 'pop', '紙もの': 'pop' };
export const COUNTERS = /^(sung|tally)$/;    // 数字だけの欄は、動かさずに書き換える
export const outside = (node, selector) => [...node.querySelectorAll(selector)].filter(el => !el.closest('.rows'));

/** 画面の live と新しい fresh で、文字の替わる所（live 側）を返す */
export function changing(live, fresh) {
  const id = el => `${el.closest('[data-part]')?.dataset.part}|${el.dataset.text}`;
  const news = new Map(outside(fresh, '[data-text]').map(el => [id(el), el.textContent]));
  return outside(live, '[data-text]').filter(el => !COUNTERS.test(el.dataset.text) && news.get(id(el)) !== el.textContent);
}

/** 1文字ずつに分けている途中なら、元の文字列に戻す */
export function settleLetters() {
  root.querySelectorAll('.char:first-child').forEach(c => { const run = c.parentElement; run.textContent = run.textContent; });
}

/** 替わる文字を、上へ抜きながら消す */
export async function leave(els, photos) {
  const tall = el => getComputedStyle(el).writingMode.startsWith('vertical');
  ctx.leaving = els.flatMap(el => {
    const run = el.querySelector('.run') || el;
    return run.animate([{ opacity: 1, translate: '0 0' }, { opacity: 0, translate: tall(run) ? '.35em 0' : '0 -.4em' }],
      { duration: LEAVE_MS, easing: 'ease-in', fill: 'forwards' });
  }).concat(photos.map(img => img.animate([{ opacity: 1 }, { opacity: .15 }], { duration: LEAVE_MS, fill: 'forwards' })));
  await new Promise(r => setTimeout(r, LEAVE_MS));
}

/** 曲名を1文字ずつ出す。終わったら元の1つの文字列に戻す */
export function letters(el, style) {
  const run = el.querySelector('.run');
  if (!run) return;
  const text = run.textContent;
  const chars = [...new Intl.Segmenter('ja', { granularity: 'grapheme' }).segment(text)].map(c => c.segment);
  const gap = Math.min(style.gap, 900 / chars.length);      // 長い曲名でも、1秒ほどで出し切る
  run.replaceChildren(...chars.map(c => Object.assign(document.createElement('span'), { className: 'char', textContent: c })));
  const done = [...run.children].map((c, i) => c.animate([style.from, {}], { duration: style.ms, delay: i * gap, easing: style.easing || OUT, fill: 'backwards' }));
  if (style.spark) {
    const tall = getComputedStyle(el).writingMode.startsWith('vertical');
    const way = Math.min(tall ? run.offsetHeight : run.offsetWidth, tall ? el.clientHeight : el.clientWidth);
    const spark = Object.assign(document.createElement('i'), { className: 'spark' });
    run.append(spark);
    const to = d => (tall ? `0 ${d}px` : `${d}px 0`);
    spark.animate([{ translate: to(0), opacity: 0, scale: '.4' }, { opacity: 1, scale: '1', offset: .15 }, { opacity: 1, scale: '1', offset: .8 },
      { translate: to(way), opacity: 0, scale: '.2', rotate: '180deg' }], { duration: chars.length * gap + 260, easing: 'linear', fill: 'both' });
  }
  Promise.allSettled(done.map(a => a.finished)).then(() => { if (run.querySelector('.char') && run.textContent === text) run.textContent = text; });
}

/** 替わった文字と絵を出す。before は書き換える前の文字 */
export function enter(before) {
  const style = STYLES[ctx.pack.enter] || STYLES[STYLE_OF[ctx.pack.group]] || STYLES.rise;
  outside(root, '[data-text]').forEach(el => {
    if (COUNTERS.test(el.dataset.text) || before.get(el) === el.textContent) return;
    if (el.dataset.text === 'title') { letters(el, style); return; }
    (el.querySelector('.run') || el).animate([{ opacity: 0, translate: '.8em 0' }, { opacity: 1, translate: '0 0' }],
      { duration: 480, delay: 220, easing: OUT, fill: 'backwards' });
  });
  outside(root, 'img').forEach(img => { if (!before.has(img)) img.animate([{ opacity: .15, scale: '1.06' }, { opacity: 1, scale: '1' }], { duration: 600, easing: OUT }); });
}

/* ---- 描画 ---- */
