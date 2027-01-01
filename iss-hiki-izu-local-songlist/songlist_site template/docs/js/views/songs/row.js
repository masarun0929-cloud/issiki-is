import { state, isFavorite } from '../../store.js';
import { $, escapeHtml, fmtDate, daysClass, highlightText } from '../../utils.js';
import { search, matchReasons } from '../../search.js';
import { icon } from '../../icons.js';
import { genreLabel } from './genre.js';
import { ctx } from './state.js';

export function rowHtml(song, tokens) {
  const rankClass = song.rank === 1 ? 'r1' : song.rank === 2 ? 'r2' : song.rank === 3 ? 'r3' : '';
  const lastHtml = song.lastSung
    ? `<span class="last-date">${fmtDate(song.lastSung)}</span><span class="badge ${daysClass(song.daysSinceLast)}">${song.daysSinceLast}日前</span>`
    : `<span class="last-date">履歴未確認</span><span class="badge never">要確認</span>`;
  const titleHtml = highlightText(song.title, tokens);
  const artistHtml = highlightText(song.artist, tokens);
  const reasons = matchReasons(song, state.songsQuery);
  const favActive = isFavorite(song.key);
  return `
    <div class="song-row" data-songkey="${escapeHtml(song.key)}" data-songtitle="${escapeHtml(song.title)}" data-songartist="${escapeHtml(song.artist)}" title="クリックで曲詳細を表示">
      <div class="rank ${rankClass}">${song.rank}</div>
      <div class="info">
        <div class="title song-title-line"><span class="song-title-text">${titleHtml}</span>${state.singerMode ? `<span class="board-in" data-in-setlist="${escapeHtml(song.key)}"></span>` : ''}<button class="fav-btn ${favActive ? 'is-active' : ''}" type="button" data-fav-toggle="${escapeHtml(song.key)}" aria-label="お気に入り" aria-pressed="${favActive ? 'true' : 'false'}" data-tooltip="お気に入り">${icon('heart')}</button></div>
        <button class="artist artist-search-btn" type="button" data-artist-search="${escapeHtml(song.artist)}">${artistHtml}</button>
        <div class="song-meta-line">
          <span class="genre-badge">${escapeHtml(genreLabel(song))}</span>
          ${tagBadges(song)}
          ${reasons.map(reason => `<span class="match-badge">${escapeHtml(reason)}一致</span>`).join('')}
        </div>
        ${state.singerMode ? songKeysHtml(song) : ''}
      </div>
      <div class="song-row-side">
        <div class="count">${song.count}<small>回</small></div>
        <div class="last">${lastHtml}</div>
        ${state.singerMode ? songActionsHtml(song) : ''}
      </div>
    </div>
  `;
}

export function tagBadges(song) {
  const tags = [
    ...(song.seasonTags || []).map(tag => ({ tag, type: 'season' })),
    ...(song.moodTags || []).map(tag => ({ tag, type: 'mood' })),
    ...(state.singerMode ? (song.singerTags || []).map(tag => ({ tag, type: 'tag' })) : []),
  ].slice(0, state.songsView === 'compact' ? 2 : 5);
  return tags.map(({ tag, type }) => `
    <button class="tag-badge tag-click" type="button" data-tag-type="${type}" data-tag-search="${escapeHtml(tag)}">${escapeHtml(tag)}</button>
  `).join('');
}

/** 配信者モードの行だけに付く、参考キー */
export function songKeysHtml(song) {
  if (!state.data?.stats?.keyPublished) return '';
  const keys = String(song.displayKey || '').split(',').map(k => k.trim()).filter(Boolean);
  const badges = keys.map(k => `<button type="button" class="song-key-badge" data-tooltip="配信で使われた参考キー"><span>キー</span><strong>${escapeHtml(k)}</strong></button>`).join('');
  return `<div class="song-key-line song-key-actions">${badges || '<span class="song-key-empty">キー未登録</span>'}</div>`;
}

/** 配信者モードの行だけに付く「＋ セトリ」と曲名のコピー。どの行でも同じ右端に置く */
export function songActionsHtml(song) {
  const key = escapeHtml(song.key);
  return `<div class="song-acts"><button class="song-copy-btn" type="button" data-song-copy data-songkey="${key}" aria-label="${escapeHtml(song.title)}をコピー" data-tooltip="曲名 / アーティストをコピー">${icon('copy')}</button><button class="setlist-add-btn" type="button" data-setlist-action="add" data-songkey="${key}" aria-label="${escapeHtml(song.title)}をセトリに入れる">${icon('plus')} セトリ</button></div>`;
}

export function songCopyText(song) {
  const title = String(song?.title || '').trim();
  const artist = String(song?.artist || '').trim();
  if (!title && !artist) return '';
  const body = artist ? `${title} / ${artist}` : title;
  // セトリのコピー形式と合わせる（タイムスタンプ入力用選択時はそのまま貼れる形に）
  return state.setlist?.copyFormat === 'timestamp' ? `00:00　${body}　00:00` : body;
}

export async function writeClipboardText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch (_) {
    // 非セキュアコンテキスト等のフォールバック
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand('copy');
      ta.remove();
      return ok;
    } catch (_) {
      return false;
    }
  }
}

export function restoreCopiedSongButton(button) {
  if (!button) return;
  button.classList.remove('is-copied');
  if (button.dataset.copyRestore) {
    button.innerHTML = button.dataset.copyRestore;
    delete button.dataset.copyRestore;
  }
  if (button.dataset.copyLabelRestore != null) {
    button.setAttribute('aria-label', button.dataset.copyLabelRestore);
    delete button.dataset.copyLabelRestore;
  }
}

export async function copySongLine(button) {
  const song = (state.data?.songs || []).find(item => item.key === button.dataset.songkey);
  const text = songCopyText(song);
  if (!text) return;
  // 別ボタンを連続コピーした際に前のボタンが緑のまま残らないように戻す
  if (ctx.lastCopiedSongButton && ctx.lastCopiedSongButton !== button) {
    window.clearTimeout(ctx.copiedSongButtonTimer);
    restoreCopiedSongButton(ctx.lastCopiedSongButton);
  }
  const ok = await writeClipboardText(text);
  if (!ok) {
    button.classList.add('is-error');
    window.setTimeout(() => button.classList.remove('is-error'), 1200);
    return;
  }
  window.clearTimeout(ctx.copiedSongButtonTimer);
  if (!button.dataset.copyRestore) {
    button.dataset.copyRestore = button.innerHTML;
    button.dataset.copyLabelRestore = button.getAttribute('aria-label') || '';
  }
  button.classList.add('is-copied');
  button.innerHTML = icon('check');
  button.setAttribute('aria-label', 'コピーしました');
  ctx.lastCopiedSongButton = button;
  ctx.copiedSongButtonTimer = window.setTimeout(() => {
    restoreCopiedSongButton(button);
    if (ctx.lastCopiedSongButton === button) ctx.lastCopiedSongButton = null;
  }, 1200);
}
