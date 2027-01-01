import { state } from '../../store.js';
import { $, escapeHtml } from '../../utils.js';
import { search } from '../../search.js';
import { icon } from '../../icons.js';
import { ctx } from './state.js';

export function genreLabel(song) {
  return String(song.genre || '未分類').trim() || '未分類';
}

export function genreCounts() {
  const counts = new Map();
  for (const song of state.data.songs || []) {
    const genre = genreLabel(song);
    counts.set(genre, (counts.get(genre) || 0) + 1);
  }
  return [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'ja'));
}

export function genreExists(genre) {
  return genre === 'all' || genreCounts().some(([name]) => name === genre);
}

export function genreOptionsHtml() {
  const options = [`<option value="all">全ジャンル</option>`];
  for (const [genre, count] of genreCounts()) {
    options.push(`<option value="${escapeHtml(genre)}">${escapeHtml(genre)} (${count})</option>`);
  }
  return options.join('');
}

export function genreChipsHtml() {
  const chips = [`<button class="genre-chip" type="button" data-genre="all">全ジャンル</button>`];
  for (const [genre, count] of genreCounts()) {
    chips.push(`
      <button class="genre-chip" type="button" data-genre="${escapeHtml(genre)}">
        <span>${escapeHtml(genre)}</span><small>${count}</small>
      </button>
    `);
  }
  return chips.join('');
}

export function refreshGenreChips() {
  for (const btn of ctx.genreChipsEl.querySelectorAll('[data-genre]')) {
    btn.classList.toggle('active', btn.dataset.genre === state.songsGenre);
  }
}

export function refreshFilterButtons() {
  for (const btn of ctx.filterButtonsEl.querySelectorAll('[data-filter]')) {
    if (btn.dataset.filter === 'favorites') {
      btn.classList.toggle('primary', state.favoritesFilter);
      btn.classList.toggle('ghost', !state.favoritesFilter);
    } else {
      btn.classList.toggle('primary', btn.dataset.filter === state.songsFilter && !state.favoritesFilter);
      btn.classList.toggle('ghost', btn.dataset.filter !== state.songsFilter || state.favoritesFilter);
    }
  }
  const favToggle = document.querySelector('.songs-fav-toggle');
  if (favToggle) {
    favToggle.classList.toggle('is-active', state.favoritesFilter);
    favToggle.setAttribute('aria-pressed', String(state.favoritesFilter));
    favToggle.innerHTML = icon('heart');
  }
}

export function refreshSuggestChips() {
  const strip = document.getElementById('search-suggest');
  if (!strip) return;
  const q = (state.songsQuery || '').trim();
  for (const chip of strip.querySelectorAll('[data-suggest]')) {
    chip.classList.toggle('is-active', chip.dataset.suggest === q);
  }
}

/** 検索欄の×を、入力があるときだけ出す */
export function syncSearchClearButton() {
  const clearButton = document.getElementById('songs-search-clear');
  if (clearButton) clearButton.hidden = !ctx.searchInputEl?.value;
}

/**
 * 固定した検索欄がトップバーの真下に来るようにする。
 * トップバーはスマホで折り返して高さが変わるので、実測して CSS 変数に渡す。
 */
export function syncSongsSearchStickyOffset(panel) {
  const topbar = document.querySelector('.topbar');
  const update = () => {
    const height = topbar?.getBoundingClientRect().height || 0;
    panel.style.setProperty('--songs-search-sticky-top', `${Math.ceil(height)}px`);
  };
  update();
  ctx.topbarResizeObserver?.disconnect();
  if (topbar && 'ResizeObserver' in window) {
    ctx.topbarResizeObserver = new ResizeObserver(update);
    ctx.topbarResizeObserver.observe(topbar);
  }
}
