import { $, youtubeVideoId } from '../utils.js';
import { readUrlState, writeUrlState } from '../url-state.js';
import { state } from '../store.js';
import { ctx } from './state.js';
import { openStreamViewer } from './viewer.js';

const _sharedPlParam = new URLSearchParams(location.search).get('pl');

/** URL の ?pl= から共有プレイリストを取り込む */
export async function _maybeImportSharedPlaylist() {
  if (!_sharedPlParam) return;
  let payload = null;
  try {
    const b64 = _sharedPlParam.replace(/-/g, '+').replace(/_/g, '/');
    const bytes = Uint8Array.from(atob(b64), c => c.charCodeAt(0));
    payload = JSON.parse(new TextDecoder().decode(bytes));
  } catch (_) { return; }
  if (!payload || typeof payload.n !== 'string' || !Array.isArray(payload.s)) return;
  const name = payload.n.slice(0, 60) || '共有プレイリスト';
  const items = payload.s.filter(k => typeof k === 'string' && k.length < 100).slice(0, 300);
  if (!items.length) return;
  if (!confirm(`共有されたプレイリスト「${name}」（${items.length}件）を取り込みますか？`)) {
    writeUrlState({}, { replace: true }); // pl パラメータを除去
    return;
  }
  try {
    const m = await import('../views/playlists.js');
    const pl = m.createPlaylist(name);
    for (const k of items) m.addStreamToPlaylist(pl.id, k);
    writeUrlState({ tab: 'playlists' }, { replace: true });
    ctx.shellDeps.activateTab('playlists', { updateUrl: false });
  } catch (_) {}
}

/** URL の ?v= から配信/MV を探して開く（初回ロード時のディープリンク） */
export async function _maybeOpenSharedVideo() {
  const url = readUrlState();
  if (!url.v) return false;
  const v = url.v;
  const t = url.t;

  // 配信データから探す（全チャンネル横断）
  try { await ctx.shellDeps.ensureFullData(); } catch (_) {}
  const dsets = [];
  if (state.channelData?.combined) dsets.push(state.channelData.combined);
  Object.values(state.channelData?.channels || {}).forEach(d => { if (d) dsets.push(d); });
  for (const ds of dsets) {
    const found = (ds.streams || []).find(s => youtubeVideoId(s.url) === v);
    if (found) { openStreamViewer(found, t); return true; }
  }

  // MV（music.json）から探す
  try {
    const res = await fetch('data/music.json');
    const music = await res.json();
    const mv = (music?.videos || []).find(m => youtubeVideoId(m.url) === v);
    if (mv) { openStreamViewer({ url: mv.url, title: mv.title, isMv: true }, t); return true; }
  } catch (_) {}

  // データに無い動画でも MV モードで再生
  openStreamViewer({ url: `https://www.youtube.com/watch?v=${v}`, title: '', isMv: true }, t);
  return true;
}
