import { $ } from '../utils.js';
import { icon } from '../icons.js';
import { openStreamViewer, openMusicQueueInViewer } from '../player/stream-player.js';
import { _togglePlay, closeMusicPlayer, playNext, playPrev, releaseMusicPlayerVideo, restoreExternalPlayer } from './controls.js';
import { _player, _toggleContinuous, _toggleRepeat, _toggleRepeatAll } from './bar.js';
import { _closeQueuePopup, _toggleQueuePopup } from './queue-popup.js';
import { ctx, LS_SHUFFLE_KEY } from './state.js';

/* ── 初期化 ──────────────────────────────────────────────────────────────── */

export function initMusicPlayer() {
  if ($('#music-bar')) return;

  const bar = document.createElement('div');
  bar.id = 'music-bar';
  bar.hidden = true;
  bar.innerHTML = `
    <div class="mbar-progress-track" id="mbar-progress-track">
      <div class="mbar-progress-fill" id="mbar-progress-fill"></div>
    </div>
    <div class="mbar-body">
      <div class="mbar-track-info">
        <div class="mbar-thumb-wrap">
          <div class="mbar-video-wrap" id="mbar-video-wrap"></div>
          <button class="mbar-thumb-overlay" id="mbar-thumb-overlay" type="button" aria-label="動画を開く" title="動画を開く"></button>
        </div>
        <button class="mbar-text" id="mbar-track-info-btn" type="button" title="動画を開く">
          <span class="mbar-title" id="mbar-title">—</span>
          <span class="mbar-sub"   id="mbar-sub">—</span>
        </button>
        <span class="mbar-type-badge" id="mbar-type-badge"></span>
      </div>
      <div class="mbar-controls">
        <button class="mbar-mode-btn is-on" id="mbar-continuous" type="button" aria-pressed="true" data-tooltip="連続再生" data-tooltip-pos="top">${icon('infinity')}</button>
        <button class="mbar-ctrl-btn" id="mbar-prev" type="button" aria-label="前の曲" data-tooltip="前の曲" data-tooltip-pos="top">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor">
            <path d="M6 6h2v12H6zm3.5 6 8.5 6V6z"/>
          </svg>
        </button>
        <button class="mbar-play-btn" id="mbar-play" type="button" data-playing="0" aria-label="再生/停止" data-tooltip="再生 / 一時停止" data-tooltip-pos="top">${icon('play')}<span class="play-pause-icon">${icon('pause')}</span></button>
        <button class="mbar-ctrl-btn" id="mbar-next" type="button" aria-label="次の曲" data-tooltip="次の曲" data-tooltip-pos="top">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor">
            <path d="M6 18l8.5-6L6 6v12zM16 6h2v12h-2z"/>
          </svg>
        </button>
        <button class="mbar-mode-btn" id="mbar-repeat" type="button" aria-pressed="false" data-tooltip="1曲リピート" data-tooltip-pos="top">${icon('repeatOne')}</button>
        <button class="mbar-mode-btn${ctx.shuffle ? ' is-on' : ''}" id="mbar-shuffle" type="button" aria-pressed="${ctx.shuffle ? 'true' : 'false'}" data-tooltip="シャッフル再生" data-tooltip-pos="top">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor">
            <path d="M10.59 9.17 5.41 4 4 5.41l5.17 5.17 1.42-1.41zM14.5 4l2.04 2.04L4 18.59 5.41 20 17.96 7.46 20 9.5V4h-5.5zm.33 9.41-1.41 1.41 3.13 3.13L14.5 20H20v-5.5l-2.04 2.04-3.13-3.13z"/>
          </svg>
        </button>
        <button class="mbar-mode-btn${ctx.repeatAll ? ' is-on' : ''}" id="mbar-repeat-all" type="button" aria-pressed="${ctx.repeatAll ? 'true' : 'false'}" data-tooltip="全体リピート（ON: 最後の曲が終わったら先頭へ戻る）" data-tooltip-pos="top">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor">
            <path d="M7 7h10v3l4-4-4-4v3H5v6h2V7zm10 10H7v-3l-4 4 4 4v-3h12v-6h-2v4z"/>
          </svg>
        </button>
        <button class="mbar-mode-btn mbar-queue-btn" id="mbar-queue-btn" type="button" data-tooltip="再生キュー（次に流れる曲）" data-tooltip-pos="top" aria-label="再生キュー">
          <svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor">
            <path d="M15 6H3v2h12V6zm0 4H3v2h12v-2zM3 16h8v-2H3v2zM17 6v8.18c-.31-.11-.65-.18-1-.18-1.66 0-3 1.34-3 3s1.34 3 3 3 3-1.34 3-3V8h3V6h-5z"/>
          </svg>
        </button>
      </div>
      <div class="mbar-end">
        <div class="mbar-volume">
          <button class="vol-btn" id="mbar-vol-btn" type="button" aria-label="音量">${icon('volume')}</button>
          <input class="vol-slider" id="mbar-vol-slider" type="range" min="0" max="100" value="100" aria-label="音量">
        </div>
        <button class="mbar-expand-btn" id="mbar-expand" type="button" data-tooltip="現在位置から動画ビューワーで見る" data-tooltip-pos="top" aria-label="現在位置から動画ビューワーで見る">
          <svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor"><path d="M4 6h16v12H4V6zm5.5 3.5 5 3-5 3v-6z"/></svg>
          <span>動画で見る</span>
        </button>
        <span class="mbar-queue-info" id="mbar-queue-info"></span>
        <button class="mbar-close-btn" id="mbar-close" type="button" aria-label="閉じる" data-tooltip="閉じる" data-tooltip-pos="top">${icon('close')}</button>
      </div>
    </div>
    <div class="mbar-queue-popup" id="mbar-queue-popup" hidden></div>`;
  document.body.appendChild(bar);

  $('#mbar-play').addEventListener('click', _togglePlay);
  $('#mbar-prev').addEventListener('click', playPrev);
  $('#mbar-next').addEventListener('click', playNext);
  $('#mbar-continuous').addEventListener('click', _toggleContinuous);
  $('#mbar-repeat').addEventListener('click', _toggleRepeat);
  $('#mbar-shuffle').addEventListener('click', (e) => {
    ctx.shuffle = !ctx.shuffle;
    try { localStorage.setItem(LS_SHUFFLE_KEY, ctx.shuffle ? '1' : '0'); } catch (_) {}
    e.currentTarget.setAttribute('aria-pressed', ctx.shuffle ? 'true' : 'false');
    e.currentTarget.classList.toggle('is-on', ctx.shuffle);
  });
  $('#mbar-repeat-all').addEventListener('click', _toggleRepeatAll);
  $('#mbar-queue-btn').addEventListener('click', (e) => {
    e.stopPropagation();
    _toggleQueuePopup();
  });
  $('#mbar-close').addEventListener('click', closeMusicPlayer);

  const volSlider = $('#mbar-vol-slider');
  const volBtn    = $('#mbar-vol-btn');
  if (volSlider) {
    const v0 = _storedVol();
    volSlider.value = v0;
    volSlider.style.setProperty('--pct', `${v0}%`);
    if (volBtn) volBtn.innerHTML = _volIcon(v0);
    volSlider.addEventListener('input', e => {
      const v = parseInt(e.target.value);
      e.target.style.setProperty('--pct', `${v}%`);
      _saveVol(v);
      if (volBtn) volBtn.innerHTML = _volIcon(v);
      const player = _player();
      if (player) try { player.setVolume(v); } catch (_) {}
    });
  }
  if (volBtn) {
    let _preMute = 80;
    volBtn.addEventListener('click', () => {
      if (!volSlider) return;
      const cur = parseInt(volSlider.value);
      const newV = cur > 0 ? 0 : (_preMute || 80);
      if (cur > 0) _preMute = cur;
      volSlider.value = newV;
      volSlider.style.setProperty('--pct', `${newV}%`);
      volBtn.innerHTML = _volIcon(newV);
      const player = _player();
      if (player) try { player.setVolume(newV); } catch (_) {}
    });
  }

  const _openInViewer = () => {
    const video = ctx.queue[ctx.qIdx];
    if (!video?.url) return;
    // 再生位置をビューワーへ引き継ぐ
    let t = 0;
    try { t = _player()?.getCurrentTime?.() || 0; } catch (_) {}
    if (ctx.external?.restore) {
      restoreExternalPlayer();
      return;
    }
    const queue = ctx.queue.slice();
    const idx = ctx.qIdx;
    if (openMusicQueueInViewer(queue, idx, t)) return;
    releaseMusicPlayerVideo({ hideBar: true });
    // 歌枠由来のトラックは元の配信オブジェクトでストリームビューワーを開く
    const target = video._stream || { url: video.url, title: video.title, isMv: true };
    openStreamViewer(target, t);
  };
  $('#mbar-expand').addEventListener('click', _openInViewer);
  $('#mbar-thumb-overlay').addEventListener('click', _openInViewer);
  $('#mbar-track-info-btn').addEventListener('click', _openInViewer);

  $('#mbar-progress-track').addEventListener('click', (e) => {
    const player = _player();
    if (!player) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const pct  = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    try {
      const dur = player.getDuration?.() || 0;
      if (dur > 0) player.seekTo(pct * dur, true);
    } catch (_) {}
  });

  // Esc キーで閉じる（ビューワー表示中は Esc をビューワー側に譲る）
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    if (ctx.queuePopupOpen) {
      e.stopPropagation();
      _closeQueuePopup();
      return;
    }
    const sv = document.getElementById('stream-viewer');
    if (sv && !sv.hidden) return;
    if (!$('#music-bar')?.hidden) closeMusicPlayer();
  });

  // バー外クリックでキューポップアップを閉じる。
  // 行クリック直後は再描画で元ノードが切り離され contains 判定が外れるため、
  // closest でポップアップ内クリック（切り離し済み含む）を先に除外する
  document.addEventListener('click', (e) => {
    if (!ctx.queuePopupOpen) return;
    if (e.target.closest?.('#mbar-queue-popup, #mbar-queue-btn, .mbar-qp-row')) return;
    const popup = $('#mbar-queue-popup');
    if (popup && !popup.contains(e.target)) {
      _closeQueuePopup();
    }
  });
}
