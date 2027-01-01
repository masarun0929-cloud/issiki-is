import { state } from '../../store.js';
import { $, escapeHtml, fmtDate } from '../../utils.js';
import { applyGenreFilter, applyTagFilter, applySingerMode, sortSongs } from '../../domain-compat.js';
import { icon } from '../../icons.js';
import { genreLabel } from './genre.js';
import { ctx } from './state.js';

export function showTodaysSong() {
  const box = $('#todays-song-box');
  if (!box) return;
  if (!ctx.currentFiltered.length) {
    box.hidden = false;
    box.innerHTML = `<div class="empty-state">条件に合う曲がありません</div>`;
    return;
  }
  const pick = ctx.currentFiltered[Math.floor(Math.random() * ctx.currentFiltered.length)];
  box.hidden = false;
  box.innerHTML = renderTodaysSongCard(pick);
}

export function renderTodaysSongCard(song) {
  const lastHtml = song.lastSung
    ? `${fmtDate(song.lastSung)} · ${song.daysSinceLast}日前`
    : '履歴未確認';
  const keyHtml = String(song.displayKey || '').split(',').map(k => k.trim()).filter(Boolean)
    .map(k => `<span class="todays-song-key">キー ${escapeHtml(k)}</span>`).join('');
  const addButton = state.singerMode
    ? `<button class="btn primary" type="button" data-setlist-action="todays-song-add" data-songkey="${escapeHtml(song.key)}">${icon('plus')} セトリに追加</button>`
    : '';
  return `
    <div class="todays-song-card">
      <div class="todays-song-header">
        <span class="todays-song-label">${icon('dice')} 今日の一曲</span>
        <button class="todays-song-dismiss" type="button" data-todays-song-dismiss aria-label="閉じる">×</button>
      </div>
      <div class="todays-song-info">
        <div class="todays-song-title">${escapeHtml(song.title)}</div>
        <div class="todays-song-artist">${escapeHtml(song.artist)}</div>
        <div class="todays-song-meta">
          <span class="todays-song-count">${song.count}回</span>
          <span class="todays-song-last">${lastHtml}</span>
          ${keyHtml}
        </div>
      </div>
      <div class="todays-song-actions">
        ${addButton}
        <button class="btn ghost" type="button" data-todays-song-reroll>別のもう一回</button>
      </div>
    </div>
  `;
}

export function showRecommendation() {
  const box = $('#recommend-box');
  const pool = sortSongs(
    applySingerMode(applyTagFilter(applyGenreFilter(state.data.songs, 'all', genreLabel), state.songsFilter), {
      singerMode: state.singerMode,
      preset: state.singerPreset,
      keyPublished: state.data?.stats?.keyPublished,
    })
      .filter(song => song.lastSung && (song.displayKey || !state.data.stats.keyPublished)),
    'oldest',
    false
  );
  if (!pool.length) {
    box.hidden = false;
    box.innerHTML = `<div class="empty-state">条件に合うおすすめ候補がありません</div>`;
    return;
  }
  const candidates = pool.slice(0, Math.min(80, pool.length));
  const pick = candidates[Math.floor(Math.random() * candidates.length)];
  box.hidden = false;
  box.innerHTML = `
    <div class="recommend-card" data-songkey="${escapeHtml(pick.key)}" data-songtitle="${escapeHtml(pick.title)}" data-songartist="${escapeHtml(pick.artist)}">
      <div>
        <div class="recommend-label">今日の候補</div>
        <strong>${escapeHtml(pick.title)}</strong>
        <span>/ ${escapeHtml(pick.artist)}</span>
      </div>
      <div class="recommend-meta">
        <span>${pick.count}回</span>
        <span>${pick.daysSinceLast ?? '—'}日前</span>
        ${String(pick.displayKey || '').split(',').map(k => k.trim()).filter(Boolean).map(k => `<span>キー ${escapeHtml(k)}</span>`).join('')}
      </div>
      <button class="recommend-dismiss" type="button" data-recommend-dismiss aria-label="おすすめ選曲を閉じる">×</button>
    </div>
  `;
}
