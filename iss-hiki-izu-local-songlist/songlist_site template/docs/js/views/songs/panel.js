import { state } from '../../store.js';
import { $, escapeHtml } from '../../utils.js';
import { search } from '../../search.js';
import { icon } from '../../icons.js';
import { showCurrentSong } from './setlist-planner.js';
import { genreChipsHtml, genreOptionsHtml } from './genre.js';
import { ctx } from './state.js';

export function searchShellHtml() {
  return `<div class="songs-search-shell">
      <div class="search-input-wrap">
        <span class="songs-search-icon" aria-hidden="true">${icon('search')}</span>
        <input id="songs-search" class="text-input songs-search-input" type="search" placeholder="曲名・アーティスト・雰囲気で検索" value="${escapeHtml(state.songsQuery)}">
        <button id="songs-search-clear" class="songs-search-clear" type="button" aria-label="検索をクリア" title="検索をクリア（Ctrl / ⌘ + Backspace）"${state.songsQuery ? '' : ' hidden'}>${icon('close')}</button>
        <div id="search-history-dropdown" class="search-history-dropdown" hidden></div>
      </div>
      <button class="songs-fav-toggle ${state.favoritesFilter ? 'is-active' : ''}" type="button" data-filter="favorites" aria-pressed="${state.favoritesFilter ? 'true' : 'false'}" aria-label="お気に入りだけ表示" data-tooltip="お気に入りだけ表示">${icon('heart')}</button>
    </div>`;
}

/** 雰囲気のボタンと、折りたたみの絞り込み。リスナー用と配信者用で同じものを使う */
export function filterPanelHtml() {
  return `
    <div id="songs-filter-panel" class="mobile-panel mobile-panel-filters is-open">
      <!-- 雰囲気サジェストチップ（常時表示・8種のみ） -->
      <div id="search-suggest" class="suggest-strip songs-suggest-strip" role="group" aria-label="雰囲気で素早く検索">
        ${[
          ['chill', 'チルな曲'],
          ['あつい', 'あつい曲'],
          ['しっとり', 'しっとり'],
          ['エモい', 'エモい'],
          ['かわいい', 'かわいい'],
        ].map(([label, q]) => `<button type="button" class="suggest-chip" data-suggest="${escapeHtml(q)}">${label}</button>`).join('')}
      </div>
      <details class="songs-advanced">
        <summary>
          <span>絞り込み</span>
          <small>並び順・ジャンル・状態</small>
          <span class="songs-advanced-chevron" aria-hidden="true">${icon('chevronDown')}</span>
        </summary>
        <div class="songs-advanced-body">
          <div class="controls songs-control-grid">
        <select id="songs-sort" class="select-input">
          <option value="count-desc">回数（多）</option>
          <option value="count-asc">回数（少）</option>
          <option value="recent">最終披露（新）</option>
          <option value="oldest">最終披露（古）</option>
          <option value="title">曲名（あ→ん）</option>
          <option value="artist">アーティスト</option>
        </select>
        <select id="songs-genre" class="select-input genre-select" title="ジャンルで絞り込み">
          ${genreOptionsHtml()}
        </select>
          </div>
      <!-- 絞り込みボタン行 -->
      <div class="controls songs-filter-row" id="songs-filters">
        <button class="btn ghost" data-filter="all">すべて</button>
        <button class="btn ghost" data-filter="fresh">🟢 最近</button>
        <button class="btn ghost" data-filter="stale">🟠 久しぶり</button>
        <button class="btn ghost" data-filter="never">⚪ 未確認</button>
        ${state.singerMode ? '' : `<button class="btn ghost" id="recommend-btn" type="button">${icon('lightbulb')} おすすめ</button><button class="btn ghost" id="todays-song-btn" type="button">${icon('dice')} 今日の一曲</button>`}
      </div>
      ${state.singerMode ? singerToolsHtml() : ''}
          <div class="genre-strip" id="songs-genre-chips">${genreChipsHtml()}</div>
        </div>
      </details>
    </div>`;
}

/** 配信者モードだけの絞り込み */
export function singerToolsHtml() {
  const presets = [
    ...(state.data?.stats?.keyPublished ? [['keyed', 'キー確認済み']] : []),
    ['classic', '定番'], ['stale', '久しぶり'], ['rare', 'レア'],
    ['chill', 'Chill'], ['energetic', '激しい'], ['nostalgic', 'ノスタルジック'],
  ];
  return `
        <div class="songs-tools">
          ${presets.map(([id, label]) => `<button class="btn ghost" data-singer-preset="${id}" type="button">${label}</button>`).join('')}
          <button class="btn ghost" id="compact-btn" type="button">表示: 詳細</button>
          <button class="btn ghost" id="todays-song-btn" type="button">${icon('dice')} 今日の一曲</button>
        </div>`;
}

/** 配信者モードの選曲ボード。左で曲を探し、右に今日のセトリ（スマホはタブで切り替え） */
export function boardHtml() {
  return `
    <div class="board" id="board" data-pane="${ctx.boardPane}">
      <div class="board-head">
        <h2>選曲ボード</h2>
        <span class="board-total" id="songs-count">—</span>
        <button class="btn ghost" type="button" data-audience-toggle>リスナー表示に戻す</button>
      </div>
      <div class="board-tabs" role="group" aria-label="表示の切り替え">
        <button type="button" data-board-pane="songs">曲をさがす</button>
        <button type="button" data-board-pane="setlist">今日のセトリ <span data-setlist-count></span></button>
      </div>
      <div class="board-songs">
        ${searchShellHtml()}
        ${filterPanelHtml()}
        <div id="board-new" class="board-new" hidden></div>
        <div id="todays-song-box" class="todays-song-box" hidden></div>
        <div id="songs-list" class="song-list"></div>
        <div class="timeline-controls" id="songs-more-wrap"></div>
      </div>
      <aside id="setlist-planner" class="setlist-planner" aria-label="今日のセトリ"></aside>
    </div>`;
}


export function showBoardPane(pane) {
  ctx.boardPane = pane;
  const board = $('#board');
  if (!board) return;
  const changed = board.dataset.pane !== pane;
  board.dataset.pane = pane;
  for (const tab of board.querySelectorAll('[data-board-pane]')) tab.setAttribute('aria-pressed', String(tab.dataset.boardPane === pane));
  if (!changed) return;
  board.scrollIntoView({ block: 'start', behavior: 'instant' });
  if (pane === 'setlist') showCurrentSong(true);
}

export function initBoard(panel) {
  showBoardPane(ctx.boardPane);
  for (const tab of panel.querySelectorAll('[data-board-pane]')) tab.onclick = () => showBoardPane(tab.dataset.boardPane);
}

/** 探した言葉を、曲リストにない曲としてそのまま入れる欄 */
