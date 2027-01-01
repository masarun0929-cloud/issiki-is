import { $, escapeHtml, youtubeVideoId, youtubeThumb } from '../utils.js';
import { closeStreamMiniPlayer } from '../player/stream-player.js';
import { apiLoader } from './yt.js';
import { _onYtReady } from './yt.js';
import { _detachExternal, _player, _showBar, _startProg, _stopProg, _syncPlayButton, _updateBarInfo } from './bar.js';
import { ctx, LS_SHUFFLE_KEY } from './state.js';

/* ── 公開 API ─────────────────────────────────────────────────────────────── */

export function playMusicQueue(videos, startIdx = 0, options = {}) {
  if (!videos?.length) return;
  // バー再生を始めるので、表示中の配信ミニプレイヤーは閉じる（二重表示防止）
  try { closeStreamMiniPlayer(); } catch (_) {}
  ctx.queue = videos.slice();
  ctx.qIdx  = Math.max(0, Math.min(startIdx, ctx.queue.length - 1));
  if (options.shuffle != null) {
    ctx.shuffle = !!options.shuffle;
    try { localStorage.setItem(LS_SHUFFLE_KEY, ctx.shuffle ? '1' : '0'); } catch (_) {}
  }
  _loadTrack(ctx.qIdx);
}

export function playNext() {
  if (!ctx.queue.length) return;
  if (ctx.shuffle && ctx.queue.length > 1) {
    // シャッフル: 現在曲以外からランダムに選ぶ
    let next = ctx.qIdx;
    while (next === ctx.qIdx) next = Math.floor(Math.random() * ctx.queue.length);
    ctx.qIdx = next;
  } else {
    ctx.qIdx = (ctx.qIdx + 1) % ctx.queue.length;
  }
  _loadTrack(ctx.qIdx);
}

export function playPrev() {
  if (!ctx.queue.length) return;
  ctx.qIdx = (ctx.qIdx - 1 + ctx.queue.length) % ctx.queue.length;
  _loadTrack(ctx.qIdx);
}

export function closeMusicPlayer() {
  const bar = $('#music-bar');
  if (!bar) return;
  bar.hidden = true;
  document.body.classList.remove('has-music-bar');
  _stopProg();
  if (ctx.external?.close) {
    const close = ctx.external.close;
    _detachExternal();
    try { close(); } catch (_) {}
  }
  if (ctx.ytPlayer) { try { ctx.ytPlayer.destroy(); } catch (_) {} ctx.ytPlayer = null; }
  ctx.queue = []; ctx.qIdx = -1;
  const wrap = $('#mbar-video-wrap');
  if (wrap) wrap.innerHTML = '';
}

/** 外部から一時停止（ストリームビューワー起動時など） */
export function pauseMusicPlayer() {
  const player = _player();
  if (player) { try { player.pauseVideo(); } catch (_) {} }
}

/** 動画ビューワーへ引き継ぐ際にプレイヤーだけ破棄する。
 *  同じ動画を 2 つの YT プレイヤーが持つと、片方を destroy した時に
 *  もう片方の再生セッションまで壊れる（BUFFERING のまま固まる）ため、
 *  ビューワーの再生が始まる前にバー側のプレイヤーを必ず手放す。
 *  バー・キューは維持し、再生ボタンでプレイヤーを再生成できる。 */
export function releaseMusicPlayerVideo(options = {}) {
  _stopProg();
  if (ctx.external) {
    const close = ctx.external.close;
    _detachExternal();
    if (options.closeExternal !== false && close) {
      try { close(); } catch (_) {}
    }
  }
  if (ctx.ytPlayer) { try { ctx.ytPlayer.destroy(); } catch (_) {} ctx.ytPlayer = null; }
  const wrap = $('#mbar-video-wrap');
  if (wrap) {
    wrap.innerHTML = '';
    const video = ctx.queue[ctx.qIdx];
    const id = video ? youtubeVideoId(video.url) : '';
    if (id) {
      wrap.innerHTML = `<img src="${escapeHtml(youtubeThumb(id))}" alt="" style="width:100%;height:100%;object-fit:cover;">`;
    }
  }
  $('#mbar-play')?.setAttribute('data-playing', '0');
  if (options.hideBar) {
    const bar = $('#music-bar');
    if (bar) bar.hidden = true;
    document.body.classList.remove('has-music-bar');
  }
}

export function isMusicBarVisible() {
  return !$('#music-bar')?.hidden;
}

/** 任意の動画を音楽バーで再生する（ビューワー → バー引き継ぎ用）。
 *  既存キューに同じ動画があればキュー位置を維持して再生し、
 *  なければ単独キューとして再生する。 */
export function playMusicBarVideo(video, startAt = 0) {
  if (!video?.url) return;
  const idx = ctx.queue.findIndex(v => v.url === video.url);
  if (idx >= 0) {
    ctx.qIdx = idx;
    _loadTrack(idx, startAt);
    return;
  }
  ctx.queue = [video];
  ctx.qIdx = 0;
  _loadTrack(0, startAt);
}

export function adoptExternalPlayer(video, player, callbacks = {}) {
  if (!video?.url || !player) return;
  _stopProg();
  if (ctx.ytPlayer) { try { ctx.ytPlayer.destroy(); } catch (_) {} ctx.ytPlayer = null; }
  ctx.external = {
    player,
    restore: callbacks.restore,
    close: callbacks.close,
  };
  const idx = ctx.queue.findIndex(v => v.url === video.url);
  if (idx >= 0) {
    ctx.qIdx = idx;
    ctx.queue[ctx.qIdx] = { ...ctx.queue[ctx.qIdx], ...video };
  } else {
    ctx.queue = [video];
    ctx.qIdx = 0;
  }
  _updateBarInfo(ctx.queue[ctx.qIdx]);
  _showBar();
  _startProg();
  _syncPlayButton();
}

export function takeOverMusicPlayerVideo(url) {
  if (!ctx.ytPlayer || ctx.external) return null;
  const video = ctx.queue[ctx.qIdx];
  if (!video?.url || youtubeVideoId(video.url) !== youtubeVideoId(url)) return null;
  let currentTime = 0;
  try { currentTime = ctx.ytPlayer.getCurrentTime?.() || 0; } catch (_) {}
  let iframe = null;
  try { iframe = ctx.ytPlayer.getIframe?.() || null; } catch (_) {}
  const player = ctx.ytPlayer;
  ctx.ytPlayer = null;
  _stopProg();
  const bar = $('#music-bar');
  if (bar) bar.hidden = true;
  document.body.classList.remove('has-music-bar');
  $('#mbar-play')?.setAttribute('data-playing', '0');
  return { player, iframe, video, currentTime };
}

export function restoreExternalPlayer() {
  if (!ctx.external?.restore) return false;
  const restore = ctx.external.restore;
  _detachExternal();
  _stopProg();
  const bar = $('#music-bar');
  if (bar) bar.hidden = true;
  document.body.classList.remove('has-music-bar');
  $('#mbar-play')?.setAttribute('data-playing', '0');
  try { restore(); } catch (_) {}
  return true;
}

/* ── 内部: トラック読み込み ─────────────────────────────────────────────── */

export function _loadTrack(idx, startAt = 0) {
  const video = ctx.queue[idx];
  if (!video) return;
  if (ctx.external?.close) {
    const close = ctx.external.close;
    _detachExternal();
    try { close(); } catch (_) {}
  } else {
    _detachExternal();
  }

  _updateBarInfo(video);
  _showBar();

  const id = youtubeVideoId(video.url);
  if (!id) return;

  if (apiLoader) apiLoader();

  const startSec = Math.max(0, Math.floor(startAt));

  _onYtReady(() => {
    const wrap = $('#mbar-video-wrap');
    if (!wrap) return;

    if (ctx.ytPlayer) {
      try { ctx.ytPlayer.loadVideoById({ videoId: id, startSeconds: startSec }); return; } catch (_) {}
    }

    // 新規プレイヤー生成
    wrap.innerHTML = '';
    const div = document.createElement('div');
    wrap.appendChild(div);
    try {
      ctx.ytPlayer = new window.YT.Player(div, {
        videoId: id,
        width: '100%',
        height: '100%',
        playerVars: { autoplay: 1, playsinline: 1, rel: 0, controls: 0, disablekb: 1, modestbranding: 1, ...(startSec > 1 ? { start: startSec } : {}) },
        events: {
          onReady: ev => {
            const v = _storedVol();
            try { ev.target.setVolume(v); } catch (_) {}
            const s = $('#mbar-vol-slider');
            if (s) { s.value = v; s.style.setProperty('--pct', `${v}%`); }
            const b = $('#mbar-vol-btn');
            if (b) b.innerHTML = _volIcon(v);
            _startProg();
          },
          onStateChange: (ev) => {
            const pl = ev.data === window.YT?.PlayerState?.PLAYING;
            const btn = $('#mbar-play');
            if (btn) btn.setAttribute('data-playing', pl ? '1' : '0');
            if (pl) _startProg();
            if (ev.data === window.YT?.PlayerState?.ENDED && !ctx.seenEnded) {
              ctx.seenEnded = true;
              _handleEnded();
            }
          },
        },
      });
    } catch (_) {}
  });
}

export function _togglePlay() {
  const player = _player();
  if (!player) {
    // ビューワー引き継ぎでプレイヤー解放済み → 現在の曲から再生成
    if (ctx.qIdx >= 0 && ctx.queue.length) _loadTrack(ctx.qIdx);
    return;
  }
  try {
    const st = player.getPlayerState?.();
    if (st === window.YT?.PlayerState?.PLAYING) player.pauseVideo();
    else player.playVideo();
  } catch (_) {}
}

export function _handleEnded() {
  const player = _player();
  if (ctx.repeatOne && player) {
    try { player.seekTo(0, true); player.playVideo(); } catch (_) {}
    return;
  }
  // シャッフル ON 時は終端の概念がないので repeatAll の影響なし
  if (ctx.shuffle && ctx.queue.length > 1) {
    playNext();
    return;
  }
  const isLast = ctx.qIdx >= ctx.queue.length - 1;
  if (ctx.continuous && ctx.queue.length > 1) {
    if (isLast) {
      // キューの末尾
      if (ctx.repeatAll) {
        // 先頭に戻って再生
        ctx.qIdx = 0;
        _loadTrack(ctx.qIdx);
      } else {
        // 停止
        $('#mbar-play')?.setAttribute('data-playing', '0');
      }
    } else {
      playNext();
    }
  } else {
    $('#mbar-play')?.setAttribute('data-playing', '0');
  }
}
