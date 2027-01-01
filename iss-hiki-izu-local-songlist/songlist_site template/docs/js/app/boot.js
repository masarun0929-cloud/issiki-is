/** 起動処理（初期データ読み込み・URL状態の適用） */
import { state } from '../store.js';
import { loadInitial } from '../data.js';
import { $ } from '../utils.js';
import { DEFAULT_CHANNEL, SITE } from '../config.js';
import { readUrlState } from '../url-state.js';
import { icon } from '../icons.js';
import { _epSetPrevTab, _maybeImportSharedPlaylist, _maybeOpenSharedVideo } from '../player/stream-player.js';
import { isValidTab, startFullDataLoadIfIdle, activateTab, syncActiveTabUi } from './tabs.js';
import { getDataset, switchChannel, refreshChannelButtons, updateAudienceToggle, updateMobileMenuLabel } from './channel.js';

export function showLoading() { $('#loading').hidden = false; $('#error').hidden = true; }
export function hideLoading() { $('#loading').hidden = true; }
export function showError(err) {
  const loading = $('#loading');
  const error = $('#error');
  const errDetail = $('#err-detail');
  if (loading) loading.hidden = true;
  if (error) error.hidden = false;
  if (errDetail) errDetail.textContent = err && err.message ? err.message : String(err);
}

export function updatePageTitle(mode) {
  const el = document.getElementById('page-title');
  if (!el) return;

  // 単一チャンネル構成のため new/old/all の分岐は不要。常に同じタイトルを表示する。
  const title = `${SITE.creatorName} ${SITE.databaseName}`;
  el.innerHTML = `<img class="hero-title-icon" src="assets/site-icon.svg" alt="" width="32" height="32" fetchpriority="high" decoding="sync">${title}`;
  document.title = title;

  // ヒーロー背景ウォーターマーク切替
  const bg = document.getElementById('hero-ch-bg');
  if (bg) bg.dataset.mode = mode || DEFAULT_CHANNEL;
}

export async function init() {
  showLoading();
  try {
    const channelData = await loadInitial();
    state.channelData = channelData;
    state.lives = channelData.lives || [];
    state.liveStats = channelData.liveStats || {};
    // meta.json 完了直後に songs/streams の fetch を開始（ヒーロー描画処理を待たない）
    if (!channelData.fullLoaded) {
      startFullDataLoadIfIdle();
    }
    const url = readUrlState();
    const hasSharedVideo = !!url.v;
    state.songsQuery = url.q;
    // ?audience=singer なら最初から配信者モードで開く（操作パネルの「サイトで曲を選ぶ」から使う）
    if (url.audience === 'singer') {
      state.audience = 'singer';
      state.singerMode = true;
      document.body.dataset.audience = 'singer';
    }
    // 共有動画(?v=)でもactiveTabは下層タブのまま。ビューワー表示はplayerModeが担う
    state.activeTab = isValidTab(url.tab) ? url.tab : 'dashboard';
    syncActiveTabUi(state.activeTab);
    let initialChannel = url.channel || state.channel || DEFAULT_CHANNEL;
    if (!getDataset(initialChannel)) initialChannel = DEFAULT_CHANNEL;
    if (!getDataset(initialChannel)) {
      const fallback = Object.keys(channelData.channels)[0];
      if (fallback) initialChannel = fallback;
    }
    if (!getDataset(initialChannel)) throw new Error('No channel data could be loaded');
    refreshChannelButtons();
    updateAudienceToggle();
    switchChannel(initialChannel, {
      resetSearch: false,
      updateUrl: false,
      autoLoad: true,
      initial: true,
      render: !hasSharedVideo,
    });
    // ?v= 付き URL → 該当の配信/MV をビューワーで開く（共有リンク）
    if (hasSharedVideo) {
      const opened = await _maybeOpenSharedVideo();
      if (!opened) activateTab(url.tab, { updateUrl: false, initial: true });
    }
    hideLoading();
    // ?pl= 付き URL → 共有プレイリストの取り込み確認
    _maybeImportSharedPlaylist();
  } catch (e) {
    console.error('[init] failed:', e);
    showError(e);
  }
}

export function applyUrlState() {
  if (!state.channelData) return;
  const url = readUrlState();
  state.songsQuery = url.q;
  if (url.audience !== state.audience) {
    state.audience = url.audience;
    state.singerMode = state.audience === 'singer';
    if (!state.singerMode) state.singerPreset = 'all';
    document.body.dataset.audience = state.audience;
    updateAudienceToggle();
    updateMobileMenuLabel();
  }
  if (url.channel !== state.channel && getDataset(url.channel)) {
    switchChannel(url.channel, { resetSearch: false, updateUrl: false });
  }
  activateTab(url.tab, { updateUrl: false });
}
