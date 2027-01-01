import { $, fmtDate, youtubeVideoId } from '../utils.js';
import { readUrlState } from '../url-state.js';
import { icon } from '../icons.js';
import { _saveWatchEntryThrottled } from './watch-history.js';
import { _youtubeExternalUrl } from './share-url.js';
import { ctx } from './state.js';
import { _applyVol, _isResponsivePlaybackDisabled, _storedVol, _saveVol, _volIcon } from './helpers.js';
import { _setPlayerMode, hidePlayerPanel, showPlayerPanel } from './mode.js';
import { _loadYtApi, _onYtReady } from './youtube-api.js';
import { _svCurrentTime, _svUpdateUrl } from './share.js';
import { _svStopEndedWatch } from './queue.js';
import { openStreamViewer } from './viewer.js';
import { _ensureMusicBridge } from './music-bridge.js';

// ─── ミニプレイヤー 進捗バー ──────────────────────────────────────────────────

export function _miniStopProgress() {
  if (ctx.miniProgressInterval) { clearInterval(ctx.miniProgressInterval); ctx.miniProgressInterval = null; }
}

export function _miniStartProgress() {
  _miniStopProgress();
  ctx.miniProgressInterval = setInterval(() => {
    _syncMiniPos(); // ミニ化中の座標ずれを常時補正（非ミニ化時は no-op）
    if (!ctx.miniPlayer) return;
    try {
      const dur = ctx.miniPlayer.getDuration?.() || 0;
      const cur = ctx.miniPlayer.getCurrentTime?.() || 0;
      if (ctx.lastStream) _saveWatchEntryThrottled(ctx.lastStream, cur); // 視聴履歴
      const pct = dur > 0 ? Math.min((cur / dur) * 100, 100) : 0;
      const fill = $('#yt-mini-progress-fill');
      if (fill) fill.style.width = `${pct}%`;
      const st = ctx.miniPlayer.getPlayerState?.();
      const isPlaying = st === window.YT?.PlayerState?.PLAYING;
      const playBtn = $('#yt-mini-play');
      if (playBtn) playBtn.setAttribute('data-playing', isPlaying ? '1' : '0');
    } catch (_) {}
  }, 400);
}

export function _miniDestroyPlayer() {
  _miniStopProgress();
  if (ctx.miniPlayer) { try { ctx.miniPlayer.destroy(); } catch (_) {} ctx.miniPlayer = null; }
  const container = $('#yt-player-container');
  if (container) container.innerHTML = '';
}

// ─── ミニプレイヤー 復帰 ─────────────────────────────────────────────────────

export function _miniResumeAt() {
  if (ctx.miniPlayer?.getCurrentTime) {
    try { return ctx.miniPlayer.getCurrentTime(); } catch (_) {}
  }
  return Math.max(0, ctx.miniStartAt + (Date.now() - ctx.miniStartWallTime) / 1000);
}

export function _svIsDocked(viewer = $('#stream-viewer')) {
  return !!viewer && (
    viewer.classList.contains('sv-minified') ||
    viewer.classList.contains('sv-music-minified')
  );
}

// ─── ストリームビューワーのミニ化 ────────────────────────────────────────────
// iframe を作り直すと読み込み+バッファで数秒のラグが出るため、プレイヤーは
// 破棄せず CSS でミニパネルの動画エリア位置に固定表示する（全画面と同じ
// DOM 非移動テクニック）。音声・映像ともに一切途切れない。

/** ミニ化中の動画ラップをミニパネルの動画エリアに重ねる（座標同期） */
export function _syncMiniPos() {
  const viewer = $('#stream-viewer');
  if (!_svIsDocked(viewer)) return;
  const wrap = $('#sv-player-wrap');
  const target = viewer.classList.contains('sv-music-minified')
    ? document.querySelector('#music-bar .mbar-video-wrap')
    : document.querySelector('#yt-player-panel .yt-mini-video-wrap');
  if (!wrap || !target) return;
  const r = target.getBoundingClientRect();
  wrap.style.left = `${r.left}px`;
  wrap.style.top = `${r.top}px`;
  wrap.style.width = `${r.width}px`;
  wrap.style.height = `${r.height}px`;
}

/** ビューワー → ミニ化（プレイヤーをそのままミニ側コントロールに引き継ぐ） */
export function _svMinify() {
  const viewer = $('#stream-viewer');
  const stream = viewer?._currentStream;
  if (!viewer || !stream || !ctx.player) return false;
  initYouTubePlayer();
  const panel = $('#yt-player-panel');
  if (!panel) return false;

  ctx.lastStream = stream;
  try { ctx.miniStartAt = Math.floor(ctx.player.getCurrentTime?.() ?? 0); } catch (_) { ctx.miniStartAt = 0; }
  ctx.miniStartWallTime = Date.now();

  const titleEl = $('#yt-mini-title');
  if (titleEl) titleEl.textContent = stream.title || '';
  const hintEl = $('#yt-mini-hint');
  if (hintEl) hintEl.innerHTML = `${icon('chevronUp')} タップして配信ビューワーへ戻る`;
  panel.classList.add('has-stream');
  panel.hidden = false;

  // プレイヤーインスタンスごと引き継ぐ（iframe は DOM 移動しない＝リロードなし）
  ctx.miniPlayer = ctx.player;
  ctx.player = null;

  viewer.classList.add('sv-minified');
  document.body.classList.add('has-sv-mini');
  document.body.style.overflow = '';

  _setPlayerMode('mini');
  hidePlayerPanel();
  _svUpdateUrl();

  // タブ切替直後のリフローやアニメーションで座標がずれるため多段同期
  _syncMiniPos();
  requestAnimationFrame(_syncMiniPos);
  setTimeout(_syncMiniPos, 120);
  setTimeout(_syncMiniPos, 400);
  window.addEventListener('resize', _syncMiniPos);
  _miniStartProgress();
  try {
    const st = ctx.miniPlayer.getPlayerState?.();
    $('#yt-mini-play')?.setAttribute('data-playing', st === window.YT?.PlayerState?.PLAYING ? '1' : '0');
  } catch (_) {}
  _applyVol($('#yt-mini-vol-slider'), $('#yt-mini-vol-btn'), null, _storedVol());
  return true;
}

/** ミニ化 → ビューワー復帰（こちらもリロードなし） */
export function _svUnminify() {
  const viewer = $('#stream-viewer');
  if (!viewer?.classList.contains('sv-minified')) return false;
  window.removeEventListener('resize', _syncMiniPos);
  _miniStopProgress();
  viewer.classList.remove('sv-minified');
  document.body.classList.remove('has-sv-mini');
  const wrap = $('#sv-player-wrap');
  if (wrap) wrap.style.cssText = '';
  ctx.player = ctx.miniPlayer;
  ctx.miniPlayer = null;
  const panel = $('#yt-player-panel');
  if (panel) panel.hidden = true;
  showPlayerPanel();
  _svUpdateUrl();
  setTimeout(() => { $('#sv-close')?.focus({ preventScroll: true }); }, 50);
  return true;
}

export function _svRestoreFromMusicBar() {
  const viewer = $('#stream-viewer');
  if (!viewer?.classList.contains('sv-music-minified')) return false;
  window.removeEventListener('resize', _syncMiniPos);
  _miniStopProgress();
  viewer.classList.remove('sv-music-minified');
  document.body.classList.remove('has-sv-music');
  const wrap = $('#sv-player-wrap');
  if (wrap) wrap.style.cssText = '';
  ctx.player = ctx.miniPlayer;
  ctx.miniPlayer = null;
  showPlayerPanel();
  _svUpdateUrl();
  setTimeout(() => { $('#sv-close')?.focus({ preventScroll: true }); }, 50);
  return true;
}

export function _svDiscardMusicBar() {
  const viewer = $('#stream-viewer');
  if (!viewer?.classList.contains('sv-music-minified')) return false;
  window.removeEventListener('resize', _syncMiniPos);
  _miniStopProgress();
  _svStopEndedWatch();
  ++ctx.gen;
  viewer.classList.remove('sv-music-minified');
  document.body.classList.remove('has-sv-music');
  viewer.hidden = true;
  viewer._currentStream = null;
  const wrap = $('#sv-player-wrap');
  if (wrap) { wrap.style.cssText = ''; wrap.innerHTML = ''; }
  _miniDestroyPlayer();
  ctx.lastStream = null;
  _setPlayerMode('idle');
  _svUpdateUrl();
  return true;
}

/** ビューワー → 音楽プレイヤーバーへ移動（現在位置を引き継ぐ） */
export function _svMoveToMusicBar() {
  const viewer = $('#stream-viewer');
  const stream = viewer?._currentStream;
  if (!viewer || viewer.hidden || !stream?.url) return;
  const t = _svCurrentTime(readUrlState().t);
  const musicTrack = {
    ...stream,
    title: stream.title || (stream.isMv ? '動画' : '歌枠'),
    type: stream.isMv ? (stream.type || 'original') : 'stream',
    sub: stream.isMv
      ? (stream.originalArtist || stream.character || stream.sub || '')
      : `${fmtDate(stream.date)} 第${stream.index}枠`,
    _stream: stream,
  };

  if (!ctx.player) {
    // YT API ready 前に移譲すると、ビューワー側の待機中コールバックも後で走って
    // プレイヤーが二重生成されるため、待機を無効化しビューワーを閉じてから
    // 生成権を音楽バーへ渡す
    ++ctx.gen;
    _svStopEndedWatch();
    // 全画面はプレイヤー生成前でも入れるため、全画面状態も併せて解除する
    ctx.fullscreen = false;
    viewer.classList.remove('sv-fullscreen');
    document.body.classList.remove('has-sv-fullscreen');
    $('#sv-fullscreen-btn')?.setAttribute('aria-pressed', 'false');
    viewer.hidden = true;
    viewer._currentStream = null;
    const wrap = $('#sv-player-wrap');
    if (wrap) wrap.innerHTML = '';
    document.body.style.overflow = '';
    ctx.lastStream = null;
    _setPlayerMode('idle');
    ctx.shellDeps.setSidebarHidden(false);
    hidePlayerPanel();
    _svUpdateUrl();
    // ビューワーを閉じた後に再生要求が消えないよう、bridge の登録完了を待ってから移譲する
    _ensureMusicBridge().then(b => b?.playVideo?.(musicTrack, t));
    return;
  }

  try { ctx.miniStartAt = Math.floor(ctx.player.getCurrentTime?.() ?? t); } catch (_) { ctx.miniStartAt = t; }
  ctx.miniStartWallTime = Date.now();
  ctx.miniPlayer = ctx.player;
  ctx.player = null;
  ctx.lastStream = null;
  ctx.fullscreen = false;
  viewer.classList.remove('sv-fullscreen', 'sv-minified');
  _setPlayerMode('music-bar');
  viewer.classList.add('sv-music-minified');
  document.body.classList.remove('has-sv-fullscreen', 'has-sv-mini');
  document.body.classList.add('has-sv-music');
  document.body.style.overflow = '';
  viewer.hidden = false;

  const panel = $('#yt-player-panel');
  if (panel) panel.hidden = true;
  hidePlayerPanel();
  _svUpdateUrl();
  _syncMiniPos();
  requestAnimationFrame(_syncMiniPos);
  setTimeout(_syncMiniPos, 120);
  setTimeout(_syncMiniPos, 400);
  window.addEventListener('resize', _syncMiniPos);
  _miniStartProgress();

  ctx.musicBridge?.adoptExternalPlayer?.(musicTrack, ctx.miniPlayer, {
    restore: _svRestoreFromMusicBar,
    close: _svDiscardMusicBar,
  });
  _syncMiniPos();
  requestAnimationFrame(_syncMiniPos);
  setTimeout(_syncMiniPos, 120);
  setTimeout(_syncMiniPos, 400);
}

/** ミニ化状態を完全破棄（別動画を開く・ミニを閉じる時） */
export function _svDiscardMini() {
  const viewer = $('#stream-viewer');
  if (viewer?.classList.contains('sv-music-minified')) return _svDiscardMusicBar();
  if (!viewer?.classList.contains('sv-minified')) return false;
  window.removeEventListener('resize', _syncMiniPos);
  _svStopEndedWatch();
  ++ctx.gen;
  viewer.classList.remove('sv-minified');
  document.body.classList.remove('has-sv-mini');
  viewer.hidden = true;
  viewer._currentStream = null;
  const wrap = $('#sv-player-wrap');
  if (wrap) { wrap.style.cssText = ''; wrap.innerHTML = ''; }
  _miniDestroyPlayer();
  const panel = $('#yt-player-panel');
  if (panel) panel.hidden = true;
  ctx.lastStream = null;
  _setPlayerMode('idle');
  ctx.shellDeps.setSidebarHidden(false);
  _svUpdateUrl();
  return true;
}
export function playYouTubeInline(url, startAt = 0, streamTitle = '') {
  const id = youtubeVideoId(url);
  if (!id) return;
  if (_isResponsivePlaybackDisabled()) {
    window.open(_youtubeExternalUrl(url, startAt), '_blank', 'noopener');
    return;
  }

  // 埋め込みモードでビューワーが開いていたら、ミニプレイヤーへの引き継ぎなしで閉じる
  {
    const svViewer = $('#stream-viewer');
    if (svViewer && !svViewer.hidden && !ctx.fullscreen) {
      if (_svIsDocked(svViewer)) {
        _svDiscardMini();
      } else {
        ++ctx.gen;
        svViewer.hidden = true;
        svViewer._currentStream = null;
        ctx.player = null;
        const wrap = $('#sv-player-wrap');
        if (wrap) wrap.innerHTML = '';
        document.body.style.overflow = '';
        ctx.lastStream = null;
        ctx.pendingTabOptions = {};
        _setPlayerMode('idle');
        hidePlayerPanel();
        _svUpdateUrl();
      }
    }
  }

  _loadYtApi();
  initYouTubePlayer();
  const container = $('#yt-player-container');
  const panel = $('#yt-player-panel');
  if (!container || !panel) return;

  // 前のミニプレイヤーを破棄
  _miniDestroyPlayer();

  // UI 更新
  const titleEl = $('#yt-mini-title');
  if (titleEl) titleEl.textContent = streamTitle || 'インライン再生';
  const hintEl = $('#yt-mini-hint');
  if (hintEl) hintEl.innerHTML = ctx.lastStream ? `${icon('chevronUp')} タップして配信ビューワーへ戻る` : '';
  panel.classList.toggle('has-stream', !!ctx.lastStream);
  panel.hidden = false;
  _setPlayerMode('mini');

  // YT.Player を生成（API 準備完了後）
  _onYtReady(() => {
    const playerDiv = document.createElement('div');
    container.appendChild(playerDiv);
    try {
      ctx.miniPlayer = new window.YT.Player(playerDiv, {
        videoId: id,
        width: '100%',
        height: '100%',
        playerVars: {
          autoplay: 1,
          playsinline: 1,
          rel: 0,
          controls: 0,
          disablekb: 1,
          modestbranding: 1,
          ...(startAt > 0 ? { start: Math.floor(startAt) } : {}),
        },
        events: {
          onReady: (event) => {
            const v = _storedVol();
            try { event.target.setVolume(v); } catch (_) {}
            _applyVol($('#yt-mini-vol-slider'), $('#yt-mini-vol-btn'), null, v);
            if (startAt > 5) { try { event.target.seekTo(startAt, true); } catch (_) {} }
            _miniStartProgress();
          },
          onStateChange: (event) => {
            const isPlaying = event.data === window.YT.PlayerState.PLAYING;
            const playBtn = $('#yt-mini-play');
            if (playBtn) playBtn.setAttribute('data-playing', isPlaying ? '1' : '0');
          },
        },
      });
    } catch (_) {
      // フォールバック: iframe
      const startParam = startAt > 0 ? `&start=${Math.floor(startAt)}` : '';
      container.innerHTML = `<iframe src="https://www.youtube.com/embed/${id}?autoplay=1&playsinline=1${startParam}" frameborder="0" allowfullscreen allow="autoplay; encrypted-media; picture-in-picture"></iframe>`;
    }
  });
}

export function initYouTubePlayer() {
  if ($('#yt-player-panel')) return;
  const panel = document.createElement('div');
  panel.id = 'yt-player-panel';
  panel.hidden = true;
  panel.innerHTML = `
    <div class="yt-mini-video-wrap">
      <div id="yt-player-container"></div>
    </div>
    <div class="yt-mini-progress-wrap">
      <div class="yt-mini-progress-bar" id="yt-mini-progress-bar" title="クリックでシーク">
        <div class="yt-mini-progress-fill" id="yt-mini-progress-fill"></div>
      </div>
    </div>
    <div class="yt-mini-bar">
      <button class="yt-mini-play-btn" id="yt-mini-play" type="button" data-playing="0" aria-label="再生/停止">${icon('play')}<span class="play-pause-icon">${icon('pause')}</span></button>
      <button class="yt-mini-info yt-mini-restore" id="yt-mini-restore" type="button" aria-label="配信ビューワーへ戻る">
        <span class="yt-mini-stream-title" id="yt-mini-title">インライン再生</span>
        <span class="yt-mini-hint" id="yt-mini-hint"></span>
      </button>
      <div class="yt-mini-vol-wrap">
        <button class="vol-btn" id="yt-mini-vol-btn" type="button" aria-label="音量">${icon('volume')}</button>
        <input class="vol-slider" id="yt-mini-vol-slider" type="range" min="0" max="100" value="100" aria-label="音量">
      </div>
      <button id="yt-player-close" type="button" class="yt-mini-close-btn" aria-label="閉じる">${icon('close')}</button>
    </div>
  `;
  document.body.appendChild(panel);

  // 閉じる
  $('#yt-player-close').addEventListener('click', () => {
    panel.hidden = true;
    if (_svDiscardMini()) return;
    _miniDestroyPlayer();
    ctx.lastStream = null;
    _setPlayerMode('idle');
  });

  // 再生 / 停止トグル
  $('#yt-mini-play').addEventListener('click', () => {
    if (!ctx.miniPlayer) return;
    try {
      const st = ctx.miniPlayer.getPlayerState?.();
      if (st === window.YT?.PlayerState?.PLAYING) { ctx.miniPlayer.pauseVideo(); }
      else { ctx.miniPlayer.playVideo(); }
    } catch (_) {}
  });

  // タイトルバークリック → 配信ビューワーへ戻る
  $('#yt-mini-restore').addEventListener('click', () => {
    if (_svUnminify()) return; // ミニ化中 → そのまま復帰（リロードなし）
    if (!ctx.lastStream) return;
    openStreamViewer(ctx.lastStream, _miniResumeAt());
  });

  // プログレスバークリック → シーク
  $('#yt-mini-progress-bar').addEventListener('click', (e) => {
    if (!ctx.miniPlayer) return;
    const bar = e.currentTarget;
    const rect = bar.getBoundingClientRect();
    const pct = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    try {
      const dur = ctx.miniPlayer.getDuration?.() || 0;
      if (dur > 0) ctx.miniPlayer.seekTo(pct * dur, true);
    } catch (_) {}
  });

  // 音量
  const miniVolSlider = $('#yt-mini-vol-slider');
  const miniVolBtn    = $('#yt-mini-vol-btn');
  if (miniVolSlider) {
    const v0 = _storedVol();
    miniVolSlider.value = v0;
    miniVolSlider.style.setProperty('--pct', `${v0}%`);
    if (miniVolBtn) miniVolBtn.innerHTML = _volIcon(v0);
    miniVolSlider.addEventListener('input', e => {
      const v = parseInt(e.target.value);
      e.target.style.setProperty('--pct', `${v}%`);
      _saveVol(v);
      if (miniVolBtn) miniVolBtn.innerHTML = _volIcon(v);
      if (ctx.miniPlayer) try { ctx.miniPlayer.setVolume(v); } catch (_) {}
    });
  }
  if (miniVolBtn) {
    let _preMute = 80;
    miniVolBtn.addEventListener('click', () => {
      if (!miniVolSlider) return;
      const cur = parseInt(miniVolSlider.value);
      const newV = cur > 0 ? 0 : (_preMute || 80);
      if (cur > 0) _preMute = cur;
      _applyVol(miniVolSlider, miniVolBtn, ctx.miniPlayer, newV);
    });
  }
}
