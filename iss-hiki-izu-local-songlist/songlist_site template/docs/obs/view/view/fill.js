import { currentIndex, upcoming, sung, songText } from '../../setlist.js';
import { jacketOf } from './pack.js';
import { refresh } from './update.js';
import { ctx } from './state.js';

export function fill(node, values, picture) {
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

const MIN_ROWS = 3;   // 曲が少なくても、一覧の枠がつぶれないように空けておく曲数

export function build(pack, s) {
  const cur = s.items[currentIndex(s)];
  const up = s.showNext ? upcoming(s) : null;
  const main = cur || up;             // 曲間は、次に歌う曲を大きく出す
  const done = s.showSung ? sung(s) : [];
  const empty = !main && !done.length;   // まだ曲がない。枠だけを、文字を空けて出す

  const card = document.importNode(pack.body, true);   // cloneNode だと、組み込むまで絵が読み込まれない
  const sungCount = s.items.filter(it => it.at != null).length;
  const total = s.items.length;
  const upText = up && songText(s, up);
  const nth = it => (s.showCount && it.count != null ? `${it.count + 1}回目` : '');
  const drop = part => card.querySelectorAll(`[data-part="${part}"]`).forEach(el => el.remove());
  if (!main && !empty) drop('now');
  if (!cur || !up) drop('next');
  if (!s.showSung) drop('list');      // 歌った曲がまだなくても、一覧の枠は出しておく
  card.classList.toggle('no-now', !main && !empty);
  card.classList.toggle('no-next', !cur || !up);
  card.classList.toggle('no-list', !s.showSung);
  card.classList.toggle('has-photo', !!ctx.photo);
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
    if (/^(scroll|across)$/.test(box.dataset.list)) {
      while (rows.length < MIN_ROWS) {
        const li = template.content.firstElementChild.cloneNode(true);
        fill(li, { no: '00', n: '0', title: '\u00a0', artist: '\u00a0' }, jacketOf(''));
        li.classList.add('blank');
        li.setAttribute('aria-hidden', 'true');
        rows.push(li);
      }
    }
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
    if (!pages.length) pages.push(Object.assign(document.createElement('ol'), { className: 'rows' }));
    box.replaceChildren(...pages);
  });
  card.querySelectorAll('[data-text="state"]').forEach(el => { el.dataset.word = cur || empty ? el.dataset.now || 'NOW PLAYING' : el.dataset.next || 'NEXT'; });
  const states = [...card.querySelectorAll('[data-text="state"]')];
  states.forEach(el => { el.textContent = el.dataset.word; el.removeAttribute('data-text'); });
  // 一覧の行はもう埋めてあるので、行の外だけを埋める
  const rowTexts = [...card.querySelectorAll('.rows [data-text], .rows [data-img]')];
  const saved = rowTexts.map(el => [el, el.getAttribute('data-text')]);
  rowTexts.forEach(el => { el.removeAttribute('data-text'); if (el.hasAttribute('data-img')) el.removeAttribute('data-img'); });
  fill(card, {
    ...(main ? songText(s, main) : empty && { title: '\u00a0', artist: '\u00a0' }), count: main ? nth(main) : '', next: upText?.title, 'next-artist': upText?.artist,
    prev: done.length ? songText(s, done.at(-1)).title : '', sung: String(sungCount),
    // 次の曲を隠している時は、残りの曲数も分からないようにする
    tally: s.showNext && !empty ? `${sungCount}/${total}` : `${sungCount}曲`,
  }, ctx.photo || (main ? jacketOf(main.title) : jacketOf('')));
  saved.forEach(([el, v]) => { if (v) el.setAttribute('data-text', v); });
  return card;
}

/* ---- 大きさ合わせと、入りきらない分の自動送り ----
 * 動くのは、1行に入りきらない文字と、入りきらない一覧だけ。
 * 書き換えのたびに refresh を呼ぶ。変わっていない所の動きは、そのまま続く */

/** 台紙の大きさで組み、ソースに収まるよう台紙ごと拡大縮小する */
