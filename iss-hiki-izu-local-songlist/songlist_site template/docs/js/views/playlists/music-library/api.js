import { icon } from '../../../icons.js';
import { openStreamViewer } from '../../../player/stream-player.js';
import { SITE } from '../../../config.js';
import { _refreshMusicResults, _renderMusicLibrary, _renderOrRefreshMusic, _rerenderMusicBody, _updateMusicSelBar } from './render.js';
import { _fetchMusicVideos, _filterMusicVideos, _readMusicVideoCache } from './data.js';
import { ctx } from './state.js';

export function initMusicLibrary({ isActive, openAddModal }) {
  if (isActive) ctx.isActive = isActive;
  if (openAddModal) ctx.openAddModal = openAddModal;
}

/* ── 公開 API ───────────────────────────────────────────────────────────── */

/** music サブタブの初期 HTML（renderPlaylists から同期呼び出し） */
export function renderMusicSubtab() {
  if (ctx.musicVideos === null) {
    const cached = _readMusicVideoCache();
    if (cached.length) ctx.musicVideos = cached;
  }
  return _renderMusicLibrary(ctx.musicVideos || []);
}

/** music.json を取得して結果を反映する。
 *  検索欄が既に DOM にある場合は結果リストだけ差し替え、
 *  入力中のフォーカス・IME 変換を絶対に壊さない。 */
export async function loadAndRenderMusic() {
  if (ctx.musicVideos !== null) {
    _renderOrRefreshMusic();
    return;
  }
  ctx.musicVideos = _readMusicVideoCache(); // キャッシュなしなら []
  ctx.musicLoading = true;
  _renderOrRefreshMusic();
  const fetched = await _fetchMusicVideos();
  ctx.musicLoading = false;
  ctx.musicVideos = Array.isArray(fetched) ? fetched : [];
  _renderOrRefreshMusic();
}

/** マイリスト表示などが mv: 項目解決に必要とする動画データを確保する。
 *  同期解決できれば true。未取得なら fetch を開始し、完了時 onLoaded を呼ぶ。 */
export function ensureMusicVideos(onLoaded) {
  if (ctx.musicVideos !== null) return true;
  const cached = _readMusicVideoCache();
  if (cached.length) { ctx.musicVideos = cached; return true; }
  _fetchMusicVideos().then(v => {
    if (ctx.musicVideos === null) ctx.musicVideos = Array.isArray(v) ? v : [];
    onLoaded?.();
  });
  return false;
}

/** 外部から music.json キャッシュにアクセス */
export function getMusicVideos() { return ctx.musicVideos || []; }

/** 全再描画前に検索欄の値を退避する（フォーカス・クエリ復元用） */
export function setMusicQuery(q) { ctx.musicQuery = q || ''; }

/** 音楽 playlist item ("mv:<id>") から動画オブジェクトを解決 */
export function resolveMusicVideoId(mvKey) {
  if (!mvKey?.startsWith('mv:')) return null;
  const id = mvKey.slice(3);
  return (ctx.musicVideos || []).find(v => v.id === id) || null;
}

/** 動画タイプ → バッジ表示情報 */
export function mvBadge(video) {
  // 分類はオリ曲 / カバー曲の2種のみ
  if (video.type === 'original') {
    return { label: 'オリ曲', cls: 'mv-badge-original', sub: SITE.creatorName };
  }
  return { label: 'カバー曲', cls: 'mv-badge-cover', sub: video.originalArtist || 'カバー曲' };
}

/** music サブタブ由来のクリックを処理する。処理したら true を返す。 */
export function handleMusicClick(e) {
  // ── 音楽ビュー切替 ──
  const viewBtn = e.target.closest('[data-music-view]:not([data-music-select-toggle])');
  if (viewBtn) {
    ctx.musicView = viewBtn.dataset.musicView;
    _refreshMusicResults();
    return true;
  }

  // ── 選択モード: ON/OFF トグル ──
  if (e.target.closest('[data-music-select-toggle]')) {
    ctx.musicSelectMode = !ctx.musicSelectMode;
    if (!ctx.musicSelectMode) ctx.musicSelection.clear();
    _rerenderMusicBody();
    return true;
  }

  // ── 選択モード: 個別トグル（全再描画せず対象カードだけ更新＝スクロール維持）──
  const selEl = e.target.closest('[data-mv-select]');
  if (selEl) {
    const id = selEl.dataset.mvSelect;
    const nowSel = !ctx.musicSelection.has(id);
    if (nowSel) ctx.musicSelection.add(id); else ctx.musicSelection.delete(id);
    const container = selEl.classList.contains('mv-list-row') ? selEl : selEl.closest('.mv-card');
    if (container) container.classList.toggle('is-selected', nowSel);
    const cb = container?.querySelector('.mv-card-checkbox, .mv-list-checkbox');
    if (cb) cb.innerHTML = nowSel ? icon('check') : '';
    selEl.setAttribute('aria-pressed', String(nowSel));
    _updateMusicSelBar();
    return true;
  }

  // ── 選択モード: 表示中をすべて選択 ──
  if (e.target.closest('[data-music-select-all]')) {
    _filterMusicVideos(ctx.musicVideos || []).forEach(({ v }) => ctx.musicSelection.add(v.id));
    _rerenderMusicBody();
    return true;
  }

  // ── 選択モード: 選択解除 ──
  if (e.target.closest('[data-music-select-clear]')) {
    ctx.musicSelection.clear();
    _rerenderMusicBody();
    return true;
  }

  // ── 選択モード: まとめて追加 ──
  if (e.target.closest('[data-music-select-add]')) {
    if (!ctx.musicSelection.size) return true;
    const keys = [...(ctx.musicVideos || [])]
      .filter(v => ctx.musicSelection.has(v.id))
      .map(v => 'mv:' + v.id);
    ctx.openAddModal(keys);
    return true;
  }

  // ── 音楽動画をプレイリストに追加 ──
  const addMvBtn = e.target.closest('[data-playlist-add-mv]');
  if (addMvBtn) {
    const mvId    = addMvBtn.dataset.playlistAddMv;
    const title   = addMvBtn.dataset.streamTitle || '';
    ctx.openAddModal('mv:' + mvId, title);
    return true;
  }

  // ── サムネクリック → 動画ビューワーで再生（左クリックのみ。Ctrl/中クリックは
  //    href の YouTube 新規タブを優先）。モバイルはビューワー側で外部遷移 ──
  const watchThumb = e.target.closest('[data-mv-watch]');
  if (watchThumb && ctx.musicVideos?.length) {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.button === 1) return true;
    e.preventDefault();
    const v = ctx.musicVideos[Number(watchThumb.dataset.mvWatch)];
    if (v?.url) openStreamViewer({ url: v.url, title: v.title, isMv: true });
    return true;
  }

  return false;
}

/** 検索欄の input / compositionend を処理する。処理したら true を返す。 */
export function handleMusicSearchInput(e, { immediate = false } = {}) {
  const input = e.target.closest('#pl-music-search');
  if (!input) return false;
  ctx.musicQuery = input.value || '';
  clearTimeout(ctx.musicSearchDebounce);
  if (immediate) {
    _refreshMusicResults();
  } else {
    ctx.musicSearchDebounce = setTimeout(_refreshMusicResults, 100);
  }
  return true;
}
