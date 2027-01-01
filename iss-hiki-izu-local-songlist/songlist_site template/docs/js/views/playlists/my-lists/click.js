import { $, streamKey } from '../../../utils.js';
import { icon } from '../../../icons.js';
import { openStreamViewer } from '../../../player/stream-player.js';
import { getMusicVideos } from '../music-library.js';
import { createPlaylist, deletePlaylist, getPlaylists, removeStreamFromPlaylist, savePlaylists } from './data.js';
import { _openYouTubePlaylist, _playlistVideoIds } from './cards.js';
import { _playMyListFromRow } from './queue.js';
import { ctx } from './state.js';

/* ── クリックハンドラ ──────────────────────────────────────────────────── */

export function handleMyListsClick(e, allStreams) {
  // 新規作成
  if (e.target.closest('#pl-new-btn')) {
    _promptCreate();
    return;
  }
  // プレイリスト共有リンクをコピー
  const shareBtn = e.target.closest('[data-pl-share]');
  if (shareBtn) {
    const pl = getPlaylists().find(p => p.id === shareBtn.dataset.plShare);
    if (!pl) return;
    const payload = JSON.stringify({ n: pl.name, s: pl.streams });
    const b64 = btoa(String.fromCharCode(...new TextEncoder().encode(payload)))
      .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    const url = `${location.origin}${location.pathname}?pl=${b64}`;
    const done = (ok) => {
      shareBtn.innerHTML = ok ? `${icon('check')} コピーしました` : 'コピーできません';
      setTimeout(() => { shareBtn.innerHTML = `${icon('link')} リンクを共有`; }, 1600);
    };
    navigator.clipboard?.writeText(url).then(() => done(true)).catch(() => {
      try {
        const ta = document.createElement('textarea');
        ta.value = url;
        ta.style.cssText = 'position:fixed;opacity:0;';
        document.body.appendChild(ta);
        ta.select();
        const ok = document.execCommand('copy');
        ta.remove();
        done(ok);
      } catch (_) { done(false); }
    });
    return;
  }
  // プレイリスト削除
  const delBtn = e.target.closest('[data-pl-del]');
  if (delBtn) {
    const id = delBtn.dataset.plDel;
    const pl = getPlaylists().find(p => p.id === id);
    if (pl && confirm(`「${pl.name}」を削除しますか？`)) {
      deletePlaylist(id);
      ctx.rerender();
    }
    return;
  }
  // 配信削除
  const rmBtn = e.target.closest('[data-pl-rm-stream]');
  if (rmBtn) {
    const [plId, skey] = rmBtn.dataset.plRmStream.split('|:|');
    removeStreamFromPlaylist(plId, skey);
    ctx.rerender();
    return;
  }
  // 再生（プレイリスト内の配信）→ マイリストをキューとしてビューワーで再生
  const playBtn = e.target.closest('[data-pl-play-stream]');
  if (playBtn) {
    const row = playBtn.closest('.pl-stream-row');
    if (row && _playMyListFromRow(row, allStreams)) return;
    const skey = playBtn.dataset.plPlayStream;
    const found = allStreams.find(s => streamKey(s) === skey);
    if (found?.url) openStreamViewer(found);
    return;
  }
  // 再生（プレイリスト内の音楽動画）→ 同上
  const playMvBtn = e.target.closest('[data-play-music-pl]');
  if (playMvBtn) {
    const row = playMvBtn.closest('.pl-stream-row');
    if (row && _playMyListFromRow(row, allStreams)) return;
    const musicVideos = getMusicVideos();
    if (musicVideos.length) {
      const idx = Number(playMvBtn.dataset.playMusicPl);
      import('../../../music-player.js').then(m => m.playMusicQueue(musicVideos, idx));
    }
    return;
  }
  // プレイリスト名変更
  const nameEl = e.target.closest('[data-pl-rename]');
  if (nameEl) {
    const id = nameEl.dataset.plRename;
    const pl = getPlaylists().find(p => p.id === id);
    if (!pl) return;
    const newName = prompt('プレイリスト名', pl.name)?.trim();
    if (newName) {
      const lists = getPlaylists();
      const target = lists.find(p => p.id === id);
      if (target) { target.name = newName; savePlaylists(lists); ctx.rerender(); }
    }
    return;
  }

  // YouTubeで連続再生
  const ytShareBtn = e.target.closest('[data-pl-yt-share]');
  if (ytShareBtn) {
    const plId = ytShareBtn.dataset.plYtShare;
    const pl = getPlaylists().find(p => p.id === plId);
    if (!pl) return;
    _openYouTubePlaylist(_playlistVideoIds(pl, allStreams));
    return;
  }
}

export function _promptCreate() {
  const name = prompt('プレイリスト名を入力してください')?.trim();
  if (!name) return;
  createPlaylist(name);
  ctx.rerender();
}
