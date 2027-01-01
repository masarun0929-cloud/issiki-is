import { state } from '../../../store.js';
import { $, escapeHtml } from '../../../utils.js';
import { setlistBalance } from '../../../domain-compat.js';
import { icon } from '../../../icons.js';
import { startObs } from './storage.js';
import { setlistItems } from './actions.js';
import { initSetlistDrag } from './drag.js';
import { ctx } from './state.js';

/* ── プランナー描画 ────────────────────────────────────────────────────── */

export function renderSetlistPlanner(message = '') {
  const wrap = $('#setlist-planner');
  if (!wrap) return;
  if (!wrap.firstElementChild) {
    wrap.innerHTML = skeletonHtml();
    initSetlistMenu(wrap);
    initSetlistDrag();
    if (ctx.obs) ctx.obs.paint(); else startObs();
  }
  renderSetlistItems();
  if (message) say(message);
}

export function say(message) {
  const el = document.getElementById('setlist-message');
  if (!el) return;
  el.textContent = message;
  clearTimeout(ctx.messageTimer);
  ctx.messageTimer = setTimeout(() => { el.textContent = ''; }, 3000);
}

export function skeletonHtml() {
  const format = state.setlist.copyFormat;
  return `
    <div class="setlist-head">
      <h3>今日のセトリ</h3>
      <span class="setlist-total"></span>
      <details class="setlist-menu">
        <summary aria-label="コピー・共有など" title="コピー・共有など">⋯</summary>
        <div class="setlist-menu-body">
          <select id="setlist-copy-format" class="select-input" aria-label="コピーの形">
            <option value="simple"${format === 'simple' ? ' selected' : ''}>曲名 / アーティスト</option>
            <option value="timestamp"${format === 'timestamp' ? ' selected' : ''}>タイムスタンプ入力用</option>
          </select>
          <button type="button" data-setlist-action="copy">${icon('copy')} セトリをコピー</button>
          <button type="button" data-setlist-action="share">${icon('link')} 共有URLをコピー</button>
          <button type="button" data-setlist-action="random">${icon('dice')} ランダムに1曲入れる</button>
          <input id="setlist-theme" class="text-input" type="text" placeholder="歌枠のテーマ（メモ）" aria-label="歌枠のテーマ（メモ）" value="${escapeHtml(state.setlist.theme)}">
          <p class="setlist-balance"></p>
          <button class="is-danger" type="button" data-setlist-action="clear">${icon('close')} セトリを空にする</button>
        </div>
      </details>
    </div>
    <div id="obs-bar" class="obs-bar"></div>
    <p id="setlist-message" class="setlist-message" role="status"></p>
    <div class="setlist-items"></div>`;
}

/** 「⋯」は、外を押すか Esc で閉じる */
export function initSetlistMenu(wrap) {
  const menu = wrap.querySelector('.setlist-menu');
  const close = (e) => {
    if (!menu.isConnected) { document.removeEventListener('pointerdown', close); document.removeEventListener('keydown', close); return; }
    if (e.type === 'keydown' ? e.key === 'Escape' : !menu.contains(e.target)) menu.open = false;
  };
  document.addEventListener('pointerdown', close);
  document.addEventListener('keydown', close);
}

export const setlistTotal = (items) => `${items.length}曲 / 約${items.length * 5}分`;

export const setlistItemsHtml = (items) => (items.length
  ? items.map((item, i) => setlistItemHtml(item, i)).join('')
  : '<div class="setlist-empty">曲の「＋ セトリ」を押すと、ここに入ります。まとめて追加や共有URLは「⋯」から。</div>');

/** 曲の行と曲数だけを描き直す。スクロールの位置と、つまみの選択は保つ */
export function renderSetlistItems() {
  const list = document.querySelector('#setlist-planner .setlist-items');
  const items = setlistItems();
  document.querySelectorAll('[data-setlist-count]').forEach((el) => { el.textContent = items.length || ''; });
  ctx.onItems(items);
  if (!list) return;
  const top = list.scrollTop;
  list.innerHTML = setlistItemsHtml(items);
  list.scrollTop = top;
  document.querySelector('#setlist-planner .setlist-total').textContent = setlistTotal(items);
  document.querySelector('#setlist-planner .setlist-balance').textContent = balanceText(items);
  ctx.obs?.paint();
}

export function balanceText(items) {
  if (!items.length) return '';
  const { genres, moods, keys, stale } = setlistBalance(items);
  const rows = (label, list) => (list.length ? `${label} ${list.map(([name, n]) => `${name}${n}`).join('・')}` : '');
  return [rows('ジャンル', genres), rows('雰囲気', moods), keys ? `キーあり ${keys}` : '', stale ? `久しぶり ${stale}` : ''].filter(Boolean).join(' ／ ');
}

export function setlistItemHtml(item, index) {
  const title = escapeHtml(item.title);
  const sub = [item.artist, item.displayKey && `キー ${item.displayKey}`].filter(Boolean).map(escapeHtml).join(' · ');
  return `
    <div class="setlist-item" data-index="${index}"${item.obsId ? ` data-obs="${escapeHtml(item.obsId)}"` : ''}>
      <button class="setlist-drag-handle" type="button" title="ドラッグして並べ替え" aria-label="${title}を並べ替え（上下の矢印キー）">${icon('drag')}</button>
      <span class="setlist-no">${index + 1}</span>
      <div class="setlist-info">
        <strong title="${title}">${title}</strong>
        ${sub ? `<span>${sub}</span>` : ''}
      </div>
      <button class="setlist-soon" type="button" data-setlist-action="soon" data-index="${index}" aria-label="${title}を次に歌う" title="次に歌う" hidden>次に</button>
      <button class="setlist-remove" type="button" data-setlist-action="remove" data-index="${index}" aria-label="${title}をセトリから消す">${icon('close')}</button>
    </div>`;
}
