/**
 * セトリビルダー（配信者モード専用 / 全曲リストのサブモジュール）
 *
 * 「今日のセトリ」の編集・保存(localStorage)・共有URL・コピー・
 * ドラッグ並び替えを所有する。曲を探すのは親ビューの検索欄だけ。
 * ランダム追加の候補プール（現在のフィルタ結果）は
 * initSetlistPlanner({ getCandidatePool }) で親ビューから注入される。
 */

import { state } from '../../store.js';
import { $, escapeHtml } from '../../utils.js';
import { setlistBalance } from '../../domain-compat.js';
import { icon } from '../../icons.js';
import { SITE } from '../../config.js';

const SETLIST_STORAGE_KEY = `${SITE.storagePrefix}-setlist-v1`;

let _dragCleanup = null;
let _messageTimer = 0;
let _lastAdd = { key: '', at: 0 };   // 「＋」の連打で2曲入るのを防ぐ

// 親ビューから注入される候補プール（現在のフィルタ結果 or 全曲）
let _getCandidatePool = () => state.data?.songs || [];

// セトリの中身が変わった時に、曲の一覧の「✓ 3曲目」を合わせてもらう
let _onItems = () => {};

/** 親ビューから依存を注入する（renderSongs の初期化時に一度呼ぶ） */
export function initSetlistPlanner({ getCandidatePool, onItems }) {
  if (getCandidatePool) _getCandidatePool = getCandidatePool;
  if (onItems) _onItems = onItems;
}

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

function generateSetlistShareUrl() {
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

async function copySetlistShareUrl() {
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

function storeSetlist() {
  localStorage.setItem(SETLIST_STORAGE_KEY, JSON.stringify(state.setlist));
}

export function saveSetlist() {
  storeSetlist();
  _obs?.push();
}

/* ── OBSとの共有（配信者の合言葉を覚えたブラウザだけ） ─────────────────── */

let _obs = null;
let _obsStarting = false;

async function startObs() {
  const token = localStorage.getItem('izu-streamer-token');   // streamer.js と同じ
  if (!token || _obs || _obsStarting) return;
  _obsStarting = true;
  const same = (a, b) => String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase();
  try {
    const { startObsLive } = await import('./obs-live.js');
    _obs = await startObsLive(token, {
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
    _obs.paint();
    showCurrentSong();
  } catch (error) {
    _obsStarting = false;   // 次に開いた時に、もう一度つなぐ
    const bar = $('#obs-bar');
    if (bar) bar.textContent = error.status === 401 ? 'OBSにつなぐ合言葉が違います。配信者ページで入れ直してください' : 'OBSのセトリにつながりませんでした。ページを開き直してください';
  }
}

function songByKey(key) {
  return (state.data.songs || []).find(song => song.key === key) || null;
}

/* ── アイテム操作 ──────────────────────────────────────────────────────── */

function addToSetlist(song) {
  if (!song) return;
  state.setlist.items.push({
    key: song.key,
    title: song.title,
    artist: song.artist,
    displayKey: song.displayKey || '',
    genre: song.genre || '',
    moodTags: song.moodTags || [],
    seasonTags: song.seasonTags || [],
    daysSinceLast: song.daysSinceLast,
  });
  added();
}

/** 足した曲を保存して、一覧の中のその曲が見える所まで送る */
function added() {
  const item = state.setlist.items.at(-1);
  saveSetlist();
  renderSetlistPlanner(`「${item.title}」を入れました`);
  // 歌っている途中なら、つながっているセトリでは次の曲の位置に入る
  const at = state.setlist.items.findIndex(it => (item.obsId ? it.obsId === item.obsId : it === item));
  const row = document.querySelectorAll('#setlist-planner .setlist-item')[at];
  if (!row) return;
  showRow(row);
  row.classList.add('is-added');
}

/** いまの曲の行を見せる。スマホで「今日のセトリ」を開いた時は、ページをそこまで送る */
export function showCurrentSong(page = false) {
  const row = document.querySelector('#setlist-planner .is-obs-now');
  if (!row) return;
  showRow(row);
  if (page === true) row.scrollIntoView({ block: 'center', behavior: 'instant' });
}

/** 一覧の中だけを送って、その行を見せる（ページは動かさない） */
function showRow(row) {
  const list = row.closest('.setlist-items');
  if (list.scrollHeight > list.clientHeight) list.scrollTop = row.offsetTop - (list.clientHeight - row.offsetHeight) / 3;
}

/** 曲リストにない曲を、入力欄の中身から足す。足せたら true */
export function addCustomToSetlist() {
  const value = (id) => String(document.getElementById(id)?.value || '').trim();
  const title = value('setlist-custom-title');
  if (!title) {
    document.getElementById('setlist-custom-title')?.focus();
    return false;
  }
  state.setlist.items.push({
    key: `custom:${Date.now()}:${Math.random().toString(36).slice(2, 8)}`,
    custom: true,
    title,
    artist: value('setlist-custom-artist'),
    displayKey: value('setlist-custom-key'),
    genre: '新規',
    moodTags: [],
    seasonTags: [],
    daysSinceLast: null,
  });
  added();
  return true;
}

function hydrateSetlistItem(item) {
  if (item.custom) return item;
  const song = songByKey(item.key);
  return song ? { ...item, ...song } : item;
}

export function handleSetlistAction(action) {
  const act = action.dataset.setlistAction;
  if (act === 'add' || act === 'todays-song-add') {
    const key = action.dataset.songkey;
    if (_lastAdd.key === key && Date.now() - _lastAdd.at < 700) return;
    _lastAdd = { key, at: Date.now() };
    addToSetlist(songByKey(key));
    return;
  }
  if (act === 'remove') {
    state.setlist.items.splice(Number(action.dataset.index), 1);
    saveSetlist();
    renderSetlistPlanner();
    return;
  }
  if (act === 'soon') {
    const item = state.setlist.items[Number(action.dataset.index)];
    _obs?.soon(item.obsId);
    say(`「${item.title}」を次に歌う曲にしました`);
    return;
  }
  const menu = action.closest('details');
  if (menu) menu.open = false;
  if (act === 'random') addRandomToSetlist();
  if (act === 'copy') copySetlist();
  if (act === 'share') copySetlistShareUrl();
  if (act === 'clear' && state.setlist.items.length && confirm('セトリを空にしますか？')) {
    state.setlist.items = [];
    saveSetlist();
    renderSetlistPlanner();
  }
}

/** 行を上下に動かす（ドラッグの代わりに、つまみの上で矢印キー） */
function moveItem(from, to) {
  const items = state.setlist.items;
  if (from < 0 || to < 0 || to >= items.length) return false;
  items.splice(to, 0, items.splice(from, 1)[0]);
  saveSetlist();
  renderSetlistPlanner();
  return true;
}

function addRandomToSetlist() {
  const existing = new Set(state.setlist.items.map(item => item.key));
  const pool = (_getCandidatePool() || [])
    .filter(song => song.key && !existing.has(song.key));
  if (!pool.length) {
    renderSetlistPlanner('追加できる候補がありません');
    return;
  }
  const pick = pool[Math.floor(Math.random() * pool.length)];
  addToSetlist(pick);
}

function setlistItems() {
  return state.setlist.items.map(hydrateSetlistItem);
}

/* ── プランナー描画 ────────────────────────────────────────────────────── */

export function renderSetlistPlanner(message = '') {
  const wrap = $('#setlist-planner');
  if (!wrap) return;
  if (!wrap.firstElementChild) {
    wrap.innerHTML = skeletonHtml();
    initSetlistMenu(wrap);
    initSetlistDrag();
    if (_obs) _obs.paint(); else startObs();
  }
  renderSetlistItems();
  if (message) say(message);
}

function say(message) {
  const el = document.getElementById('setlist-message');
  if (!el) return;
  el.textContent = message;
  clearTimeout(_messageTimer);
  _messageTimer = setTimeout(() => { el.textContent = ''; }, 3000);
}

function skeletonHtml() {
  const format = state.setlist.copyFormat;
  return `
    <div class="setlist-head">
      <h3>今日のセトリ</h3>
      <span class="setlist-total"></span>
      <details class="setlist-menu">
        <summary aria-label="コピー・共有など" title="コピー・共有など">⋯</summary>
        <div class="setlist-menu-body">
          <select id="setlist-copy-format" class="select-input" aria-label="コピーの形">
            <option value="simple"${format === 'simple' ? ' selected' : ''}>曲名 / アーティスト</option>
            <option value="timestamp"${format === 'timestamp' ? ' selected' : ''}>タイムスタンプ入力用</option>
          </select>
          <button type="button" data-setlist-action="copy">${icon('copy')} セトリをコピー</button>
          <button type="button" data-setlist-action="share">${icon('link')} 共有URLをコピー</button>
          <button type="button" data-setlist-action="random">${icon('dice')} ランダムに1曲入れる</button>
          <input id="setlist-theme" class="text-input" type="text" placeholder="歌枠のテーマ（メモ）" aria-label="歌枠のテーマ（メモ）" value="${escapeHtml(state.setlist.theme)}">
          <p class="setlist-balance"></p>
          <button class="is-danger" type="button" data-setlist-action="clear">${icon('close')} セトリを空にする</button>
        </div>
      </details>
    </div>
    <div id="obs-bar" class="obs-bar"></div>
    <p id="setlist-message" class="setlist-message" role="status"></p>
    <div class="setlist-items"></div>`;
}

/** 「⋯」は、外を押すか Esc で閉じる */
function initSetlistMenu(wrap) {
  const menu = wrap.querySelector('.setlist-menu');
  const close = (e) => {
    if (!menu.isConnected) { document.removeEventListener('pointerdown', close); document.removeEventListener('keydown', close); return; }
    if (e.type === 'keydown' ? e.key === 'Escape' : !menu.contains(e.target)) menu.open = false;
  };
  document.addEventListener('pointerdown', close);
  document.addEventListener('keydown', close);
}

const setlistTotal = (items) => `${items.length}曲 / 約${items.length * 5}分`;

const setlistItemsHtml = (items) => (items.length
  ? items.map((item, i) => setlistItemHtml(item, i)).join('')
  : '<div class="setlist-empty">曲の「＋ セトリ」を押すと、ここに入ります</div>');

/** 曲の行と曲数だけを描き直す。スクロールの位置と、つまみの選択は保つ */
function renderSetlistItems() {
  const list = document.querySelector('#setlist-planner .setlist-items');
  const items = setlistItems();
  document.querySelectorAll('[data-setlist-count]').forEach((el) => { el.textContent = items.length || ''; });
  _onItems(items);
  if (!list) return;
  const top = list.scrollTop;
  list.innerHTML = setlistItemsHtml(items);
  list.scrollTop = top;
  document.querySelector('#setlist-planner .setlist-total').textContent = setlistTotal(items);
  document.querySelector('#setlist-planner .setlist-balance').textContent = balanceText(items);
  _obs?.paint();
}

function balanceText(items) {
  if (!items.length) return '';
  const { genres, moods, keys, stale } = setlistBalance(items);
  const rows = (label, list) => (list.length ? `${label} ${list.map(([name, n]) => `${name}${n}`).join('・')}` : '');
  return [rows('ジャンル', genres), rows('雰囲気', moods), keys ? `キーあり ${keys}` : '', stale ? `久しぶり ${stale}` : ''].filter(Boolean).join(' ／ ');
}

function setlistItemHtml(item, index) {
  const title = escapeHtml(item.title);
  const sub = [item.artist, item.displayKey && `キー ${item.displayKey}`].filter(Boolean).map(escapeHtml).join(' · ');
  return `
    <div class="setlist-item" data-index="${index}"${item.obsId ? ` data-obs="${escapeHtml(item.obsId)}"` : ''}>
      <button class="setlist-drag-handle" type="button" title="ドラッグして並べ替え" aria-label="${title}を並べ替え（上下の矢印キー）">${icon('drag')}</button>
      <span class="setlist-no">${index + 1}</span>
      <div class="setlist-info">
        <strong title="${title}">${title}</strong>
        ${sub ? `<span>${sub}</span>` : ''}
      </div>
      <button class="setlist-soon" type="button" data-setlist-action="soon" data-index="${index}" aria-label="${title}を次に歌う" title="次に歌う" hidden>次に</button>
      <button class="setlist-remove" type="button" data-setlist-action="remove" data-index="${index}" aria-label="${title}をセトリから消す">${icon('close')}</button>
    </div>`;
}

/* ── ドラッグ＆ドロップ並び替え（Pointer Events） ─────────────────────── */

// ドラッグ中の行はポインタに追従し、他の行は CSS トランジションでずれる。
// 一覧の端に寄せると、パソコンでは一覧の中、スマホではページが送られる。
function initSetlistDrag() {
  _dragCleanup?.();
  const listEl = document.querySelector('#setlist-planner .setlist-items');
  if (!listEl) return;
  let st = null;

  const inner = () => listEl.scrollHeight > listEl.clientHeight + 1 && getComputedStyle(listEl).overflowY !== 'visible';
  const scrolled = () => (st.inner ? listEl.scrollTop : window.scrollY);

  function cleanup() {
    if (!st) return;
    cancelAnimationFrame(st.raf);
    st.rows.forEach(r => { r.style.transform = ''; });
    st.row.classList.remove('is-dragging');
    listEl.classList.remove('is-drag-active');
    st.row.removeEventListener('pointermove', onMove);
    st.row.removeEventListener('pointerup', onEnd);
    st.row.removeEventListener('pointercancel', cleanup);
    st = null;
  }

  function place() {
    const last = st.mids.length - 1;
    const free = st.y - st.startY + scrolled() - st.startScroll;
    const dy = Math.max(st.mids[0] - st.mids[st.from], Math.min(st.mids[last] - st.mids[st.from], free));
    st.row.style.transform = `translateY(${dy}px)`;
    const center = st.mids[st.from] + dy;
    const to = st.mids.filter((mid, i) => i !== st.from && (i < st.from ? center > mid : center >= mid)).length;
    if (to === st.to) return;
    st.to = to;
    st.rows.forEach((r, i) => {
      if (i === st.from) return;
      const shift = i > st.from && i <= to ? -st.rowH : i < st.from && i >= to ? st.rowH : 0;
      r.style.transform = shift ? `translateY(${shift}px)` : '';
    });
  }

  function follow() {
    if (!st) return;
    st.raf = requestAnimationFrame(follow);
    if (!st.moved) return;
    const box = st.inner ? listEl.getBoundingClientRect() : { top: 60, bottom: window.innerHeight - 90 };
    const by = st.y < box.top + 30 ? -8 : st.y > box.bottom - 30 ? 8 : 0;
    if (!by) return;
    if (st.inner) listEl.scrollTop += by; else window.scrollBy({ top: by, behavior: 'instant' });
    place();
  }

  function onMove(e) {
    e.preventDefault();
    st.y = e.clientY;
    if (!st.moved && Math.abs(st.y - st.startY) < 4) return; // 微小移動はクリック扱い
    st.moved = true;
    place();
  }

  function onEnd() {
    const { from, to, moved } = st;
    cleanup();
    if (moved && to !== from) moveItem(from, to);
  }

  listEl.addEventListener('pointerdown', (e) => {
    if (st || e.button) return;
    // タッチは縦スクロール優先でつまみだけ、マウスは行のどこからでも開始
    const handle = e.target.closest('.setlist-drag-handle');
    if (!handle && (e.pointerType === 'touch' || e.target.closest('button'))) return;
    const row = e.target.closest('.setlist-item');
    if (!row) return;
    e.preventDefault();
    const rows = [...listEl.querySelectorAll('.setlist-item')];
    const boxes = rows.map(r => r.getBoundingClientRect());
    const from = rows.indexOf(row);
    st = {
      row, rows, from, to: from, moved: false, inner: inner(), raf: 0,
      mids: boxes.map(b => b.top + b.height / 2),
      rowH: boxes[from].height, startY: e.clientY, y: e.clientY, startScroll: 0,
    };
    st.startScroll = scrolled();
    row.classList.add('is-dragging');
    listEl.classList.add('is-drag-active');
    try { row.setPointerCapture(e.pointerId); } catch (_) {}
    row.addEventListener('pointermove', onMove, { passive: false });
    row.addEventListener('pointerup', onEnd);
    row.addEventListener('pointercancel', cleanup);
    st.raf = requestAnimationFrame(follow);
  });

  listEl.addEventListener('keydown', (e) => {
    const by = { ArrowUp: -1, ArrowDown: 1 }[e.key];
    const handle = e.target.closest('.setlist-drag-handle');
    if (!by || !handle) return;
    e.preventDefault();
    const at = Number(handle.closest('.setlist-item').dataset.index);
    if (moveItem(at, at + by)) listEl.querySelectorAll('.setlist-drag-handle')[at + by]?.focus();
  });

  _dragCleanup = cleanup;
}

/* ── コピー ────────────────────────────────────────────────────────────── */

function formatSetlistText() {
  const lines = setlistItems().map(formatSetlistLine);
  return (state.setlist.theme ? [`# ${state.setlist.theme}`, '', ...lines] : lines).join('\n');
}

function formatSetlistLine(item) {
  const title = String(item?.title || '').trim();
  const artist = String(item?.artist || '').trim();
  const body = artist ? `${title} / ${artist}` : title;
  return state.setlist.copyFormat === 'timestamp' ? `00:00　${body}　00:00` : body;
}

async function copySetlist() {
  const text = formatSetlistText();
  if (!state.setlist.items.length) {
    renderSetlistPlanner('コピーする曲がありません');
    return;
  }
  try {
    await navigator.clipboard.writeText(text);
    renderSetlistPlanner('コピーしました');
  } catch (_) {
    renderSetlistPlanner('コピーに失敗しました');
  }
}
