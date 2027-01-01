import { state, initStore } from './store.js';
import { initTheme, cycleTheme } from './theme.js';
import { onRerenderNeeded, destroyAllCharts } from './charts.js';
import { $, $$, streamKey } from './utils.js';
import { icon } from './icons.js';
import { initSearchPalette, openSearchPalette, closeSearchPalette, isSearchPaletteOpen } from './views/search-palette.js';
import { initTooltip } from './tooltip.js';
import { initChannelModal, initHelpModal, initWelcomeTip } from './views/modals.js';
import { _epSetPrevTab, closeStreamViewer, getPlayerMode, handleViewerKeyboard, initPlayerShell, initStreamViewer, initYouTubePlayer, openStreamViewer } from './player/stream-player.js';
import { ensureFullData, renderTab, activateTab, syncActiveTabUi, _setSidebarHidden, initSidebarNav } from './app/tabs.js';
import { switchChannel, updateAudienceToggle, switchAudience, initMobileMenu, initMobileTabNav, initPageTopToast } from './app/channel.js';
import { searchArtistName, openSongDetail, initSongModal } from './app/detail.js';
import { init, applyUrlState } from './app/boot.js';

initTheme();
initStore();

// Tab buttons
// 埋め込みプレイヤーが開いている状態で別タブへ移動した場合、
// ミニプレイヤーへ再生を引き継ぎながらタブ遷移する
// タブ切替はイベント委譲で処理（動的に追加されたタブボタンにも確実に効く）
$('nav.tabs')?.addEventListener('click', (e) => {
  const btn = e.target.closest('.tab-btn');
  if (!btn) return;
  const tab = btn.dataset.tab;
  if (!tab) return;
  // 埋め込みモード（非全画面）でストリームが再生中 → ミニプレイヤーへ引き継ぐ
  if (getPlayerMode() === 'embedded') {
    _epSetPrevTab(tab); // closeStreamViewer 内の hidePlayerPanel がこのタブへ遷移する
    closeStreamViewer();
    return;
  }
  activateTab(tab);
});

// Channel switch
$$('.ch-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    if (!btn.dataset.channel) return;
    if (btn.disabled) return;
    switchChannel(btn.dataset.channel);
  });
});

window.addEventListener('popstate', applyUrlState);

// Audience switch（全曲リスト内の [data-audience-toggle] を委譲で受ける）
document.body.addEventListener('click', (e) => {
  const t = e.target.closest('[data-audience-toggle]');
  if (!t) return;
  switchAudience(state.audience === 'singer' ? 'listener' : 'singer');
});

// Global click → 曲名で詳細、アーティスト名で絞り込み（全ビュー共通）
document.body.addEventListener('click', (e) => {
  const artist = e.target.closest('[data-artist-search]');
  if (artist) {
    e.preventDefault();
    e.stopPropagation();
    searchArtistName(artist.dataset.artistSearch || artist.textContent || '');
    return;
  }
  // プレイリストに追加ボタン
  const plAddEl = e.target.closest('[data-playlist-add]');
  if (plAddEl) {
    e.preventDefault();
    e.stopPropagation();
    const skey = plAddEl.dataset.playlistAdd;
    const title = plAddEl.dataset.streamTitle || '';
    // 追加/削除の瞬間に呼び出し元ボタンの保存済み表示を切り替える
    const onChange = (saved) => {
      plAddEl.classList.toggle('is-saved', saved);
      if (plAddEl.classList.contains('timeline-save-btn')) plAddEl.innerHTML = icon('bookmark');
      plAddEl.setAttribute('data-tooltip', saved ? 'プレイリストに保存済み' : 'プレイリストに保存');
    };
    import('./views/playlists.js').then(m => m.showAddToPlaylistModal(skey, title, { onChange }));
    return;
  }

  const streamPlayEl = e.target.closest('[data-stream-play]');
  if (streamPlayEl) {
    e.preventDefault();
    e.stopPropagation();
    const skey = streamPlayEl.dataset.streamPlay;
    const foundStream = (state.data?.streams || []).find(s => streamKey(s) === skey);
    if (foundStream?.url) {
      openStreamViewer(foundStream);
    }
    return;
  }
  // 曲名クリック → 曲詳細。
  // data-songkey を持つ要素自身が <button> の場合(タイムライン等)も拾いつつ、
  // 行の中に入れ子になった別のリンク/ボタン(セトリ追加・YouTubeリンク等)は無視する。
  const songEl = e.target.closest('[data-songkey]');
  if (!songEl) return;
  const control = e.target.closest('a[href], button');
  if (control && control !== songEl) return;
  e.preventDefault();
  openSongDetail(songEl.dataset.songkey);
});

$('#retry-btn').addEventListener('click', init);
initPlayerShell({
  activateTab,
  setSidebarHidden: _setSidebarHidden,
  ensureFullData,
  syncTabUi: () => syncActiveTabUi(state.activeTab),
});
initHelpModal();
initTooltip();
updateAudienceToggle();
// メニュー内の stopPropagation で委譲に届かないため直接束縛する
document.querySelector('#audience-toggle')?.addEventListener('click', () => {
  switchAudience(state.audience === 'singer' ? 'listener' : 'singer');
});
initChannelModal();
initYouTubePlayer();
initStreamViewer();
initSongModal();
initSidebarNav();
initMobileMenu();
initMobileTabNav();
initPageTopToast();
initWelcomeTip();
import('./music-player.js').then(m => m.initMusicPlayer()).catch(() => {});

$('#topbar-search-btn')?.addEventListener('click', openSearchPalette);
$('#topbar-search-menu-btn')?.addEventListener('click', openSearchPalette);

// グローバル検索パレット初期化
initSearchPalette((result) => {
  if (result.type === 'song') {
    openSongDetail(result.song.key);
  } else if (result.type === 'artist') {
    searchArtistName(result.artist);
  } else if (result.type === 'stream') {
    openStreamViewer(result.stream);
  } else if (result.type === 'music-video') {
    openStreamViewer({ ...result.video, isMv: true });
  }
});

// ──────────────────────────────────────────────────────────────────────────────
// キーボードショートカット
//   /  または Ctrl+K / Cmd+K → グローバル検索を開く
//   Ctrl+Backspace / Cmd+Backspace → 全曲リスト検索をクリアしてフォーカス
//   T                         → テーマ切替
//   ?                         → ヘルプモーダルを開く
//   Esc                       → 検索パレット→曲モーダル→ヘルプ→検索クリア の順で閉じる
// ──────────────────────────────────────────────────────────────────────────────
document.addEventListener('keydown', (e) => {
  const tag = document.activeElement?.tagName;
  const inInput = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';

  // ── ビューワー再生操作: Space 再生/停止、←→ 10秒シーク ──
  if (!inInput && !e.metaKey && !e.ctrlKey && !e.altKey) {
    if ((e.key === ' ' || e.key === 'ArrowLeft' || e.key === 'ArrowRight') && handleViewerKeyboard(e.key)) {
      e.preventDefault();
      return;
    }
  }

  // グローバル検索を開く: / (非入力中) または Ctrl+K / Cmd+K
  const openSearch =
    (e.key === '/' && !inInput && !e.metaKey && !e.ctrlKey) ||
    (e.key === 'k' && (e.ctrlKey || e.metaKey) && !e.shiftKey);
  if (openSearch) {
    e.preventDefault();
    openSearchPalette();
    return;
  }

  // 全曲リストの検索を一括で消して、すぐ次の検索を打てるようにする。
  const clearSongsSearchShortcut = e.key === 'Backspace'
    && (e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey;
  if (clearSongsSearchShortcut && state.activeTab === 'songs') {
    const searchEl = $('#songs-search');
    const activeEl = document.activeElement;
    const isEditable = activeEl?.matches?.('input, textarea, select, [contenteditable="true"]');
    // 別の入力欄やモーダルを触っている最中に横取りしない
    const hasBlockingOverlay = isSearchPaletteOpen()
      || !$('#song-modal')?.hidden
      || !$('#help-modal')?.hidden
      || ['embedded', 'fullscreen'].includes(getPlayerMode());
    if (searchEl && (!isEditable || activeEl === searchEl) && !hasBlockingOverlay) {
      e.preventDefault();
      searchEl.value = '';
      searchEl.dispatchEvent(new Event('input', { bubbles: true }));
      // すでに入力欄にフォーカスがあると focus() は何もせず、スクロール位置だけ
      // 下に残ってしまう。リストの先頭まで戻してから入力を受け付ける。
      searchEl.closest('#panel-songs')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      searchEl.focus({ preventScroll: true });
      return;
    }
  }

  // テーマ切替: T
  if (e.key === 't' && !inInput && !e.metaKey && !e.ctrlKey) {
    e.preventDefault();
    cycleTheme();
    return;
  }

  // ヘルプ: ?
  if (e.key === '?' && !inInput && !e.metaKey && !e.ctrlKey) {
    e.preventDefault();
    const modal = $('#help-modal');
    if (modal && modal.hidden) {
      modal.hidden = false;
      $('#help-close')?.focus();
    }
    return;
  }

  // Esc: 優先度順に閉じる
  if (e.key === 'Escape' && !e.metaKey && !e.ctrlKey) {
    // 0. 配信プレイヤー（全画面 or 埋め込み表示中）
    if (['embedded', 'fullscreen'].includes(getPlayerMode())) {
      e.preventDefault();
      closeStreamViewer();
      return;
    }
    // 1. グローバル検索
    if (isSearchPaletteOpen()) {
      e.preventDefault();
      closeSearchPalette();
      return;
    }
    // 2. 曲詳細モーダル
    const songModal = $('#song-modal');
    if (songModal && !songModal.hidden) {
      // song modal の Esc は initSongModal 内で処理済み
      return;
    }
    // 3. チャンネル情報モーダル
    const chModal = $('#ch-modal');
    if (chModal && !chModal.hidden) {
      chModal.hidden = true;
      return;
    }
    // 4. ヘルプモーダル
    const helpModal = $('#help-modal');
    if (helpModal && !helpModal.hidden) {
      helpModal.hidden = true;
      $('#help-btn')?.focus();
      return;
    }
    // 4. 曲リスト検索クリア
    const searchEl = $('#songs-search');
    if (searchEl && document.activeElement === searchEl && searchEl.value) {
      e.preventDefault();
      searchEl.value = '';
      searchEl.dispatchEvent(new Event('input', { bubbles: true }));
    }
  }
});

// Re-render charts on theme change
onRerenderNeeded(() => {
  if (!state.data) return;
  destroyAllCharts();
  if (state.activeTab === 'dashboard') renderTab();
});

/**
 * トップの企画バナー。
 * 公開中の企画があればそこへ向け、無ければそのまま（いまの年末投票の結果を残す）。
 * 企画基盤を入れる前から置いてあるバナーを壊さないよう、失敗しても何もしない。
 * 年末投票の掲示を 1/8 で下ろす判定は index.html の先頭インラインスクリプト側にある。
 */
async function refreshCampaignBanner() {
  const banner = document.getElementById('vote-banner');
  if (!banner) return;
  try {
    const res = await fetch('/api/campaigns', { cache: 'no-store' });
    if (!res.ok) return;
    const data = await res.json();
    const open = (data.campaigns || []).find((c) => c.open);
    if (!open) return;
    // 新しい企画が始まったら、年末の掲示を下ろしたあとでもバナーを使う
    document.body.classList.remove('year-end-over');
    banner.href = `event.html?c=${encodeURIComponent(open.slug)}`;
    const title = banner.querySelector('.vote-banner-title');
    const sub = banner.querySelector('.vote-banner-sub');
    if (title) title.textContent = `${open.title}を受付中`;
    if (sub && open.description) sub.textContent = open.description;
  } catch {
    // APIが無い環境でも、もとのバナーがそのまま出ていればよい
  }
}

function startApp() {
  init();
  refreshCampaignBanner();
}

startApp();
