import { state, toggleFavorite, isFavorite } from '../../store.js';
import { ensureSongsTags } from '../../tagging.js';
import { $, debounce } from '../../utils.js';
import { search, addSearchHistory, removeSearchHistory, clearSearchHistory } from '../../search.js';
import { writeUrlState } from '../../url-state.js';
import { icon } from '../../icons.js';
import { initSetlistPlanner, loadSetlist, restoreSetlistFromUrl, saveSetlist, handleSetlistAction } from './setlist-planner.js';
import { boardHtml, filterPanelHtml, initBoard, searchShellHtml } from './panel.js';
import { addNewSong, markSetlistSongs, openNewSong } from './board.js';
import { genreExists, refreshFilterButtons, refreshGenreChips, refreshSuggestChips, syncSearchClearButton, syncSongsSearchStickyOffset } from './genre.js';
import { showRecommendation, showTodaysSong } from './today.js';
import { copySongLine } from './row.js';
import { _disconnectInfinite, hideSearchHistory, refresh, showSearchHistory } from './list.js';
import { ctx } from './state.js';

export function renderSongs() {
  _disconnectInfinite(); // タブ再描画時にリーク防止
  initSetlistPlanner({
    getCandidatePool: () => (ctx.currentFiltered.length ? ctx.currentFiltered : (state.data?.songs || [])),
    onItems: markSetlistSongs,
  });
  loadSetlist();
  restoreSetlistFromUrl();
  ensureSongsTags(state.data?.songs || []);
  const panel = $('#panel-songs');
  panel.innerHTML = state.singerMode ? boardHtml() : `
    <div class="section-header">
      <h2>${icon('music')} 全曲リスト</h2>
      <span class="count-pill" id="songs-count">—</span>
      <button class="btn primary" type="button" data-audience-toggle data-tooltip="キー確認・セトリ作成向けの表示に切り替える" data-tooltip-pos="top">${icon('mic')} 配信者モードで選曲</button>
    </div>
    <!-- 検索欄は絞り込みパネルの外に置く。
         中に入れると、モバイルでパネルを閉じたときに検索欄まで消えてしまうため。 -->
    ${searchShellHtml()}
    ${filterPanelHtml()}
    <div id="recommend-box" class="recommend-box" hidden></div>
    <div id="todays-song-box" class="todays-song-box" hidden></div>
    <div id="songs-list" class="song-list"></div>
    <div class="timeline-controls" id="songs-more-wrap"></div>
  `;

  ctx.searchInputEl = $('#songs-search');
  const searchClearEl = $('#songs-search-clear');
  ctx.sortSelectEl = $('#songs-sort');
  ctx.genreSelectEl = $('#songs-genre');
  ctx.filterButtonsEl = $('#songs-filters');
  ctx.genreChipsEl = $('#songs-genre-chips');
  ctx.listEl = $('#songs-list');
  ctx.countEl = $('#songs-count');
  ctx.moreBtnWrap = $('#songs-more-wrap');

  ctx.sortSelectEl.value = state.songsSort;
  ctx.genreSelectEl.value = genreExists(state.songsGenre) ? state.songsGenre : 'all';
  state.songsGenre = ctx.genreSelectEl.value;
  refreshFilterButtons();
  refreshSuggestChips();
  refreshGenreChips();
  syncSongsSearchStickyOffset(panel);

  const suggestEl = document.getElementById('search-suggest');

  const debounced = debounce(() => {
    if (isSearchComposing) return;
    state.songsQuery = ctx.searchInputEl.value;
    state.songsLimit = 100;
    addSearchHistory(state.songsQuery);
    hideSearchHistory();
    writeUrlState({
      tab: 'songs',
      q: state.songsQuery,
    }, { replace: true });
    refreshSuggestChips();
    refresh();
  }, 120);
  let isSearchComposing = false;
  ctx.searchInputEl.addEventListener('compositionstart', () => {
    isSearchComposing = true;
  });
  ctx.searchInputEl.addEventListener('input', (event) => {
    syncSearchClearButton();
    // 入力途中で再描画が走っても文字を失わないよう、値だけは先に持っておく
    state.songsQuery = ctx.searchInputEl.value;
    // IMEの変換中は検索結果もURLも更新しない。確定してから一度だけ反映する
    if (isSearchComposing || event.isComposing) return;
    debounced();
  });
  ctx.searchInputEl.addEventListener('compositionend', () => {
    isSearchComposing = false;
    state.songsQuery = ctx.searchInputEl.value;
    debounced();
  });
  searchClearEl?.addEventListener('click', (event) => {
    event.preventDefault();
    event.stopPropagation();
    ctx.searchInputEl.value = '';
    state.songsQuery = '';
    state.songsLimit = 100;
    hideSearchHistory();
    writeUrlState({ tab: 'songs', q: '' }, { replace: true });
    refreshSuggestChips();
    refresh();
    ctx.searchInputEl.focus();
  });
  ctx.searchInputEl.addEventListener('focus', () => {
    showSearchHistory();
  });
  ctx.searchInputEl.addEventListener('blur', () => {
    setTimeout(() => {
      hideSearchHistory();
    }, 200);
  });

  // サジェストチップ（横スクロール常時表示）のクリック — トグル動作
  if (suggestEl) {
    suggestEl.addEventListener('click', (e) => {
      const chip = e.target.closest('[data-suggest]');
      if (!chip) return;
      const q = chip.dataset.suggest;
      if (ctx.searchInputEl.value === q) {
        // 同じチップを押したらクリア
        ctx.searchInputEl.value = '';
        state.songsQuery = '';
      } else {
        ctx.searchInputEl.value = q;
        state.songsQuery = q;
      }
      state.songsLimit = 100;
      addSearchHistory(state.songsQuery || q);
      writeUrlState({ tab: 'songs', q: state.songsQuery }, { replace: true });
      refreshSuggestChips();
      refresh();
    });
  }
  ctx.sortSelectEl.addEventListener('change', () => { state.songsSort = ctx.sortSelectEl.value; refresh(); });
  ctx.genreSelectEl.addEventListener('change', () => {
    state.songsGenre = ctx.genreSelectEl.value;
    state.songsLimit = 100;
    refreshGenreChips();
    refresh();
  });
  ctx.filterButtonsEl.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-filter]');
    if (!btn) return;
    if (btn.dataset.filter === 'favorites') {
      state.favoritesFilter = !state.favoritesFilter;
    } else {
      state.songsFilter = btn.dataset.filter;
      state.favoritesFilter = false;
    }
    state.songsLimit = 100;
    refreshFilterButtons();
    refresh();
  });
  panel.querySelector('.songs-fav-toggle')?.addEventListener('click', () => {
    state.favoritesFilter = !state.favoritesFilter;
    if (state.favoritesFilter) state.songsFilter = 'all';
    state.songsLimit = 100;
    refreshFilterButtons();
    refresh();
  });
  ctx.genreChipsEl.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-genre]');
    if (!btn) return;
    state.songsGenre = btn.dataset.genre;
    ctx.genreSelectEl.value = state.songsGenre;
    state.songsLimit = 100;
    refreshGenreChips();
    refresh();
  });
  for (const btn of panel.querySelectorAll('[data-singer-preset]')) {
    btn.addEventListener('click', () => {
      // 裏道でも3箇所(audience・singerMode・body属性)を必ず同期する
      state.audience = 'singer';
      state.singerMode = true;
      document.body.dataset.audience = 'singer';
      state.singerPreset = state.singerPreset === btn.dataset.singerPreset ? 'all' : btn.dataset.singerPreset;
      state.songsLimit = 100;
      refresh();
    });
  }
  if (state.singerMode) initBoard(panel);
  $('#compact-btn')?.addEventListener('click', () => {
    state.songsView = state.songsView === 'compact' ? 'comfortable' : 'compact';
    refresh();
  });
  $('#recommend-btn')?.addEventListener('click', () => showRecommendation());
  $('#todays-song-btn')?.addEventListener('click', () => showTodaysSong());
  panel.onclick = (e) => {
    const clearBtn = e.target.closest('#search-history-clear');
    if (clearBtn) {
      e.preventDefault();
      e.stopPropagation();
      clearSearchHistory();
      hideSearchHistory();
      return;
    }
    const removeBtn = e.target.closest('.search-history-remove');
    if (removeBtn) {
      e.preventDefault();
      e.stopPropagation();
      removeSearchHistory(removeBtn.dataset.remove);
      showSearchHistory();
      return;
    }
    const historyItem = e.target.closest('.search-history-item');
    if (historyItem) {
      e.preventDefault();
      e.stopPropagation();
      const query = historyItem.dataset.query;
      state.songsQuery = query;
      ctx.searchInputEl.value = query;
      state.songsLimit = 100;
      hideSearchHistory();
      writeUrlState({ tab: 'songs', q: query });
      refresh();
      return;
    }
    const recommendDismiss = e.target.closest('[data-recommend-dismiss]');
    if (recommendDismiss) {
      e.preventDefault();
      e.stopPropagation();
      const box = $('#recommend-box');
      if (box) {
        box.hidden = true;
        box.innerHTML = '';
      }
      return;
    }
    const todaysSongDismiss = e.target.closest('[data-todays-song-dismiss]');
    if (todaysSongDismiss) {
      e.preventDefault();
      e.stopPropagation();
      const box = $('#todays-song-box');
      if (box) {
        box.hidden = true;
        box.innerHTML = '';
      }
      return;
    }
    const todaysSongReroll = e.target.closest('[data-todays-song-reroll]');
    if (todaysSongReroll) {
      e.preventDefault();
      e.stopPropagation();
      showTodaysSong();
      return;
    }
    const action = e.target.closest('[data-setlist-action]');
    if (action) {
      e.stopPropagation();
      handleSetlistAction(action);
      return;
    }
    const copySongBtn = e.target.closest('[data-song-copy]');
    if (copySongBtn) {
      e.preventDefault();
      e.stopPropagation();
      copySongLine(copySongBtn);
      return;
    }
    if (e.target.closest('[data-new-song]')) { openNewSong(); return; }
    if (e.target.closest('[data-new-song-add]')) { addNewSong(); return; }
    const artist = e.target.closest('[data-artist-search]');
    if (artist) {
      e.stopPropagation();
      const name = String(artist.dataset.artistSearch || '').replace(/"/g, '');
      state.songsQuery = `artist:"${name}"`;
      ctx.searchInputEl.value = state.songsQuery;
      state.songsLimit = 100;
      writeUrlState({ tab: 'songs', q: state.songsQuery });
      refresh();
      return;
    }
    const favBtn = e.target.closest('[data-fav-toggle]');
    if (favBtn) {
      e.preventDefault();
      e.stopPropagation();
      const key = favBtn.dataset.favToggle;
      toggleFavorite(key);
      const isActive = isFavorite(key);
      favBtn.classList.toggle('is-active', isActive);
      favBtn.setAttribute('aria-pressed', String(isActive));
      favBtn.innerHTML = icon('heart');
      return;
    }
    const tag = e.target.closest('[data-tag-search]');
    if (!tag) return;
    e.stopPropagation();
    const type = tag.dataset.tagType || 'tag';
    state.songsQuery = `${type}:${tag.dataset.tagSearch}`;
    ctx.searchInputEl.value = state.songsQuery;
    state.songsLimit = 100;
    writeUrlState({ tab: 'songs', q: state.songsQuery });
    refresh();
  };
  panel.oninput = (e) => {
    if (e.target.id === 'setlist-theme') {
      state.setlist.theme = e.target.value;
      saveSetlist();
    }
  };
  panel.onchange = (e) => {
    if (e.target.id !== 'setlist-copy-format') return;
    state.setlist.copyFormat = e.target.value;
    saveSetlist();
  };
  panel.onkeydown = (e) => {
    if (e.key !== 'Enter') return;
    if (!e.target.closest('.setlist-custom-add')) return;
    if (e.target.tagName === 'BUTTON' || e.isComposing) return; // ボタンは通常動作。変換の確定では入れない
    e.preventDefault();
    addNewSong();
  };

  refresh();
}
