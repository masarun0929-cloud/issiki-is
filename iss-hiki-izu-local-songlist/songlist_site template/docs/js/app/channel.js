/** チャンネル切替・視聴者モード・モバイルメニュー */
import { state } from '../store.js';
import { destroyAllCharts } from '../charts.js';
import { $, $$ } from '../utils.js';
import { writeUrlState } from '../url-state.js';
import { renderHero } from '../views/hero.js';
import { renderTab, activateTab, syncActiveTabUi } from './tabs.js';
import { updatePageTitle } from './boot.js';

export function getDataset(channelId) {
  if (!state.channelData) return null;
  if (channelId === 'all') return state.channelData.combined;
  return state.channelData.channels[channelId] || null;
}

export function switchChannel(channelId, options = {}) {
  const ds = getDataset(channelId);
  if (!ds) return;
  state.channel = channelId;
  updatePageTitle(channelId);
  state.data = ds;
  state.timelineFilter = null;
  state.timelineFocus = null;
  state.timelineLimit = 12;
  state.songsLimit = 100;
  if (options.resetSearch !== false) {
    state.songsQuery = '';
    state.songsGenre = 'all';
  }
  destroyAllCharts();
  $$('#channel-switch [data-channel]').forEach(b => b.classList.toggle('active', b.dataset.channel === channelId));
  updateMobileMenuLabel();
  if (options.updateUrl !== false) {
    writeUrlState({
      tab: state.activeTab,
      channel: channelId,
      q: state.songsQuery,
    });
  }
  renderHero();
  if (options.render !== false) {
    renderTab(state.activeTab, {
      autoLoad: options.autoLoad !== false,
      initial: !!options.initial,
    });
  }
}

export function updateAudienceToggle() {
  const btn = document.querySelector('#audience-toggle');
  if (!btn) return;
  const singer = state.audience === 'singer';
  btn.classList.toggle('is-active', singer);
  btn.setAttribute('aria-pressed', String(singer));
  const label = btn.querySelector('span');
  if (label) label.textContent = singer ? '配信者モード中' : '配信者モード';
  btn.title = singer ? 'リスナー表示に戻す' : '配信者モードに切り替える';
}

export function switchAudience(audience, options = {}) {
  state.audience = audience === 'singer' ? 'singer' : 'listener';
  state.singerMode = state.audience === 'singer';
  if (!state.singerMode) state.singerPreset = 'all';
  document.body.dataset.audience = state.audience;
  updateAudienceToggle();
  updateMobileMenuLabel();
  if (state.audience === 'singer') {
    state.songsLimit = 100;
    if (options.updateUrl !== false) writeUrlState({ tab: 'songs', audience: state.audience });
    activateTab('songs', { autoLoad: options.autoLoad !== false, updateUrl: false });
  } else if (state.data) {
    if (options.updateUrl !== false) writeUrlState({ audience: state.audience });
    renderTab(state.activeTab, {
      autoLoad: options.autoLoad !== false,
      initial: !!options.initial,
    });
  } else if (options.updateUrl !== false) {
    writeUrlState({ audience: state.audience });
  }
}

export function updateMobileMenuLabel() {
  const label = $('#mobile-menu-label');
  if (!label) return;
  const channel = $('#channel-switch [data-channel].active')?.textContent?.trim() || '歌った曲リスト';
  const audience = state.audience === 'singer' ? '配信者' : 'リスナー';
  label.textContent = `${channel} / ${audience}`;
}

export function initMobileMenu() {
  const toggle = $('#mobile-menu-toggle');
  const checkbox = $('#mobile-menu-state');
  const menu = $('#topbar-actions');
  if (!toggle || !checkbox || !menu) return;
  const setOpen = (open) => {
    checkbox.checked = open;
    menu.classList.toggle('is-open', open);
    toggle.setAttribute('aria-expanded', String(open));
  };
  const close = () => {
    setOpen(false);
    toggle.focus();
  };
  // <button> なので Enter / Space は既定の click になる。キー処理は要らない
  toggle.addEventListener('click', (event) => {
    event.stopPropagation();
    setOpen(!checkbox.checked);
  });
  checkbox.addEventListener('change', () => {
    setOpen(checkbox.checked);
  });
  document.addEventListener('click', (event) => {
    if (!menu.classList.contains('is-open')) return;
    if (event.target.closest('#topbar-actions') || event.target.closest('#mobile-menu-toggle') || event.target.closest('#mobile-menu-state')) return;
    close();
  });
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') close();
  });
  menu.addEventListener('click', (event) => {
    event.stopPropagation();
  });
  updateMobileMenuLabel();
}

export function initMobileTabNav() {
  const nav = $('#mobile-tab-nav');
  const toggle = $('#mobile-tab-toggle');
  const panel = $('#mobile-tab-panel');
  if (!nav || !toggle || !panel) return;

  const setOpen = (open) => {
    panel.hidden = !open;
    nav.classList.toggle('is-open', open);
    document.body.classList.toggle('has-mobile-tab-open', open);
    toggle.setAttribute('aria-expanded', String(open));
  };

  toggle.addEventListener('click', (event) => {
    event.stopPropagation();
    setOpen(panel.hidden);
  });

  panel.addEventListener('click', (event) => {
    const item = event.target.closest('[data-mobile-tab]');
    if (!item) return;
    const tab = item.dataset.mobileTab;
    setOpen(false);
    activateTab(tab);
    document.querySelector('.tabs')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  });

  document.addEventListener('click', (event) => {
    if (panel.hidden) return;
    if (event.target.closest('#mobile-tab-nav')) return;
    setOpen(false);
  });

  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') setOpen(false);
  });

  syncActiveTabUi(state.activeTab || 'dashboard');
}

export function initPageTopToast() {
  const button = $('#page-top-toast');
  if (!button) return;
  const image = button.querySelector('img[data-src]');
  let ticking = false;
  const threshold = 420;
  const loadImage = () => {
    if (!image || image.src) return;
    image.src = image.dataset.src || '';
  };
  const update = () => {
    ticking = false;
    const visible = window.scrollY > threshold;
    if (visible) loadImage();
    button.hidden = !visible;
    button.classList.toggle('is-visible', visible);
    button.setAttribute('aria-hidden', String(!visible));
    button.tabIndex = visible ? 0 : -1;
  };
  const requestUpdate = () => {
    if (ticking) return;
    ticking = true;
    requestAnimationFrame(update);
  };
  button.hidden = true;
  button.setAttribute('aria-hidden', 'true');
  button.tabIndex = -1;
  button.addEventListener('click', () => {
    window.scrollTo({ top: 0, behavior: 'smooth' });
  });
  window.addEventListener('scroll', requestUpdate, { passive: true });
  update();
}

export function refreshChannelButtons() {
  if (!state.channelData) return;
  for (const btn of $$('#channel-switch [data-channel]')) {
    const ch = btn.dataset.channel;
    const available = ch === 'all'
      ? !!state.channelData.combined
      : !!(state.channelData.channels && state.channelData.channels[ch]);
    btn.disabled = !available;
    if (!available) {
      btn.title = 'データを取得できませんでした';
    } else {
      btn.removeAttribute('title');
    }
  }
}
