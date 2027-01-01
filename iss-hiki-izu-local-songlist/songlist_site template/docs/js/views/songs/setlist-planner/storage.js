import { state } from '../../../store.js';
import { $ } from '../../../utils.js';
import { showCurrentSong } from './actions.js';
import { renderSetlistItems, renderSetlistPlanner } from './render.js';
import { ctx, SETLIST_STORAGE_KEY } from './state.js';

/* ── 永続化・共有 ──────────────────────────────────────────────────────── */

export function loadSetlist() {
  try {
    const raw = localStorage.getItem(SETLIST_STORAGE_KEY);
    if (!raw) return;
    const saved = JSON.parse(raw);
    state.setlist.theme = String(saved.theme || '');
    state.setlist.copyFormat = saved.copyFormat === 'timestamp' ? 'timestamp' : 'simple';
    state.setlist.items = Array.isArray(saved.items) ? saved.items : [];
  } catch (_) {
    state.setlist.items = [];
  }
}

export function generateSetlistShareUrl() {
  const items = state.setlist.items;
  if (!items.length) return window.location.href.split('?')[0];
  // OBSへ送った印は、共有された相手には関係ないので外す
  const shared = items.map(({ obsId, obsSent, ...item }) => item);
  const encoded = btoa(unescape(encodeURIComponent(JSON.stringify(shared))));
  const url = new URL(window.location.href.split('?')[0]);
  url.searchParams.set('setlist', encoded);
  return url.toString();
}

export function restoreSetlistFromUrl() {
  try {
    const urlParams = new URLSearchParams(window.location.search);
    const setlistParam = urlParams.get('setlist');
    if (!setlistParam) return;
    const decoded = decodeURIComponent(escape(atob(setlistParam)));
    const items = JSON.parse(decoded);
    if (!Array.isArray(items) || !items.length) return;
    const existingKeys = new Set(state.setlist.items.map(item => item.key));
    const newItems = items.filter(item => !existingKeys.has(item.key));
    if (newItems.length) {
      state.setlist.items = [...state.setlist.items, ...newItems];
      saveSetlist();
    }
  } catch (_) {
    // Invalid setlist parameter, ignore
  }
}

export async function copySetlistShareUrl() {
  const url = generateSetlistShareUrl();
  if (!state.setlist.items.length) {
    renderSetlistPlanner('共有する曲がありません');
    return;
  }
  try {
    await navigator.clipboard.writeText(url);
    renderSetlistPlanner('共有URLをコピーしました');
  } catch (_) {
    renderSetlistPlanner('コピーに失敗しました');
  }
}

export function storeSetlist() {
  localStorage.setItem(SETLIST_STORAGE_KEY, JSON.stringify(state.setlist));
}

export function saveSetlist() {
  storeSetlist();
  ctx.obs?.push();
}

// 別のタブでログインしたら、この画面も OBS とつなぐ
if (typeof addEventListener === 'function') {
  addEventListener('storage', e => { if (e.key === 'izu-obs-login' && e.newValue && !ctx.obs) startObs(); });
}

/* ── OBSとの共有（配信者の合言葉を覚えたブラウザだけ） ─────────────────── */


export async function startObs() {
  if (ctx.obs || ctx.obsStarting) return;
  if (!localStorage.getItem('izu-obs-login')) {
    const bar = $('#obs-bar');
    if (bar && !bar.querySelector('#obs-next')) {
      bar.innerHTML = '<p class="obs-note obs-hint">OBSと同期するには、<a href="obs/">操作パネル</a>で合言葉を入れてください</p>';
    }
    return;
  }
  ctx.obsStarting = true;
  const same = (a, b) => String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase();
  try {
    const { startObsLive } = await import('../obs-live.js');
    ctx.obs = await startObsLive('', {
      items: () => state.setlist.items,
      showCurrent: showCurrentSong,
      isDragging: () => !!document.querySelector('.setlist-items.is-drag-active'),
      findSong: (title, artist) => (state.data?.songs || []).find(s => same(s.title, title) && same(s.artist, artist)) || null,
      replace(items) {
        const before = state.setlist.items;
        if (items.length === before.length && items.every((it, i) => it === before[i])) return;
        state.setlist.items = items;
        storeSetlist();
        renderSetlistItems();
      },
    });
    ctx.obs.paint();
    showCurrentSong();
  } catch (error) {
    ctx.obsStarting = false;   // 次に開いた時に、もう一度つなぐ
    const bar = $('#obs-bar');
    if (bar) bar.textContent = error.status === 401 ? 'ログインが切れました。操作パネル（/obs/）で合言葉を入れ直してください' : 'OBSのセトリにつながりませんでした。ページを開き直してください';
  }
}
