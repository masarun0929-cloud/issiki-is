import { cleanState, currentIndex, upcoming, sung, songText } from '../setlist.js';
import { read, write, listen, loadFile, keepOffline } from '../link.js';
import { parsePack } from '../pack.js';

const params = new URLSearchParams(location.search);
const viewKey = params.get('key') || '';          // 操作画面が作るURLに付いている、読み取り専用の鍵
const fixedDesign = params.get('design') || '';   // 付けたソースだけ、操作画面の設定と違うデザインにできる
const FALLBACK = 'widget';
const FADE_MS = 100;     // 前の曲を消す時間。view.css の is-hidden と合わせる
const HOLD_MS = 2500;    // 流し始める前と、端に着いた後の間
const REST_MS = 6000;    // 頭に戻ってから、次に流し始めるまで
const LIST_HOLD_MS = 4000;   // 一覧が流れ始めるまで。1曲目に戻るたびに、また止まる
const LIST_END_MS = 3000;    // 最後の曲が見えてから、1曲目に戻るまで
const SWITCH_MS = 300;       // 1曲目に戻る時の、消える時間と現れる時間
const EDGE = { scroll: 16, across: 28 };   // 端のぼかし（view.css の mask）が、最後の曲に掛からないように空ける幅
const FADE_PX = 24;      // 枠の無い一覧で、端の行が消えるまでの距離
const LEAVE_MS = 260;    // 前の曲名が抜ける時間
const TICK_MS = 100 / 3; // 文字送りは毎秒30コマ。60コマにすると、描き直しの負荷が倍になる
const JACKETS = ['night', 'sea', 'city', 'rain', 'candy', 'snow', 'stage', 'aurora'];
const root = document.getElementById('view');
const sheet = document.getElementById('design-css');

/* ---- デザインの読み込み ---- */
const packs = new Map();
async function getPack(id) {
  if (packs.has(id)) return packs.get(id);
  let pack = null;
  try {
    if (id.startsWith('my:')) pack = parsePack(await loadFile(viewKey, id.replace(':', '-')));
    else if (/^[a-z0-9-]+$/.test(id)) {
      const res = await fetch(`designs/${id}.html`);
      if (res.ok) pack = parsePack(await res.text());
    }
  } catch (_) { /* 読めないデザインは、下で標準のものに替える */ }
  if (!pack) return id === FALLBACK ? null : getPack(FALLBACK);
  packs.set(id, pack);
  return pack;
}

/* ---- 中身の流し込み ---- */
function jacketOf(title) {     // 曲名から毎回同じ絵を選ぶ
  let h = 7;
  for (const ch of title) h = (h * 31 + ch.codePointAt(0)) >>> 0;
  return `art/${JACKETS[(h >>> 5) % JACKETS.length]}.webp`;
}

function fill(node, values, picture) {
  node.querySelectorAll('[data-text]').forEach(el => {
    const text = values[el.dataset.text];
    if (text == null || text === '') { el.remove(); return; }
    el.textContent = '';
    const run = document.createElement('bdi');   // デザイン側の span への指定が掛からないようにする
    run.className = 'run';
    run.textContent = (el.dataset.before || '') + text + (el.dataset.after || '');
    el.append(run);
  });
  node.querySelectorAll('[data-img]').forEach(img => { img.src = picture; img.alt = ''; });
}

function build(pack, s) {
  const cur = s.items[currentIndex(s)];
  const up = s.showNext ? upcoming(s) : null;
  const main = cur || up;             // 曲間は、次に歌う曲を大きく出す
  const done = s.showSung ? sung(s) : [];
  if (!main && !done.length) return null;

  const card = document.importNode(pack.body, true);   // cloneNode だと、組み込むまで絵が読み込まれない
  const sungCount = s.items.filter(it => it.at != null).length;
  const total = s.items.length;
  const upText = up && songText(s, up);
  const nth = it => (s.showCount && it.count != null ? `${it.count + 1}回目` : '');
  const drop = part => card.querySelectorAll(`[data-part="${part}"]`).forEach(el => el.remove());
  if (!main) drop('now');
  if (!cur || !up) drop('next');
  if (!done.length) drop('list');
  card.classList.toggle('no-now', !main);
  card.classList.toggle('no-next', !cur || !up);
  card.classList.toggle('no-list', !done.length);
  card.classList.toggle('has-photo', !!photo);
  card.classList.toggle('is-break', !cur);
  card.classList.toggle('is-moving', s.motion && !!cur);
  card.style.setProperty('--c', s.color || pack.color);
  card.style.setProperty('--alpha', `${s.alpha ?? pack.alpha}%`);
  card.style.setProperty('--ratio', total ? sungCount / total : 0);

  card.querySelectorAll('[data-list]').forEach(box => {
    const template = box.querySelector('template');
    if (!template) return;
    const rows = done.map((it, i) => {
      const li = template.content.firstElementChild.cloneNode(true);
      fill(li, { no: String(i + 1).padStart(2, '0'), n: String(i + 1), ...songText(s, it), count: nth(it) }, jacketOf(it.title));
      return li;
    });
    // stack は、size 曲ごとに ol を分ける（どの組も同じ並びになる）
    const size = box.dataset.list === 'stack' ? Number(box.dataset.size) || 6 : rows.length || 1;
    const pages = [];
    for (let i = 0; i < rows.length; i += size) {
      const ol = Object.assign(document.createElement('ol'), { className: 'rows' });
      const list = rows.slice(i, i + size);
      list.forEach((li, k) => li.style.setProperty('--i', k));
      ol.append(...list);
      pages.push(ol);
    }
    box.replaceChildren(...pages);
  });
  card.querySelectorAll('[data-text="state"]').forEach(el => { el.dataset.word = cur ? el.dataset.now || 'NOW PLAYING' : el.dataset.next || 'NEXT'; });
  const states = [...card.querySelectorAll('[data-text="state"]')];
  states.forEach(el => { el.textContent = el.dataset.word; el.removeAttribute('data-text'); });
  // 一覧の行はもう埋めてあるので、行の外だけを埋める
  const rowTexts = [...card.querySelectorAll('.rows [data-text], .rows [data-img]')];
  const saved = rowTexts.map(el => [el, el.getAttribute('data-text')]);
  rowTexts.forEach(el => { el.removeAttribute('data-text'); if (el.hasAttribute('data-img')) el.removeAttribute('data-img'); });
  fill(card, {
    ...(main && songText(s, main)), count: main ? nth(main) : '', next: upText?.title, 'next-artist': upText?.artist,
    prev: done.length ? songText(s, done.at(-1)).title : '', sung: String(sungCount),
    // 次の曲を隠している時は、残りの曲数も分からないようにする
    tally: s.showNext ? `${sungCount}/${total}` : `${sungCount}曲`,
  }, photo || (main ? jacketOf(main.title) : jacketOf('')));
  saved.forEach(([el, v]) => { if (v) el.setAttribute('data-text', v); });
  return card;
}

/* ---- 大きさ合わせと、入りきらない分の自動送り ----
 * 動くのは、1行に入りきらない文字と、入りきらない一覧だけ。
 * 書き換えのたびに refresh を呼ぶ。変わっていない所の動きは、そのまま続く */
let pack = null;
const texts = new Map();   // 1行の文字 → { key, job }
const lists = new Map();   // 一覧 → { stop, … }

/** 台紙の大きさで組み、ソースに収まるよう台紙ごと拡大縮小する */
function place() {
  const w = innerWidth, h = innerHeight;
  const scale = Math.min(w / pack.width, h / pack.minHeight);
  const width = Math.min(w / scale, pack.maxWidth);
  const height = Math.min(h / scale, pack.maxHeight);
  root.style.width = `${width}px`;
  root.style.height = `${height}px`;
  root.style.left = `${(w - width * scale) / 2}px`;
  root.style.top = `${pack.bottom ? h - height * scale : 0}px`;
  root.style.transform = `scale(${scale})`;
}

/** 止まっている間は描き直しが起きないよう、動く時だけアニメーションを作る。
 *  動くもの全部のコマをそろえ、同じ描き直しにまとめる。from は、途中から続ける時の位置 */
function slide(target, axis, distance, speed, from = 0) {
  const job = { timer: 0, anims: [], running: false };
  const at = d => ({ transform: d ? `translate${axis}(${d}px)` : 'none' });
  const wait = (ms, next) => { job.timer = setTimeout(next, ms); };
  const run = (frames, ms, next) => {
    const count = Math.max(1, Math.round(ms / TICK_MS));
    const a = target.animate(frames, { duration: count * TICK_MS, easing: `steps(${count})`, fill: 'forwards' });
    a.startTime = Math.ceil(document.timeline.currentTime / TICK_MS) * TICK_MS;
    job.anims.push(a);
    a.onfinish = next;
  };
  const reset = () => { job.anims.forEach(a => a.cancel()); job.anims = []; };
  const pass = start => run([at(start), at(distance)], Math.abs(distance - start) / speed * 1000,
    () => wait(HOLD_MS, () => run([{ opacity: 1 }, { opacity: 0 }], 300, () => {
      reset();
      target.animate([{ opacity: 0 }, { opacity: 1 }], 300);
      wait(REST_MS, () => pass(0));
    })));
  job.start = () => { job.running = true; if (from) pass(from); else wait(HOLD_MS, () => pass(0)); };
  job.stop = () => { job.running = false; clearTimeout(job.timer); reset(); };
  job.position = () => new DOMMatrixReadOnly(getComputedStyle(target).transform)[axis === 'X' ? 'm41' : 'm42'];
  job.once = HOLD_MS * 2 + Math.abs(distance) / speed * 1000;   // 端まで見せるのに要る時間
  return job;
}

/** 1行の文字は、まず少し縮め、それでも入らなければ流す（流す動きを返す） */
function fitText(el) {
  const run = el.querySelector('.run');
  if (!run) return null;
  el.style.fontSize = '';
  const css = getComputedStyle(el);
  const tall = css.writingMode.startsWith('vertical');
  const room = () => (tall ? el.clientHeight - parseFloat(css.paddingTop) - parseFloat(css.paddingBottom)
    : el.clientWidth - parseFloat(css.paddingLeft) - parseFloat(css.paddingRight));
  const length = () => (tall ? run.offsetHeight : run.offsetWidth);
  if (room() <= 0 || length() <= room() + 1) return null;   // 1px は端数の丸め
  const size = parseFloat(css.fontSize);
  const k = Math.max(Number(el.dataset.fit) || .7, room() / length() * .99);
  el.style.fontSize = `${size * k}px`;
  const over = length() - room();   // 縮めると枠の幅も変わることがあるので、測り直す
  return over > 1 ? slide(run, tall ? 'Y' : 'X', -over, 45) : null;
}

/** 文字か枠の大きさが変わった時だけ、合わせ直す */
function fitOnce(el) {
  const key = () => `${el.textContent}|${el.clientWidth}|${el.clientHeight}`;
  const known = texts.get(el);
  if (known?.key === key()) return known.job;
  known?.job?.stop();
  const job = fitText(el);
  texts.set(el, { job, key: key() });
  return job;
}

/* 一覧は、行を1つずつ動かす。最後の曲が端に着いたら止まり、切り替わって1曲目に戻る。
 * 流す距離を dist とし、どの行も同じ時計で動かす */

/** 並びに沿った行の動き。at は止まっている時の位置、size は行の長さ */
function rowFrames(axis, at, size, room, dist, clipped) {
  const alpha = y => (clipped ? 1 : Math.max(0, Math.min(1, 1 + y / FADE_PX, 1 + (room - y - size) / FADE_PX)));
  const marks = clipped ? [] : [at + size - room - FADE_PX, at + size - room, at, at + FADE_PX].filter(g => g > 0 && g < dist).sort((a, b) => a - b);
  return [0, ...marks, dist].map(g => ({ offset: g / dist, translate: axis === 'X' ? `${-g}px 0px` : `0px ${-g}px`, opacity: alpha(at - g) }));
}

/** data-path の線に沿った動き。線が | で分かれていれば、端で消えて次の線の端から出る */
function pathOf(box) {
  const lines = box.dataset.path.split('|').map(d => {
    const line = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    line.setAttribute('d', d);
    return { line, length: line.getTotalLength() };
  });
  const gap = Number(box.dataset.gap) || 60;
  const start = Number(box.dataset.start) || 0;      // 1曲目を置く、線の端からの距離
  const fade = Math.max(1, Math.min(start || 40, 40));
  const total = lines.reduce((n, l) => n + l.length, 0);
  const point = (l, d) => { const { x, y } = l.line.getPointAtLength(d); return `${x.toFixed(2)}px ${y.toFixed(2)}px`; };
  const place = d => {
    for (const l of lines) { if (d <= l.length) return point(l, d); d -= l.length; }
    return point(lines.at(-1), lines.at(-1).length);
  };
  return { lines, gap, start, fade, total, point, place };
}

/** spot は止まっている時の、線の端からの距離。そこから dist だけ、線の端へ向かって動く */
function pathFrames({ lines, fade, total, point }, spot, dist) {
  const frames = [];
  let before = total;
  for (const l of [...lines].reverse()) {
    before -= l.length;
    const stops = new Set([0, fade, l.length - fade, l.length, spot - before, spot - dist - before]);
    const straight = !/[acqst]/i.test(l.line.getAttribute('d'));
    if (!straight) for (let d = 0; d < l.length; d += 14) stops.add(d);
    for (const d of [...stops].filter(x => x >= 0 && x <= l.length && before + x <= spot && before + x >= spot - dist).sort((a, b) => b - a)) {
      frames.push({ offset: Math.min(1, Math.max(0, (spot - before - d) / dist)), translate: point(l, d), opacity: Math.max(0, Math.min(1, d / fade, (l.length - d) / fade)) });
    }
  }
  if (!frames.length) return [{ opacity: 0 }, { opacity: 0 }];     // 線の上を一度も通らない
  return [{ ...frames[0], offset: 0 }, ...frames, { ...frames.at(-1), offset: 1 }];
}

/** 一覧が入りきらない時だけ、しばらく止めてから最後の曲まで流し、1曲目に戻す。これをくり返す。曲が増えたら、今の位置から続ける */
function flow(box) {
  const kind = box.dataset.list;
  const pages = [...box.querySelectorAll('.rows')];
  const items = pages.flatMap(ol => [...ol.children]);
  const across = kind === 'across';
  const axis = across ? 'X' : 'Y';
  let dist, room, over, spots, path;

  box.classList.remove('is-long');
  if (kind === 'path') {
    path = pathOf(box);
    spots = items.map((_, i) => path.start + i * path.gap);
    items.forEach((li, i) => { li.style.translate = path.place(spots[i]); li.style.opacity = spots[i] > path.total ? 0 : ''; });
    const size = Number(box.dataset.size) || 8;
    over = items.length > size;
    dist = (items.length - size) * path.gap;      // 最後の曲が、流さない時の最後の位置に来るまで
    room = path.total;
  } else {
    room = across ? box.clientWidth : box.clientHeight;
    if (kind === 'stack') pages.forEach((p, i) => { p.style.top = `${i * room}px`; });
    const measure = () => {
      spots = items.map(li => (across ? { at: li.offsetLeft, size: li.offsetWidth }
        : { at: li.offsetTop + (kind === 'stack' ? li.parentElement.offsetTop : 0), size: li.offsetHeight }));
      return Math.max(0, ...spots.map(p => p.at + p.size));
    };
    const end = Math.max(measure(), kind === 'stack' ? 0 : across ? pages[0].offsetWidth : pages[0].offsetHeight);
    over = end > room + 1;
    dist = end - room + (EDGE[kind] || 0);
    if (kind === 'stack') {     // 傾けた行は、角が枠の下へ出る分だけ余分に流す
      const scale = root.getBoundingClientRect().width / root.offsetWidth || 1;
      dist += Math.max(0, items.at(-1).getBoundingClientRect().height / scale - spots.at(-1).size) / 2;
    }
  }

  const known = lists.get(box);
  const key = over ? JSON.stringify([spots, dist, room]) : '';
  box.classList.toggle('is-long', over);
  if (known && known.key === key && known.count === items.length) return;
  const from = Math.min(known?.offset() || 0, Math.max(0, dist));
  known?.stop();
  if (!over) { lists.set(box, { key, count: items.length, offset: () => 0, stop() {} }); return; }

  const speed = Math.min(50, Math.max(28, dist / 60));   // 曲が多い時は少し速め、最後までが長くなりすぎないようにする
  const count = Math.max(1, Math.round(dist / speed * 1000 / TICK_MS));
  const duration = count * TICK_MS;
  const now = document.timeline.currentTime;
  let startTime = Math.ceil((now + (from ? 0 : LIST_HOLD_MS)) / TICK_MS) * TICK_MS - Math.round(from / dist * count) * TICK_MS;
  const run = (target, frames) => {
    const a = target.animate(frames, { duration, easing: `steps(${count})`, fill: 'both' });
    a.startTime = startTime;
    return a;
  };
  const anims = items.map((li, i) => run(li, path ? pathFrames(path, spots[i], dist)
    : rowFrames(axis, spots[i].at, spots[i].size, room, dist, kind !== 'stack')));

  const bar = box.parentElement.querySelector('[data-scrollbar]');
  if (bar) {
    const thumb = bar.firstElementChild;
    const length = Math.max(20, bar.clientHeight * room / (room + dist));
    thumb.style.height = `${length}px`;
    anims.push(run(thumb, [{ translate: '0px 0px' }, { translate: `0px ${bar.clientHeight - length}px` }]));
  }
  // 最後の曲を見せたら、曲の並びだけを消し、1曲目に戻してから出す（枠は消さない）
  let timer = 0;
  let fades = [];
  let leaving = false;
  const fade = frames => pages.map(ol => ol.animate(frames, { duration: SWITCH_MS, easing: `steps(${Math.round(SWITCH_MS / TICK_MS)})`, fill: 'both' }));
  const back = () => {
    const gone = fades;
    startTime = Math.ceil((document.timeline.currentTime + SWITCH_MS + LIST_HOLD_MS) / TICK_MS) * TICK_MS;
    anims.forEach(a => { a.startTime = startTime; });
    leaving = false;
    fades = fade([{ opacity: 0 }, {}]);
    gone.forEach(a => a.cancel());
    const shown = fades;
    shown[0].onfinish = () => shown.forEach(a => a.cancel());
  };
  anims[0].onfinish = () => {
    timer = setTimeout(() => {
      leaving = true;
      fades = fade([{}, { opacity: 0 }]);
      fades[0].onfinish = back;
    }, LIST_END_MS);
  };
  lists.set(box, {
    key, count: items.length,
    offset: () => (leaving ? 0 : Math.min(1, Math.max(0, (document.timeline.currentTime - startTime) / duration)) * dist),
    stop: () => { clearTimeout(timer); [...anims, ...fades].forEach(a => a.cancel()); },
  });
}

/** 書き換えた後に、はみ出しを見直す */
function refresh() {
  for (const [el, t] of texts) if (!root.contains(el)) { t.job?.stop(); texts.delete(el); }
  for (const [box, l] of lists) if (!root.contains(box)) { l.stop(); lists.delete(box); }
  root.querySelectorAll('[data-fit]').forEach(el => { const job = fitOnce(el); if (job && !job.running) job.start(); });
  root.querySelectorAll('[data-list]').forEach(box => { if (box.querySelector('.rows')) flow(box); });
}

/** 大きさが変わった時は、全部組み直す */
function fit() {
  texts.forEach(t => t.job?.stop());
  lists.forEach(l => l.stop());
  texts.clear();
  lists.clear();
  if (!pack || !root.firstElementChild) return;
  place();
  refresh();
}

/* ---- 変わった所だけの書き換え ---- */
const keyOf = n => `${n.nodeName}|${n.dataset?.part || ''}|${n.dataset?.text || ''}|${n.nodeName === 'IMG' ? n.getAttribute('src') : ''}`;

/** old（前に組んだもの）と fresh（今組んだもの）の違いだけを、画面の live に移す。
 *  live には大きさ合わせの結果も付いているので、違いのない所には触れない */
function patch(live, old, fresh) {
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
const OUT = 'cubic-bezier(.2, .8, .25, 1)';
const STYLES = {        // from は文字が現れる前の姿。gap は1文字ごとの遅れ
  rise: { from: { opacity: 0, translate: '0 .55em' }, gap: 38, ms: 420 },
  pop: { from: { opacity: 0, scale: '.3', translate: '0 .3em' }, gap: 42, ms: 460, easing: 'cubic-bezier(.3, 1.7, .5, 1)' },
  float: { from: { opacity: 0, translate: '0 .9em', rotate: '14deg' }, gap: 55, ms: 620 },
  star: { from: { opacity: 0, scale: '1.7', filter: 'blur(5px) brightness(2)' }, gap: 48, ms: 520, spark: true },
  ink: { from: { opacity: 0, filter: 'blur(7px)', scale: '1.12' }, gap: 80, ms: 700 },
  flip: { from: { opacity: 0, transform: 'perspective(300px) rotateX(-95deg)' }, gap: 45, ms: 380 },
};
const STYLE_OF = { '宇宙・星': 'star', '空・虹': 'float', '海・水': 'float', 'ガラス・水・泡': 'float', '和': 'ink', 'ファンタジー': 'star',
  '街と暮らし': 'flip', 'デフォルメ': 'pop', 'ゲーム': 'pop', '紙もの': 'pop' };
const COUNTERS = /^(sung|tally)$/;    // 数字だけの欄は、動かさずに書き換える
const outside = (node, selector) => [...node.querySelectorAll(selector)].filter(el => !el.closest('.rows'));

/** 画面の live と新しい fresh で、文字の替わる所（live 側）を返す */
function changing(live, fresh) {
  const id = el => `${el.closest('[data-part]')?.dataset.part}|${el.dataset.text}`;
  const news = new Map(outside(fresh, '[data-text]').map(el => [id(el), el.textContent]));
  return outside(live, '[data-text]').filter(el => !COUNTERS.test(el.dataset.text) && news.get(id(el)) !== el.textContent);
}

/** 1文字ずつに分けている途中なら、元の文字列に戻す */
function settleLetters() {
  root.querySelectorAll('.char:first-child').forEach(c => { const run = c.parentElement; run.textContent = run.textContent; });
}

let leaving = [];
/** 替わる文字を、上へ抜きながら消す */
async function leave(els, photos) {
  const tall = el => getComputedStyle(el).writingMode.startsWith('vertical');
  leaving = els.flatMap(el => {
    const run = el.querySelector('.run') || el;
    return run.animate([{ opacity: 1, translate: '0 0' }, { opacity: 0, translate: tall(run) ? '.35em 0' : '0 -.4em' }],
      { duration: LEAVE_MS, easing: 'ease-in', fill: 'forwards' });
  }).concat(photos.map(img => img.animate([{ opacity: 1 }, { opacity: .15 }], { duration: LEAVE_MS, fill: 'forwards' })));
  await new Promise(r => setTimeout(r, LEAVE_MS));
}

/** 曲名を1文字ずつ出す。終わったら元の1つの文字列に戻す */
function letters(el, style) {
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
function enter(before) {
  const style = STYLES[pack.enter] || STYLES[STYLE_OF[pack.group]] || STYLES.rise;
  outside(root, '[data-text]').forEach(el => {
    if (COUNTERS.test(el.dataset.text) || before.get(el) === el.textContent) return;
    if (el.dataset.text === 'title') { letters(el, style); return; }
    (el.querySelector('.run') || el).animate([{ opacity: 0, translate: '.8em 0' }, { opacity: 1, translate: '0 0' }],
      { duration: 480, delay: 220, easing: OUT, fill: 'backwards' });
  });
  outside(root, 'img').forEach(img => { if (!before.has(img)) img.animate([{ opacity: .15, scale: '1.06' }, { opacity: 1, scale: '1' }], { duration: 600, easing: OUT }); });
}

/* ---- 描画 ---- */
let photo = '';
let photoId = 0;
let latest = 0;
let shown = '';
let timer = 0;       // 消してから出し直す途中なら 0 以外
let clean = null;    // 画面に出しているカードの、組んだ直後の写し

async function draw(s) {
  const turn = ++latest;     // 読み込み中に次の内容が来たら、古い方は捨てる
  const next = await getPack(fixedDesign || s.design);
  let picture = photo;
  if (s.imageId !== photoId) {
    picture = s.imageId ? await loadFile(viewKey, `image-${s.imageId}`).catch(() => null) : '';
    if (turn !== latest) return;
    // 読めなかった時は番号を控えず、次に描く時にもう一度読む
    if (picture == null) picture = ''; else photoId = s.imageId;
  }
  if (turn !== latest || !next) return;
  photo = picture;

  const card = s.visible ? build(next, s) : null;
  const key = card ? next.css + card.outerHTML : '';
  if (key === shown) return;           // 見た目が同じなら何もしない
  const first = !shown;
  shown = key;
  // 絵の大きさで配置が変わるので、読み終わってから組む（読めない絵は待ち続けない）
  const ready = () => card && Promise.race([Promise.allSettled([...card.querySelectorAll('img')].map(i => i.decode())), new Promise(r => setTimeout(r, 800))]);

  // 同じデザインのままなら、消さずに変わった所だけを書き換える
  if (card && clean && !timer && pack === next) {
    await ready();
    if (shown !== key || timer) return;
    const live = root.firstElementChild;
    const pictures = new Set(outside(card, 'img').map(i => i.getAttribute('src')));
    const words = changing(live, card);
    const photos = outside(live, 'img').filter(i => !pictures.has(i.getAttribute('src')));
    if (words.length || photos.length) {
      await leave(words, photos);
      if (shown !== key || timer) return;      // 続けて押された。消えた文字は、次の描画が出し直す
    }
    settleLetters();
    const before = new Map([...outside(live, '[data-text]')].map(el => [el, words.includes(el) ? null : el.textContent]));
    outside(live, 'img').forEach(i => before.set(i, ''));
    const copy = card.cloneNode(true);
    patch(live, clean, card);
    clean = copy;
    leaving.forEach(a => a.cancel());
    leaving = [];
    refresh();
    enter(before);
    return;
  }

  clearTimeout(timer);
  root.classList.add('is-hidden');
  timer = setTimeout(async () => {
    await ready();
    if (shown !== key) return;
    timer = 0;
    pack = next;
    if (sheet.textContent !== next.css) sheet.textContent = next.css;
    clean = card?.cloneNode(true) || null;
    root.replaceChildren(...(card ? [card] : []));
    fit();
    if (card) root.classList.remove('is-hidden');
  }, first ? 0 : FADE_MS);
}

let resizeTimer = 0;
addEventListener('resize', () => { clearTimeout(resizeTimer); resizeTimer = setTimeout(fit, 150); });

if (params.has('demo')) {
  import('./demo.js').then(m => {
    const base = m.demoState(params.get('demo'));
    if (params.get('demo') !== 'parent') { draw(base); return; }
    // 設定画面の見本。親の画面から届いた設定で出す
    addEventListener('message', e => {
      if (e.origin === location.origin && e.data?.look) draw(cleanState({ ...base, ...e.data.look }));
    });
    parent.postMessage('ready', location.origin);
  });
} else {
  let now = { rev: 0, state: null };   // state が null なら、まだ一度も操作していない
  let streaming = false;
  let start = 0;
  let line = null;
  let trouble = viewKey ? '' : '操作画面に出ているURLを、OBSに貼り直してください';

  /** 準備中の人にだけ見える案内。配信中は出さない */
  const hint = () => {
    const el = document.getElementById('hint');
    const empty = !now.state?.items.length && now.state?.visible !== false;
    el.textContent = trouble || (now.rev && empty ? 'つながりました。ここにセトリが出ます' : '');
    el.hidden = streaming || !el.textContent;
  };
  const apply = next => {
    now = next;
    if (now.state) draw(now.state);
    hint();
  };
  const setStreaming = (on, at) => { streaming = on; if (at) { start = at; write('start', at); line?.send({ start }); } hint(); };
  addEventListener('obsStreamingStarted', () => setStreaming(true, Date.now()));
  addEventListener('obsStreamingStopped', () => setStreaming(false));
  window.obsstudio?.getStatus?.(s => setStreaming(!!s?.streaming));

  // まず控えを出し、つながったら新しい内容に替える
  const kept = await read('kept');
  start = await read('start') || 0;
  apply(kept?.key === viewKey && kept.state ? { rev: kept.rev, state: cleanState(kept.state) } : now);
  if (viewKey) line = listen({
    key: viewKey,
    view: true,
    rev: () => now.rev,
    onOpen: () => { if (start) line.send({ start }); },
    async onData({ rev, state }) {
      trouble = '';
      if (state === undefined) { hint(); return; }
      apply({ rev, state: state && cleanState(state) });
      await write('kept', { key: viewKey, rev, state });
    },
    onError(status) {
      if (status === 401) trouble = '操作画面に出ているURLを、OBSに貼り直してください';
      hint();
    },
  });

  keepOffline([location.href, 'view.css', 'view.js', '../setlist.js', '../link.js', '../pack.js',
    ...JACKETS.map(n => `art/${n}.webp`), `designs/${FALLBACK}.html`]);
}
