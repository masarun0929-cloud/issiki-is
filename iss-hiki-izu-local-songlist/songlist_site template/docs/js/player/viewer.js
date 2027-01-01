import { $, escapeHtml, fmtDate, youtubeVideoId } from '../utils.js';
import { icon } from '../icons.js';
import { _parseTs } from './timestamps/parser.js';
import { state } from '../store.js';
import { _youtubeExternalUrl } from './share-url.js';
import { ctx } from './state.js';
import { _applyVol, _isResponsivePlaybackDisabled, _storedVol, _saveVol, _volIcon, _svIsDocked } from './helpers.js';
import { _miniDestroyPlayer, _svDiscardMini, _svMinify, _svMoveToMusicBar, _svRestoreFromMusicBar, _svUnminify, playYouTubeInline } from './mini-player.js';
import { _setPlayerMode, enterStreamFullscreen, hidePlayerPanel, showPlayerPanel } from './mode.js';
import { _loadYtApi, _onYtReady } from './youtube-api.js';
import { _svOpenShareModal, _svUpdateUrl } from './share.js';
import { _svLoadCommunityTs, _svLoadTs, _svRefreshSetlist, _svSaveTs, _svShowBulkProposeModal, _svShowProposeModal } from './community-ts.js';
import { _svHandleEnded, _svStartEndedWatch, _svStopEndedWatch } from './queue.js';
import { _svApplySetlistCollapsed, _svIsVerticalStream, _svRenderBelowPlayer, _svRenderBelowPlayerMv, _svSetSetlistCollapsed, _svUpdatePlayToggle } from './below-player.js';

export function initStreamViewer() {
  if ($('#stream-viewer')) return;
  const panel = $('#panel-player');
  if (!panel) return;
  const el = document.createElement('div');
  el.id = 'stream-viewer';
  el.hidden = true;
  el.setAttribute('aria-label', '配信プレイヤー');
  el.innerHTML = `
    <div class="sv-container">
      <div class="sv-header">
        <button class="sv-close-btn" id="sv-close" type="button" data-tooltip="ミニプレイヤーで再生を続けながら戻ります（Esc）">
          ${icon('arrowLeft')} <span class="sv-close-label">戻る</span><span class="sv-esc-hint">Esc</span>
        </button>
        <div class="sv-title-area">
          <nav class="sv-breadcrumb" aria-label="現在地">
            <button class="sv-bc-btn" type="button" data-bc-tab="dashboard">ホーム</button>
            <span class="sv-bc-sep" aria-hidden="true">/</span>
            <button class="sv-bc-btn" type="button" data-bc-tab="timeline">タイムライン</button>
            <span class="sv-bc-sep" aria-hidden="true">/</span>
            <span class="sv-bc-current" id="sv-bc-title"></span>
          </nav>
          <div class="sv-stream-meta" id="sv-stream-meta"></div>
        </div>
        <button class="sv-fullscreen-btn" id="sv-fullscreen-btn" type="button"
          data-tooltip="大画面で再生" aria-label="大画面で再生" aria-pressed="false">${icon('external')}</button>
        <div class="sv-volume-wrap">
          <button class="vol-btn" id="sv-vol-btn" type="button" aria-label="音量">${icon('volume')}</button>
          <input class="vol-slider" id="sv-vol-slider" type="range" min="0" max="100" value="100" aria-label="音量">
        </div>
        <button class="sv-music-btn" id="sv-music-btn" type="button" data-tooltip="現在位置から音楽プレイヤーで聴く">
          <span class="sv-music-icon">${icon('music')}</span><span class="sv-music-label">音楽プレイヤーで聴く</span>
        </button>
        <button class="sv-share-btn" id="sv-share-btn" type="button" data-tooltip="この動画の共有リンクをコピー">
          <span class="sv-share-icon">${icon('link')}</span><span class="sv-share-label">共有</span>
        </button>
        <a class="sv-yt-link" id="sv-yt-link" href="#" target="_blank" rel="noopener" data-tooltip="YouTubeで開く">
          <span class="sv-yt-icon">${icon('external')}</span><span class="sv-yt-label">YouTubeで開く</span>
        </a>
      </div>
      <div class="sv-body">
        <div class="sv-player-section">
          <div class="sv-player-wrap" id="sv-player-wrap">
            <div class="sv-player-loading">読み込み中…</div>
          </div>
          <div class="sv-below-player" id="sv-below-player"></div>
        </div>
        <div class="sv-panel">
          <div class="sv-panel-head">
            <span>セットリスト</span>
            <div class="sv-panel-head-right">
              <button class="sv-setlist-toggle" id="sv-setlist-toggle" type="button" aria-expanded="true">畳む</button>
              <button class="sv-import-toggle" id="sv-import-toggle" type="button">一括入力</button>
              <button class="sv-cts-bulk-btn" id="sv-cts-bulk-btn" type="button" hidden>セトリ登録</button>
              <span class="sv-song-count" id="sv-song-count"></span>
            </div>
          </div>
          <div class="sv-import-area" id="sv-import-area" hidden>
            <p class="sv-import-desc">タイムスタンプを1行に1つ入力（上から順に曲へ割り当て）</p>
            <textarea class="sv-import-input" id="sv-import-input" rows="6"
              placeholder="例:&#10;15:59&#10;21:12&#10;25:57&#10;1:08:13"></textarea>
            <div class="sv-import-btns">
              <button class="sv-import-apply" id="sv-import-apply" type="button">適用</button>
              <button class="sv-import-cancel" id="sv-import-cancel" type="button">キャンセル</button>
            </div>
          </div>
      <div class="sv-panel-hint">${icon('time')} で現在時刻をメモ ／ バッジをタップで移動</div>
          <div class="sv-setlist" id="sv-setlist"></div>
          <div class="sv-side-related" id="sv-side-related"></div>
        </div>
      </div>
    </div>
  `;
  panel.appendChild(el);

  $('#sv-close').addEventListener('click', () => closeStreamViewer());

  $('#sv-share-btn').addEventListener('click', _svOpenShareModal);
  $('#sv-music-btn').addEventListener('click', _svMoveToMusicBar);

  // 全画面ボタン
  $('#sv-fullscreen-btn').addEventListener('click', enterStreamFullscreen);
  $('#sv-setlist-toggle')?.addEventListener('click', () => _svSetSetlistCollapsed(!ctx.setlistCollapsed));
  $('#sv-side-related')?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-bp-action="open-stream"]');
    if (!btn) return;
    const ch = btn.dataset.bpChannel;
    const targetIdx = parseInt(btn.dataset.bpIndex, 10);
    const target = (state.data?.streams || []).find(s => s.channel === ch && s.index === targetIdx);
    if (target) openStreamViewer(target);
  });

  // 音量
  const svVolSlider = $('#sv-vol-slider');
  const svVolBtn    = $('#sv-vol-btn');
  if (svVolSlider) {
    const v0 = _storedVol();
    svVolSlider.value = v0;
    svVolSlider.style.setProperty('--pct', `${v0}%`);
    if (svVolBtn) svVolBtn.innerHTML = _volIcon(v0);
    svVolSlider.addEventListener('input', e => {
      const v = parseInt(e.target.value);
      e.target.style.setProperty('--pct', `${v}%`);
      _saveVol(v);
      if (svVolBtn) svVolBtn.innerHTML = _volIcon(v);
      if (ctx.player) try { ctx.player.setVolume(v); } catch (_) {}
    });
  }
  if (svVolBtn) {
    let _preMute = 80;
    svVolBtn.addEventListener('click', () => {
      if (!svVolSlider) return;
      const cur = parseInt(svVolSlider.value);
      const newV = cur > 0 ? 0 : (_preMute || 80);
      if (cur > 0) _preMute = cur;
      _applyVol(svVolSlider, svVolBtn, ctx.player, newV);
      _saveVol(newV);
    });
  }

  // パンくずナビゲーション
  el.querySelectorAll('[data-bc-tab]').forEach(btn => {
    btn.addEventListener('click', () => {
      ctx.epPrevTab = btn.dataset.bcTab;
      closeStreamViewer();
    });
  });

  // 一括インポート
  $('#sv-import-toggle').addEventListener('click', () => {
    const area = $('#sv-import-area');
    if (!area) return;
    area.hidden = !area.hidden;
    if (!area.hidden) $('#sv-import-input')?.focus();
  });
  $('#sv-import-cancel').addEventListener('click', () => {
    const area = $('#sv-import-area');
    if (area) { area.hidden = true; }
    const input = $('#sv-import-input');
    if (input) input.value = '';
  });
  $('#sv-import-apply').addEventListener('click', () => {
    const stream = el._currentStream;
    if (!stream) return;
    const input = $('#sv-import-input');
    if (!input) return;
    const lines = input.value.split('\n');
    const times = lines.map(l => _parseTs(l)).filter(t => t !== null);
    if (!times.length) return;
    const ts = _svLoadTs(stream);
    times.forEach((t, i) => { if (i < stream.songs.length) ts[i] = t; });
    _svSaveTs(stream, ts);
    _svRefreshSetlist($('#sv-setlist'), stream.songs, ts, ctx.curSongIdx);
    const area = $('#sv-import-area');
    if (area) area.hidden = true;
    input.value = '';
  });

  $('#sv-cts-bulk-btn').addEventListener('click', () => {
    const stream = el._currentStream;
    if (stream) _svShowBulkProposeModal(stream);
  });

  $('#sv-setlist').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-action]');
    if (!btn) return;
    const idx = parseInt(btn.dataset.idx, 10);
    const stream = el._currentStream;
    if (!stream) return;
    const ts = _svLoadTs(stream);

    if (btn.dataset.action === 'seek') {
      if (ts[idx] != null && ctx.player?.seekTo) {
        ctx.player.seekTo(ts[idx], true);
        try { ctx.player.playVideo(); } catch (_) {}
      }
    } else if (btn.dataset.action === 'set-ts') {
      const time = ctx.player?.getCurrentTime?.();
      if (time != null) {
        ts[idx] = Math.floor(time);
        _svSaveTs(stream, ts);
        _svRefreshSetlist($('#sv-setlist'), stream.songs, ts, ctx.curSongIdx);
      }
    } else if (btn.dataset.action === 'del-ts') {
      delete ts[idx];
      _svSaveTs(stream, ts);
      _svRefreshSetlist($('#sv-setlist'), stream.songs, ts, ctx.curSongIdx);
    } else if (btn.dataset.action === 'cts-seek') {
      const sec = Number(btn.dataset.ctsSeconds);
      if (!isNaN(sec) && ctx.player?.seekTo) {
        ctx.player.seekTo(sec, true);
        try { ctx.player.playVideo(); } catch (_) {}
      }
    } else if (btn.dataset.action === 'cts-propose') {
      const song = stream.songs[idx];
      _svShowProposeModal(stream, idx, song?.title || `曲 ${idx + 1}`);
    }
  });
}

export function openStreamViewer(stream, resumeAt = 0) {
  if (!stream?.url) return;
  const id = youtubeVideoId(stream.url);
  if (!id) { playYouTubeInline(stream.url); return; }
  if (_isResponsivePlaybackDisabled()) {
    window.open(_youtubeExternalUrl(stream.url, resumeAt), '_blank', 'noopener');
    return;
  }

  initStreamViewer();
  _loadYtApi();
  _svStopEndedWatch();

  // キュー外から動画を開いた場合はマイリストキューを解除
  if (!ctx.queueNavigating) ctx.listQueue = null;

  // 退避中で同じ動画 → そのまま復帰（リロードなし）
  const curViewer = $('#stream-viewer');
  if (_svIsDocked(curViewer)) {
    if (curViewer._currentStream?.url === stream.url) {
      if (!_svUnminify() && !ctx.musicBridge?.restoreExternalPlayer?.()) _svRestoreFromMusicBar();
      if (resumeAt > 0) {
        try { ctx.player?.seekTo(Math.floor(resumeAt), true); ctx.player?.playVideo(); } catch (_) {}
      }
      return;
    }
    _svDiscardMini(); // 別の動画 → 退避中のプレイヤーを破棄して通常オープン
  }

  const musicHandoff = ctx.musicBridge?.takeOverVideo?.(stream.url) || null;
  if (!musicHandoff) {
    // 同一動画の2プレイヤー競合で再生が壊れるのを防ぐ。
    (ctx.musicBridge?.releaseVideo || ctx.musicBridge?.pause)?.();
  }

  // ミニプレイヤーが表示中なら即時破棄（同一ページで2プレイヤー競合を防ぐ）
  const miniPanel = $('#yt-player-panel');
  if (miniPanel && !miniPanel.hidden) {
    try { ctx.miniPlayer?.pauseVideo(); } catch (_) {}
    miniPanel.hidden = true;
    _miniDestroyPlayer();
  }
  ctx.lastStream = null;

  // 全画面中なら埋め込みに戻してから開く
  if (ctx.fullscreen) {
    ctx.fullscreen = false;
    const existingViewer = $('#stream-viewer');
    if (existingViewer) existingViewer.classList.remove('sv-fullscreen');
    document.body.classList.remove('has-sv-fullscreen');
    document.body.style.overflow = '';
  }
  ctx.fullscreen = false;

  // 埋め込みプレイヤーパネルを表示
  showPlayerPanel();

  const viewer = $('#stream-viewer');
  viewer.classList.remove('sv-fullscreen');
  viewer.classList.toggle('sv-mv-mode', !!stream.isMv);
  // 縦型配信/ショートはタイトル・URL から判定し、縦長プレイヤーで黒帯を抑える
  const _vertical = _svIsVerticalStream(stream);
  viewer.classList.toggle('sv-portrait', _vertical);
  viewer._currentStream = stream;
  _svApplySetlistCollapsed();
  const gen = ++ctx.gen;

  // パンくずリンクを用途に合わせて切り替え（MV: プレイリスト / 配信: タイムライン）
  const bcBtns = viewer.querySelectorAll('[data-bc-tab]');
  if (bcBtns[1]) {
    if (stream.isMv) {
      bcBtns[1].dataset.bcTab = 'playlists';
      bcBtns[1].textContent = 'プレイリスト';
    } else {
      bcBtns[1].dataset.bcTab = 'timeline';
      bcBtns[1].textContent = 'タイムライン';
    }
  }

  // パンくずタイトルを更新
  const bcTitleEl = $('#sv-bc-title');
  if (bcTitleEl) bcTitleEl.textContent = stream.title || '配信';
  const metaEl = $('#sv-stream-meta');
  if (metaEl) metaEl.innerHTML = stream.isMv ? '' : `${fmtDate(stream.date)}　第${stream.index}枠　${icon('mic')} ${stream.songs.length}曲`;
  const ytLink = $('#sv-yt-link');
  if (ytLink) ytLink.href = stream.url;
  const songCount = $('#sv-song-count');
  if (songCount) songCount.textContent = stream.isMv ? '' : `${stream.songs.length}曲`;

  ctx.communityTs = {};
  if (stream.isMv) {
    // MV モード: セットリスト不要。プレイヤー下は関連歌枠+ほかの動画で埋める
    const setlist = $('#sv-setlist');
    if (setlist) setlist.innerHTML = '';
    const belowPlayer = $('#sv-below-player');
    if (belowPlayer) belowPlayer.innerHTML = '';
    const sideRelated = $('#sv-side-related');
    if (sideRelated) sideRelated.innerHTML = '';
    _svRenderBelowPlayerMv(stream);
  } else {
    const ts = _svLoadTs(stream);
    _svRefreshSetlist($('#sv-setlist'), stream.songs, ts, ctx.curSongIdx);
    _svLoadCommunityTs(stream);
    _svRenderBelowPlayer(stream);
  }

  viewer.hidden = false;
  ctx.shellDeps.setSidebarHidden(false); // ビューワー表示中もサイドバーは常時表示
  document.body.style.overflow = ''; // 埋め込みモードではスクロールロックしない
  _svUpdateUrl();
  // 集中表示: ヒーロー/タブは CSS で隠れるので、プレイヤーを画面上部に出す
  window.scrollTo({ top: 0, behavior: 'auto' });
  // フォーカス先: 埋め込み時はスクロールを引き起こさないよう遅延
  setTimeout(() => { $('#sv-close')?.focus({ preventScroll: true }); }, 50);

  try { ctx.player?.destroy(); } catch (_) {} // 動画切替時の旧プレイヤーを破棄(リーク防止)
  ctx.player = null;
  const wrap = $('#sv-player-wrap');
  wrap.innerHTML = '<div class="sv-player-loading">読み込み中…</div>';

  const startSec = Math.floor(resumeAt || musicHandoff?.currentTime || 0);

  if (musicHandoff?.player) {
    wrap.innerHTML = '';
    if (musicHandoff.iframe) {
      musicHandoff.iframe.style.width = '100%';
      musicHandoff.iframe.style.height = '100%';
      wrap.appendChild(musicHandoff.iframe);
    } else {
      wrap.innerHTML = `<div class="sv-player-loading">再生を引き継ぎました</div>`;
    }
    ctx.player = musicHandoff.player;
    try {
      ctx.player.setVolume?.(_storedVol());
      if (startSec > 1) ctx.player.seekTo?.(startSec, true);
      ctx.player.playVideo?.();
    } catch (_) {}
    _applyVol($('#sv-vol-slider'), $('#sv-vol-btn'), null, _storedVol());
    _svUpdatePlayToggle(true);
    _svStartEndedWatch(gen, viewer);
    return;
  }

  _onYtReady(() => {
    if (gen !== ctx.gen || viewer.hidden) return;
    wrap.innerHTML = '';
    const playerDiv = document.createElement('div');
    wrap.appendChild(playerDiv);
    try {
      ctx.player = new window.YT.Player(playerDiv, {
        videoId: id,
        width: '100%',
        height: '100%',
        playerVars: {
          autoplay: 1,
          playsinline: 1,
          origin: location.origin,
          rel: 0,
          modestbranding: 1,
          ...(startSec > 0 ? { start: startSec } : {}),
        },
        events: {
          onReady: (event) => {
            const v = _storedVol();
            try { event.target.setVolume(v); } catch (_) {}
            _applyVol($('#sv-vol-slider'), $('#sv-vol-btn'), null, v);
            try { event.target.setPlaybackQuality('hd1080'); } catch (_) {}
            try { event.target.setPlaybackQualityRange('hd720', 'hd1080'); } catch (_) {}
            if (startSec > 5) {
              try { event.target.seekTo(startSec, true); } catch (_) {}
            }
          },
          onStateChange: (event) => {
            if (gen !== ctx.gen) return;
            _svUpdatePlayToggle(event.data === window.YT.PlayerState.PLAYING);
            if (event.data === window.YT.PlayerState.PLAYING) {
              try { event.target.setPlaybackQuality('hd1080'); } catch (_) {}
            }
            if (event.data === window.YT.PlayerState.ENDED) _svHandleEnded(viewer);
          },
          onError: () => {
            if (gen !== ctx.gen) return;
            try { ctx.player?.destroy(); } catch (_) {} // 壊れたプレイヤーの所有を解放
            ctx.player = null;
            wrap.innerHTML = `<iframe src="https://www.youtube.com/embed/${escapeHtml(id)}?autoplay=1&playsinline=1&rel=0&origin=${encodeURIComponent(location.origin)}${startSec > 0 ? `&start=${startSec}` : ''}" allow="autoplay; encrypted-media; picture-in-picture" allowfullscreen></iframe>`;
          },
        },
      });
    } catch (_) {
      wrap.innerHTML = `<iframe src="https://www.youtube.com/embed/${escapeHtml(id)}?autoplay=1&playsinline=1&rel=0&origin=${encodeURIComponent(location.origin)}${startSec > 0 ? `&start=${startSec}` : ''}" allow="autoplay; encrypted-media; picture-in-picture" allowfullscreen></iframe>`;
    }
  });
}
export function closeStreamViewer() {
  const viewer = $('#stream-viewer');
  if (!viewer || viewer.hidden || _svIsDocked(viewer)) return;

  // ── 全画面モードの場合 → 埋め込みに戻るだけ（ミニプレイヤーは起動しない）──
  if (ctx.fullscreen) {
    ctx.fullscreen = false;
    viewer.classList.remove('sv-fullscreen');
    document.body.classList.remove('has-sv-fullscreen');
    document.body.style.overflow = '';
    const closeBtn = $('#sv-close');
    if (closeBtn) closeBtn.setAttribute('data-tooltip', 'ミニプレイヤーで再生を続けながら戻ります（Esc）');
    const fsBtn = $('#sv-fullscreen-btn');
    if (fsBtn) fsBtn.setAttribute('aria-pressed', 'false');
    _setPlayerMode('embedded');
    return; // 動画はそのまま継続再生
  }

  // ── 埋め込み → ミニ化: 同じ iframe を CSS で縮小表示（リロードなし・ゼロラグ）──
  if (_svMinify()) return;

  // プレイヤー未生成など → 通常クローズ
  ++ctx.gen;
  viewer.hidden = true;
  viewer._currentStream = null;
  _svStopEndedWatch();
  ctx.player = null;
  const wrap = $('#sv-player-wrap');
  if (wrap) wrap.innerHTML = '';
  document.body.style.overflow = '';
  // ビューワーを閉じたらサイドバーを復元（常時表示）
  _setPlayerMode('idle');
  ctx.shellDeps.setSidebarHidden(false);
  hidePlayerPanel();
  _svUpdateUrl();
}

/** 配信ミニプレイヤー（yt-player-panel にドック中 or インライン）を閉じる。
 *  音楽バー再生開始時に呼び、ミニプレイヤーとバーが二重に出るのを防ぐ。 */
export function closeStreamMiniPlayer() {
  const viewer = $('#stream-viewer');
  if (_svIsDocked(viewer)) { _svDiscardMini(); return true; }
  const panel = $('#yt-player-panel');
  if (panel && !panel.hidden) {
    panel.hidden = true;
    _miniDestroyPlayer();
    ctx.lastStream = null;
    _setPlayerMode('idle');
    return true;
  }
  return false;
}
