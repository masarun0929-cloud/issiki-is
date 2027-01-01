import { fill } from './fill.js';
import { fit } from './update.js';
import { ctx, HOLD_MS, REST_MS, LIST_HOLD_MS, LIST_END_MS, SWITCH_MS, EDGE, FADE_PX, TICK_MS, root } from './state.js';

export function place() {
  const w = innerWidth, h = innerHeight;
  const scale = Math.min(w / ctx.pack.width, h / ctx.pack.minHeight);
  const width = Math.min(w / scale, ctx.pack.maxWidth);
  const height = Math.min(h / scale, ctx.pack.maxHeight);
  root.style.width = `${width}px`;
  root.style.height = `${height}px`;
  root.style.left = `${(w - width * scale) / 2}px`;
  root.style.top = `${ctx.pack.bottom ? h - height * scale : 0}px`;
  root.style.transform = `scale(${scale})`;
}

/** 止まっている間は描き直しが起きないよう、動く時だけアニメーションを作る。
 *  動くもの全部のコマをそろえ、同じ描き直しにまとめる。from は、途中から続ける時の位置 */
export function slide(target, axis, distance, speed, from = 0) {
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
export function fitText(el) {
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
export function fitOnce(el) {
  const key = () => `${el.textContent}|${el.clientWidth}|${el.clientHeight}`;
  const known = ctx.texts.get(el);
  if (known?.key === key()) return known.job;
  known?.job?.stop();
  const job = fitText(el);
  ctx.texts.set(el, { job, key: key() });
  return job;
}

/* 一覧は、行を1つずつ動かす。最後の曲が端に着いたら止まり、切り替わって1曲目に戻る。
 * 流す距離を dist とし、どの行も同じ時計で動かす */

/** 並びに沿った行の動き。at は止まっている時の位置、size は行の長さ */
export function rowFrames(axis, at, size, room, dist, clipped) {
  const alpha = y => (clipped ? 1 : Math.max(0, Math.min(1, 1 + y / FADE_PX, 1 + (room - y - size) / FADE_PX)));
  const marks = clipped ? [] : [at + size - room - FADE_PX, at + size - room, at, at + FADE_PX].filter(g => g > 0 && g < dist).sort((a, b) => a - b);
  return [0, ...marks, dist].map(g => ({ offset: g / dist, translate: axis === 'X' ? `${-g}px 0px` : `0px ${-g}px`, opacity: alpha(at - g) }));
}

/** data-path の線に沿った動き。線が | で分かれていれば、端で消えて次の線の端から出る */
export function pathOf(box) {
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
export function pathFrames({ lines, fade, total, point }, spot, dist) {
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
export function flow(box) {
  const kind = box.dataset.list;
  const pages = [...box.querySelectorAll('.rows')];
  const all = pages.flatMap(ol => [...ol.children]);
  const items = all.filter(li => !li.classList.contains('blank'));   // 高さを空けるだけの行は、流す曲に数えない
  const across = kind === 'across';
  const axis = across ? 'X' : 'Y';
  let dist, room, over, spots, path;
  if (!items.length) { ctx.lists.get(box)?.stop(); ctx.lists.delete(box); box.classList.remove('is-long'); return; }   // 枠だけ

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
    const end = Math.max(measure(), kind === 'stack' || all.length > items.length ? 0 : across ? pages[0].offsetWidth : pages[0].offsetHeight);
    over = end > room + 1;
    dist = end - room + (EDGE[kind] || 0);
    if (kind === 'stack') {     // 傾けた行は、角が枠の下へ出る分だけ余分に流す
      const scale = root.getBoundingClientRect().width / root.offsetWidth || 1;
      dist += Math.max(0, items.at(-1).getBoundingClientRect().height / scale - spots.at(-1).size) / 2;
    }
  }

  const known = ctx.lists.get(box);
  const key = over ? JSON.stringify([spots, dist, room]) : '';
  box.classList.toggle('is-long', over);
  if (known && known.key === key && known.count === items.length) return;
  const from = Math.min(known?.offset() || 0, Math.max(0, dist));
  known?.stop();
  if (!over) { ctx.lists.set(box, { key, count: items.length, offset: () => 0, stop() {} }); return; }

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
  ctx.lists.set(box, {
    key, count: items.length,
    offset: () => (leaving ? 0 : Math.min(1, Math.max(0, (document.timeline.currentTime - startTime) / duration)) * dist),
    stop: () => { clearTimeout(timer); [...anims, ...fades].forEach(a => a.cancel()); },
  });
}
