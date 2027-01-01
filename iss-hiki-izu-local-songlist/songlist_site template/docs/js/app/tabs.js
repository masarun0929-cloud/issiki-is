/** タブ切替とビューの遅延描画・データ読み込み */
import { state } from '../store.js';
import { loadAll } from '../data.js';
import { buildIndex } from '../search.js';
import { $, $$, escapeHtml } from '../utils.js';
import { DEFAULT_CHANNEL, SITE } from '../config.js';
import { writeUrlState } from '../url-state.js';
import { _epSetPendingTabOptions, _epSetPrevTab, closeStreamViewer, getPlayerMode } from '../player/stream-player.js';
import { getDataset, switchChannel } from './channel.js';

const VIEW_LOADERS = {
  dashboard: () => import('../views/dashboard.js').then(m => m.renderDashboard),
  ranking:   () => import('../views/ranking.js').then(m => m.renderRanking),
  songs:     () => import('../views/songs.js').then(m => m.renderSongs),
  timeline:  () => import('../views/timeline.js').then(m => m.renderTimeline),
  lives:     () => import('../views/lives.js').then(m => m.renderLives),
  requests:  () => import('../views/requests.js').then(m => m.renderRequests),
  playlists: () => import('../views/playlists.js').then(m => m.renderPlaylists),
};
const rendererCache = new Map();
let renderToken = 0;
let fullDataPromise = null;

export function isValidTab(tab) {
  return Object.prototype.hasOwnProperty.call(VIEW_LOADERS, tab);
}

export async function getRenderer(tab) {
  if (!rendererCache.has(tab)) rendererCache.set(tab, VIEW_LOADERS[tab]());
  try {
    return await rendererCache.get(tab);
  } catch (error) {
    rendererCache.delete(tab);
    throw error;
  }
}

// ストリームデータが必要なタブ（dashboard/timeline）
// ranking/songs は songs.json だけで描画できる
// ※アナリティクスはダッシュボードに統合済み
export function needsStreams(tab) {
  return ['dashboard', 'timeline'].includes(tab);
}

export function renderDeferredPanel(tab, options = {}) {
  const panel = $(`#panel-${tab}`);
  if (!panel) return;
  const labels = {
    dashboard: 'ダッシュボード詳細',
    ranking: 'ランキング',
    songs: '曲リスト',
    timeline: '配信タイムライン',
  };
  panel.innerHTML = `
    <div class="state-card">
      <div class="msg">${escapeHtml(labels[tab] || '詳細データ')}</div>
      <div class="err-detail">読み込み中です。</div>
    </div>
  `;
}

export function renderPanelLoading(tab) {
  const panel = $(`#panel-${tab}`);
  if (!panel) return;
  panel.innerHTML = `
    <div class="state-card">
      <div class="msg">詳細データを読み込んでいます</div>
    </div>
  `;
}

// songs.json が届いた時点で ranking/songs を早期描画
export function applyPartialData(partial) {
  if (state.channelData?.fullLoaded) return;
  state.channelData = partial; // partialLoaded: true, fullLoaded: false
  // state.data を常に最新の channelData に合わせる（タブ問わず）
  const ch = getDataset(state.channel) ? state.channel : DEFAULT_CHANNEL;
  const newData = getDataset(ch);
  if (newData) state.data = newData;
  // streams 不要なタブのみ即時描画（dashboard 等は full 待ち）
  if (!needsStreams(state.activeTab) && state.data) {
    renderTab(state.activeTab, { autoLoad: false });
  }
}

// streams.json まで揃ったときに全タブを更新
export function applyFullData(fullData) {
  state.channelData = fullData;
  state.channelData.fullLoaded = true;
  state.lives = fullData.lives || [];
  state.liveStats = fullData.liveStats || {};
  const ch = getDataset(state.channel) ? state.channel : DEFAULT_CHANNEL;
  switchChannel(ch, { resetSearch: false, updateUrl: false, render: false });
  renderTab(state.activeTab, { autoLoad: false });
}

export function startFullDataLoad() {
  fullDataPromise = loadAll({
    meta: state.channelData,
    onSongsReady: applyPartialData,
  }).then(applyFullData).finally(() => { fullDataPromise = null; });
  return fullDataPromise;
}

export function startFullDataLoadIfIdle() {
  if (!fullDataPromise) startFullDataLoad();
}

export async function ensureFullData() {
  if (state.channelData?.fullLoaded) return;
  if (!fullDataPromise) startFullDataLoad();
  await fullDataPromise;
}

export async function renderTab(tab = state.activeTab, options = {}) {
  if (!isValidTab(tab)) return;
  // playlists / requests / lives はアプリ本体データ(songs/streams)待ち不要
  if (!['playlists', 'requests', 'lives'].includes(tab) && !state.data) return;
  const hasPartial = state.channelData?.partialLoaded || state.channelData?.fullLoaded;
  const hasFull    = state.channelData?.fullLoaded;
  const waitNeeded = ['playlists', 'requests', 'lives'].includes(tab) ? false : (needsStreams(tab) ? !hasFull : !hasPartial);

  if (waitNeeded) {
    if (options.autoLoad) {
      renderPanelLoading(tab);
      try {
        await ensureFullData();
      } catch (error) {
        console.error('[data] full load failed', error);
        const panel = $(`#panel-${tab}`);
        if (panel) {
          panel.innerHTML = `
            <div class="state-card">
              <div class="msg">詳細データの読み込みに失敗しました</div>
              <div class="err-detail">${escapeHtml(error?.message || String(error))}</div>
              <button class="btn primary" type="button" data-load-full-data="${escapeHtml(tab)}">再読み込み</button>
            </div>
          `;
          panel.querySelector('[data-load-full-data]')?.addEventListener('click', () => {
            renderTab(tab, { autoLoad: true });
          });
        }
        return;
      }
    } else {
      renderDeferredPanel(tab, { initial: options.initial });
      return;
    }
  }
  const token = ++renderToken;
  try {
    const renderer = await getRenderer(tab);
    if (token !== renderToken || tab !== state.activeTab || !state.data) return;
    if (tab === 'songs') buildIndex(state.data.songs || []);
    renderer();
  } catch (error) {
    console.error(`[${tab}] render failed`, error);
    const panel = $(`#panel-${tab}`);
    if (panel) {
      panel.innerHTML = `
        <div class="state-card">
          <div class="msg">表示に失敗しました</div>
          <div class="err-detail">${escapeHtml(error?.message || String(error))}</div>
        </div>
      `;
    }
  }
}

export function activateTab(tab, options = {}) {
  if (!isValidTab(tab)) tab = 'dashboard';

  // 埋め込み再生中のタブ切替はミニプレイヤーへ引き継いでから遷移する
  if (getPlayerMode() === 'embedded') {
    _epSetPrevTab(tab);
    _epSetPendingTabOptions(options);
    closeStreamViewer();
    return;
  }

  state.activeTab = tab;
  syncActiveTabUi(tab);
  if (options.updateUrl !== false) writeUrlState({ tab });
  renderTab(tab, {
    autoLoad: options.autoLoad !== false,
    initial: !!options.initial,
  });
}

export function syncActiveTabUi(tab) {
  // ビューワー表示中(embedded/fullscreen)はプレイヤーパネルを前面にし、
  // タブボタンは非選択にする。activeTab 自体は下層のタブを保持し続ける。
  const playerVisible = ['embedded', 'fullscreen'].includes(getPlayerMode());
  const btnTab = playerVisible ? null : tab;
  $$('.tab-btn').forEach(b => {
    const isActive = b.dataset.tab === btnTab;
    b.classList.toggle('active', isActive);
    b.setAttribute('aria-selected', isActive ? 'true' : 'false');
  });
  $$('.mobile-tab-item').forEach(b => {
    const isActive = b.dataset.mobileTab === btnTab;
    b.classList.toggle('is-active', isActive);
    b.setAttribute('aria-current', isActive ? 'page' : 'false');
  });
  const current = $('#mobile-tab-current');
  const activeLabel = $(`.tab-btn[data-tab="${tab}"] span:last-child`)?.textContent?.trim();
  if (current && activeLabel) current.textContent = activeLabel;
  $$('.panel').forEach(p => p.classList.toggle('active', p.id === (playerVisible ? 'panel-player' : `panel-${tab}`)));
  document.body.dataset.activeTab = playerVisible ? 'player' : tab; // ヒーロー圧縮・ビューワー集中表示の CSS フック

  // ビューワー表示中のみサイドバーを非表示にして全幅使用（プレイリストは標準表示）
  _setSidebarHidden(playerVisible);
}

/** サイドバーの表示・非表示を切り替え、body padding と topbar left を同期する */
export function _setSidebarHidden(hidden) {
  const sidebar = $('nav.tabs');
  const topbar  = $('.topbar');
  if (!sidebar) return;
  if (hidden) {
    sidebar.style.display = 'none';
    document.body.style.paddingLeft = '0';
    if (topbar) { topbar.style.left = '0'; topbar.style.width = '100%'; }
  } else {
    sidebar.style.display = '';
    document.body.style.paddingLeft = '';
    if (topbar) { topbar.style.left = ''; topbar.style.width = ''; }
  }
}

export function initSidebarNav() {
  const sidebarToggle = $('#db-sidebar-toggle');
  const storageKey = `${SITE.storagePrefix}-sidebar-collapsed`;
  const setCollapsed = (collapsed) => {
    document.body.classList.toggle('sidebar-collapsed', collapsed);
    sidebarToggle?.setAttribute('aria-pressed', collapsed ? 'true' : 'false');
    const label = collapsed ? 'メニューを展開' : 'メニューを折り畳む';
    sidebarToggle?.setAttribute('data-tooltip', label);
    sidebarToggle?.setAttribute('aria-label', label);
    try { localStorage.setItem(storageKey, collapsed ? '1' : '0'); } catch (_) {}
  };

  // 初回表示は折りたたみ既定。既存利用者の保存値は移行マーカーで1回だけ上書きする
  // ここと同じ判定を index.html の先頭インラインスクリプトでも行っている。
  // 片方だけ変えると初回描画と食い違い、ページ全体がずれるので必ず両方そろえる
  const migratedKey = `${SITE.storagePrefix}-sidebar-collapsed-v2`;
  try {
    if (localStorage.getItem(migratedKey) === null) {
      setCollapsed(true);
      localStorage.setItem(migratedKey, '1');
    } else {
      setCollapsed(localStorage.getItem(storageKey) === '1');
    }
  } catch (_) { setCollapsed(true); }

  // 初期状態を描画してから transition を有効化（起動時のアニメーション/シフト防止）
  requestAnimationFrame(() => {
    requestAnimationFrame(() => document.body.classList.add('sidebar-anim-ready'));
  });

  sidebarToggle?.addEventListener('click', () => {
    setCollapsed(!document.body.classList.contains('sidebar-collapsed'));
  });

  const profileButton = $('#db-profile-button');
  const profileMenu = $('#db-profile-menu');
  const setProfileOpen = (open) => {
    if (!profileMenu || !profileButton) return;
    profileMenu.hidden = !open;
    profileButton.setAttribute('aria-expanded', open ? 'true' : 'false');
  };

  profileButton?.addEventListener('click', (event) => {
    event.stopPropagation();
    setProfileOpen(profileMenu?.hidden ?? true);
  });
  profileMenu?.querySelector('[data-ch-modal]')?.addEventListener('click', () => {
    setProfileOpen(false);
  });
  document.addEventListener('click', (event) => {
    if (!profileMenu || profileMenu.hidden) return;
    if (event.target.closest?.('#db-profile-menu, #db-profile-button')) return;
    setProfileOpen(false);
  });
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') setProfileOpen(false);
  });
}
