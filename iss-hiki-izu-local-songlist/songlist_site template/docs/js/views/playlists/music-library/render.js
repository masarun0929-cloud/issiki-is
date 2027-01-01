import { $, escapeHtml, youtubeThumb, youtubeThumbHq } from '../../../utils.js';
import { icon } from '../../../icons.js';
import { isStreamInAnyPlaylist } from '../../../player/playlists-store.js';
import { mvBadge } from './api.js';
import { _filterMusicVideos, _musicDateText } from './data.js';
import { ctx, PL_BOOKMARK_SVG } from './state.js';

/* ── 描画 ──────────────────────────────────────────────────────────────── */

export function _renderOrRefreshMusic() {
  if (!ctx.isActive()) return;
  const body = $('#pl-subtab-body');
  if (!body) return;
  if ($('#pl-music-search')) {
    _refreshMusicResults(); // 入力欄を温存して結果・件数のみ更新
  } else {
    body.innerHTML = _renderMusicLibrary(ctx.musicVideos || []);
  }
}

export function _renderMusicLibrary(videos) {
  return _renderMusicViewBar(videos) + `<div id="pl-music-results">${_renderMusicResults(videos)}</div>`;
}

export function _renderMusicViewBar(videos) {
  const query = _currentMusicQuery();
  const items = _filterMusicVideos(videos);
  const shown = items.length;
  return `
    <div class="pl-music-viewbar">
      <label class="pl-music-search-wrap">
        <span class="pl-music-search-icon" aria-hidden="true">${icon('search')}</span>
        <input id="pl-music-search" class="pl-music-search" type="search"
          value="${escapeHtml(query)}"
          placeholder="曲名 / アーティストで検索"
          aria-label="歌みた・オリ曲を検索">
      </label>
      <span class="pl-music-count">${shown}${shown === videos.length ? '' : ` / ${videos.length}`}件</span>
      <div class="pl-music-views">
        <button class="pl-music-view-btn${ctx.musicView === 'grid'     ? ' active' : ''}" data-music-view="grid"     type="button">グリッド</button>
        <button class="pl-music-view-btn${ctx.musicView === 'list'     ? ' active' : ''}" data-music-view="list"     type="button">リスト</button>
        <button class="pl-music-view-btn${ctx.musicView === 'category' ? ' active' : ''}" data-music-view="category" type="button">カテゴリ</button>
        <button class="pl-music-view-btn pl-music-select-toggle${ctx.musicSelectMode ? ' active' : ''}" data-music-select-toggle="1" type="button" ${shown ? '' : 'disabled'} data-tooltip="複数選択してまとめて追加">${icon('checkbox')} 選択</button>
      </div>
    </div>
    ${ctx.musicSelectMode ? _renderMusicSelectBar() : ''}`;
}

/** 選択モードのアクションバー */
export function _renderMusicSelectBar() {
  const n = ctx.musicSelection.size;
  return `
    <div class="pl-music-selbar">
      <span class="pl-music-selcount" id="pl-music-selcount">${n}曲を選択中</span>
      <div class="pl-music-selactions">
        <button class="pl-sel-btn" data-music-select-all="1" type="button">表示中をすべて選択</button>
        <button class="pl-sel-btn" data-music-select-clear="1" type="button" ${n ? '' : 'disabled'}>選択解除</button>
        <button class="pl-sel-btn primary" data-music-select-add="1" type="button" ${n ? '' : 'disabled'}>${icon('plus')} ${n}曲をまとめて追加</button>
        <button class="pl-sel-btn" data-music-select-toggle="1" type="button">完了</button>
      </div>
    </div>`;
}

export function _renderMusicResults(videos) {
  const items = _filterMusicVideos(videos);

  if (ctx.musicLoading && !videos.length) {
    return `<div class="pl-empty-state"><p>読み込み中…</p><p class="pl-empty-hint">検索欄はこのまま入力できます</p></div>`;
  }
  if (!videos.length) {
    return `<div class="pl-empty-state"><p>動画が登録されていません</p><p class="pl-empty-hint">管理画面から登録できます</p></div>`;
  }
  if (!items.length) {
    if (ctx.musicLoading) {
      return `<div class="pl-empty-state"><p>最新データを確認中…</p><p class="pl-empty-hint">「${escapeHtml(_currentMusicQuery())}」の候補を読み込んでいます</p></div>`;
    }
    return `<div class="pl-empty-state"><p>一致する動画がありません</p><p class="pl-empty-hint">「曲名 / アーティスト」のように区切って検索できます</p></div>`;
  }

  if (ctx.musicView === 'grid')     return _renderMusicGrid(items);
  if (ctx.musicView === 'list')     return _renderMusicList(items);
  if (ctx.musicView === 'category') return _renderMusicCategory(items);
  return _renderMusicGrid(items);
}

export function _currentMusicQuery() {
  const input = $('#pl-music-search');
  if (input) ctx.musicQuery = input.value || '';
  return ctx.musicQuery;
}

/** 音楽サブタブ本体（ビューバー + 結果）を丸ごと再描画する。
 *  選択モードのトグル/選択変化で、選択バーやチェック状態も含めて更新する。
 *  検索クエリは ctx.musicQuery から value 復元されるため保持される。 */
export function _rerenderMusicBody() {
  const body = $('#pl-subtab-body');
  if (body) body.innerHTML = _renderMusicLibrary(ctx.musicVideos || []);
}

/** 選択バーの件数・ボタン状態だけ更新（全再描画なし） */
export function _updateMusicSelBar() {
  const n = ctx.musicSelection.size;
  const c = $('#pl-music-selcount');
  if (c) c.textContent = `${n}曲を選択中`;
  const addBtn = document.querySelector('[data-music-select-add]');
  if (addBtn) { addBtn.disabled = !n; addBtn.innerHTML = `${icon('plus')} ${n}曲をまとめて追加`; }
  const clearBtn = document.querySelector('[data-music-select-clear]');
  if (clearBtn) clearBtn.disabled = !n;
}

export function _refreshMusicResults() {
  const videos = ctx.musicVideos || [];
  const count = $('.pl-music-count');
  if (count) {
    const shown = _filterMusicVideos(videos).length;
    count.textContent = `${shown}${shown === videos.length ? '' : ` / ${videos.length}`}件`;
  }
  document.querySelectorAll('[data-music-view]').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.musicView === ctx.musicView);
  });
  const results = $('#pl-music-results');
  if (results) results.innerHTML = _renderMusicResults(videos);
}

/* ── カード / リスト / カテゴリ描画 ─────────────────────────────────────── */

export function _musicCard(video, globalIdx) {
  const thumb = youtubeThumbHq(video.url);
  const thumbFb = youtubeThumb(video.url);
  const { label: badge, cls: badgeClass } = mvBadge(video);
  const saved = isStreamInAnyPlaylist('mv:' + video.id);
  // 選択モード: カードクリックで選択トグル（再生はしない）
  if (ctx.musicSelectMode) {
    const sel = ctx.musicSelection.has(video.id);
    return `
    <div class="mv-card mv-card--select${sel ? ' is-selected' : ''}">
      <button class="mv-card-thumb-btn" type="button" data-mv-select="${escapeHtml(video.id)}" aria-pressed="${sel}">
        ${thumb
          ? `<img class="mv-card-thumb" src="${escapeHtml(thumb)}" data-fallback="${escapeHtml(thumbFb)}" alt="" loading="lazy" referrerpolicy="no-referrer">`
          : '<div class="mv-card-thumb mv-card-thumb-placeholder"></div>'}
        <span class="mv-card-checkbox">${sel ? icon('check') : ''}</span>
        <span class="mv-type-badge ${badgeClass}">${badge}</span>
      </button>
      <div class="mv-card-info">
        <span class="mv-card-title">${escapeHtml(video.title || '—')}</span>
        <span class="mv-card-sub">${escapeHtml(_musicDateText(video))}</span>
      </div>
    </div>`;
  }
  return `
    <div class="mv-card">
      <a class="mv-card-thumb-btn" href="${escapeHtml(video.url || '#')}" target="_blank" rel="noopener"
        data-mv-watch="${globalIdx}" aria-label="動画ビューワーで見る">
        ${thumb
          ? `<img class="mv-card-thumb" src="${escapeHtml(thumb)}" data-fallback="${escapeHtml(thumbFb)}" alt="" loading="lazy" referrerpolicy="no-referrer">`
          : '<div class="mv-card-thumb mv-card-thumb-placeholder"></div>'}
        <span class="mv-card-play-icon">${icon('play')}</span>
        <span class="mv-type-badge ${badgeClass}">${badge}</span>
      </a>
      <button class="pl-sg-add mv-add-btn mv-add-btn--overlay${saved ? ' is-saved' : ''}" type="button"
        data-playlist-add-mv="${escapeHtml(video.id)}"
        data-stream-title="${escapeHtml(video.title || '')}"
        aria-label="${saved ? 'プレイリストに保存済み' : 'プレイリストに追加'}"
        title="${saved ? 'プレイリストに保存済み' : 'プレイリストに追加'}">${PL_BOOKMARK_SVG}</button>
      <div class="mv-card-info">
        <span class="mv-card-title">${escapeHtml(video.title || '—')}</span>
        <span class="mv-card-sub">${escapeHtml(_musicDateText(video))}</span>
      </div>
    </div>`;
}

export function _musicListRow(video, globalIdx) {
  const thumb = youtubeThumbHq(video.url);
  const thumbFb = youtubeThumb(video.url);
  const { label: badge, cls: badgeClass, sub } = mvBadge(video);
  const saved = isStreamInAnyPlaylist('mv:' + video.id);
  if (ctx.musicSelectMode) {
    const sel = ctx.musicSelection.has(video.id);
    return `
    <div class="mv-list-row mv-list-row--select${sel ? ' is-selected' : ''}" data-mv-select="${escapeHtml(video.id)}" role="button" aria-pressed="${sel}">
      <span class="mv-list-checkbox">${sel ? icon('check') : ''}</span>
      <span class="mv-list-thumb">
        ${thumb
          ? `<img src="${escapeHtml(thumb)}" data-fallback="${escapeHtml(thumbFb)}" alt="" loading="lazy" referrerpolicy="no-referrer">`
          : ''}
      </span>
      <div class="mv-list-info">
        <span class="mv-list-title">${escapeHtml(video.title || '—')}</span>
        <span class="mv-list-sub">${escapeHtml(_musicDateText(video))}</span>
      </div>
      <span class="mv-type-badge ${badgeClass}">${badge}</span>
    </div>`;
  }
  return `
    <div class="mv-list-row">
      <a class="mv-list-thumb" href="${escapeHtml(video.url || '#')}" target="_blank" rel="noopener" aria-label="YouTubeで開く">
        ${thumb
          ? `<img src="${escapeHtml(thumb)}" data-fallback="${escapeHtml(thumbFb)}" alt="" loading="lazy" referrerpolicy="no-referrer">`
          : ''}
      </a>
      <div class="mv-list-info">
        <span class="mv-list-title">${escapeHtml(video.title || '—')}</span>
        <span class="mv-list-sub">${escapeHtml(_musicDateText(video))}</span>
      </div>
      <span class="mv-type-badge ${badgeClass}">${badge}</span>
      <button class="mv-add-btn${saved ? ' is-saved' : ''}" type="button"
        data-playlist-add-mv="${escapeHtml(video.id)}"
        data-stream-title="${escapeHtml(video.title || '')}"
        title="${saved ? 'プレイリストに保存済み' : 'プレイリストに追加'}">${icon('bookmark')}</button>
    </div>`;
}

export function _renderMusicGrid(items) {
  return `<div class="mv-grid">${items.map(({ v, i }) => _musicCard(v, i)).join('')}</div>`;
}

export function _renderMusicList(items) {
  return `<div class="mv-list">${items.map(({ v, i }) => _musicListRow(v, i)).join('')}</div>`;
}

export function _renderMusicCategory(items) {
  // カテゴリビューでは全動画リストのインデックスをそのまま使う
  const sections = [
    { label: 'オリ曲',   match: (v) => v.type === 'original' },
    { label: 'カバー曲', match: (v) => v.type !== 'original' },
  ].map(({ label, match }) => ({
    label,
    items: items.filter(({ v }) => match(v)),
  })).filter(({ items }) => items.length > 0);

  return `
    <div class="mv-category">
      ${sections.map(({ label, items }) => `
      <div class="mv-cat-section">
        <h3 class="mv-cat-heading">${label} <span class="mv-cat-count">${items.length}</span></h3>
        <div class="mv-grid">${items.map(({ v, i }) => _musicCard(v, i)).join('')}</div>
      </div>`).join('')}
    </div>`;
}
