import { state } from '../../store.js';
import { $, escapeHtml } from '../../utils.js';
import { search, getSearchHistory } from '../../search.js';
import { applyGenreFilter, applyTagFilter, applySingerMode, sortSongs } from '../../domain-compat.js';
import { renderSetlistPlanner } from './setlist-planner.js';
import { renderNewSong } from './board.js';
import { genreLabel, syncSearchClearButton } from './genre.js';
import { rowHtml } from './row.js';
import { ctx } from './state.js';

// ── 無限スクロール（IntersectionObserver） ────────────────────────────────
// 固定した検索欄の位置をトップバーの高さに追従させるための監視

export function _disconnectInfinite() {
  if (ctx.infiniteObserver) {
    ctx.infiniteObserver.disconnect();
    ctx.infiniteObserver = null;
  }
}

export function _setupInfinite(total) {
  _disconnectInfinite();
  if (state.songsLimit >= total) return; // 全件表示済み

  // センチネル要素を ctx.moreBtnWrap の中に埋め込む
  const sentinel = document.getElementById('songs-infinite-sentinel');
  if (!sentinel) return;

  ctx.infiniteObserver = new IntersectionObserver((entries) => {
    if (!entries[0].isIntersecting) return;
    state.songsLimit += 100;
    refresh();
  }, { rootMargin: '200px' });

  ctx.infiniteObserver.observe(sentinel);
}

export function showSearchHistory() {
  const history = getSearchHistory();
  const dropdown = $('#search-history-dropdown');
  if (!dropdown) return;
  ctx.searchHistoryDropdown = dropdown;
  if (!history.length) {
    dropdown.innerHTML = '<div class="search-history-empty">検索履歴がありません</div>';
  } else {
    dropdown.innerHTML = `
      <div class="search-history-header">
        <span>検索履歴</span>
        <button class="search-history-clear-btn" type="button" id="search-history-clear">すべて削除</button>
      </div>
      ${history.map(q => `
        <div class="search-history-item" data-query="${escapeHtml(q)}">
          <span class="search-history-query">${escapeHtml(q)}</span>
          <button class="search-history-remove" type="button" data-remove="${escapeHtml(q)}" aria-label="削除">×</button>
        </div>
      `).join('')}
    `;
  }
  dropdown.hidden = false;
}

export function hideSearchHistory() {
  const dropdown = $('#search-history-dropdown');
  if (dropdown) dropdown.hidden = true;
}


export function refresh() {
  syncSearchClearButton();
  const { songs } = state.data;
  const genreFiltered = applyGenreFilter(songs, state.songsGenre, genreLabel);
  const preset = state.singerPreset;
  // 配信者モードでも、曲名を探した時と「最近」「未確認」などを選んだ時は、全部の曲から出す
  const all = state.singerMode && preset === 'all' && (state.songsQuery.trim() || state.songsFilter !== 'all');
  const modeFiltered = all ? genreFiltered : applySingerMode(genreFiltered, {
    singerMode: state.singerMode,
    preset,
    keyPublished: state.data?.stats?.keyPublished,
  });
  const tagFiltered = applyTagFilter(modeFiltered, state.songsFilter);
  const { results, tokens } = search(state.songsQuery, tagFiltered);
  let filtered = state.songsQuery.trim()
    ? results.filter(s => tagFiltered.includes(s))
    : tagFiltered;

  if (state.favoritesFilter) {
    filtered = filtered.filter(s => state.favorites.has(s.key));
  }

  filtered = sortSongs(filtered, state.songsSort, !!state.songsQuery.trim());
  ctx.currentFiltered = filtered;

  ctx.countEl.textContent = `${filtered.length} / ${songs.length}曲`;
  if (state.singerMode) refreshBoard();

  if (!filtered.length) {
    ctx.listEl.innerHTML = `<div class="empty-state">該当する曲がありません 🐠</div>`;
    ctx.moreBtnWrap.innerHTML = '';
    renderSetlistPlanner();
    return;
  }

  const limited = filtered.slice(0, state.songsLimit);
  ctx.listEl.classList.toggle('compact', state.songsView === 'compact');
  ctx.listEl.innerHTML = limited.map(s => rowHtml(s, tokens)).join('');
  renderSetlistPlanner();

  if (state.songsLimit < filtered.length) {
    ctx.moreBtnWrap.innerHTML = `
      <div id="songs-infinite-sentinel" style="height:1px;width:100%;"></div>
      <button class="load-more-btn" id="songs-more">▼ もっと表示 (残り${filtered.length - state.songsLimit}曲)</button>
    `;
    $('#songs-more').addEventListener('click', () => {
      state.songsLimit += 200;
      refresh();
    });
    // センチネルが DOM に挿入された後に observer を設定
    _setupInfinite(filtered.length);
  } else {
    _disconnectInfinite();
    ctx.moreBtnWrap.innerHTML = '';
  }
}

/** 曲が1つも出ない時も、ボタンの色とセトリの欄は合わせておく */
export function refreshBoard() {
  for (const btn of document.querySelectorAll('[data-singer-preset]')) {
    const active = state.singerPreset === btn.dataset.singerPreset;
    btn.classList.toggle('primary', active);
    btn.classList.toggle('ghost', !active);
    btn.setAttribute('aria-pressed', String(active));
  }
  $('#compact-btn').textContent = `表示: ${state.songsView === 'compact' ? 'コンパクト' : '詳細'}`;
  renderNewSong();
}
