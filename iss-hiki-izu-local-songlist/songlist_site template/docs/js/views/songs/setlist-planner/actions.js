import { state } from '../../../store.js';
import { $ } from '../../../utils.js';
import { copySetlistShareUrl, saveSetlist } from './storage.js';
import { renderSetlistPlanner, say } from './render.js';
import { copySetlist } from './copy.js';
import { ctx } from './state.js';

export function songByKey(key) {
  return (state.data.songs || []).find(song => song.key === key) || null;
}

/* ── アイテム操作 ──────────────────────────────────────────────────────── */

export function addToSetlist(song) {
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
export function added() {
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
export function showRow(row) {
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

export function hydrateSetlistItem(item) {
  if (item.custom) return item;
  const song = songByKey(item.key);
  return song ? { ...item, ...song } : item;
}

export function handleSetlistAction(action) {
  const act = action.dataset.setlistAction;
  if (act === 'add' || act === 'todays-song-add') {
    const key = action.dataset.songkey;
    if (ctx.lastAdd.key === key && Date.now() - ctx.lastAdd.at < 700) return;
    ctx.lastAdd = { key, at: Date.now() };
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
    ctx.obs?.soon(item.obsId);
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
export function moveItem(from, to) {
  const items = state.setlist.items;
  if (from < 0 || to < 0 || to >= items.length) return false;
  items.splice(to, 0, items.splice(from, 1)[0]);
  saveSetlist();
  renderSetlistPlanner();
  return true;
}

export function addRandomToSetlist() {
  const existing = new Set(state.setlist.items.map(item => item.key));
  const pool = (ctx.getCandidatePool() || [])
    .filter(song => song.key && !existing.has(song.key));
  if (!pool.length) {
    renderSetlistPlanner('追加できる候補がありません');
    return;
  }
  const pick = pool[Math.floor(Math.random() * pool.length)];
  addToSetlist(pick);
}

export function setlistItems() {
  return state.setlist.items.map(hydrateSetlistItem);
}
