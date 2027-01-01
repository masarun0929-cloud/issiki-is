import { $ } from '../utils.js';
import { SITE } from '../config.js';
import { _handleEnded } from './controls.js';
import { _renderQueuePopup } from './queue-popup.js';
import { ctx, LS_REPEAT_ALL_KEY } from './state.js';

export function _updateBarInfo(video) {
  const title = $('#mbar-title');
  const sub   = $('#mbar-sub');
  const badge = $('#mbar-type-badge');
  const qi    = $('#mbar-queue-info');
  const prev  = $('#mbar-prev');
  const next  = $('#mbar-next');

  if (title) title.textContent = video.title || '—';
  if (sub) {
    if (video.sub)                       sub.textContent = video.sub;
    else if (video.type === 'cover')     sub.textContent = video.originalArtist || 'カバー曲';
    else if (video.type === 'office')    sub.textContent = 'ルミステ';
    else if (video.type === 'character') sub.textContent = video.character || 'キャラソン';
    else                                 sub.textContent = `${SITE.creatorName}オリジナル`;
  }
  if (badge) {
    const labels = { original: 'オリジナル', office: 'ルミステ', character: 'キャラ', cover: 'カバー', stream: '歌枠' };
    badge.textContent = labels[video.type] || 'オリジナル';
    badge.dataset.type = video.type;
  }
  if (qi)   qi.textContent = ctx.queue.length > 1 ? `${ctx.qIdx + 1} / ${ctx.queue.length}` : '';
  if (prev) prev.disabled = ctx.queue.length <= 1;
  if (next) next.disabled = ctx.queue.length <= 1;
  _syncModeButtons();
  if (ctx.queuePopupOpen) _renderQueuePopup();
}

export function _showBar() {
  const bar = $('#music-bar');
  if (!bar) return;
  bar.hidden = false;
  document.body.classList.add('has-music-bar');
}

/* ── プログレスバー ──────────────────────────────────────────────────────── */

export function _startProg() {
  _stopProg();
  ctx.seenEnded = false;
  ctx.progIv = setInterval(() => {
    const player = _player();
    if (!player) return;
    try {
      const dur = player.getDuration?.() || 0;
      const cur = player.getCurrentTime?.() || 0;
      const pct = dur > 0 ? Math.min((cur / dur) * 100, 100) : 0;
      const fill = $('#mbar-progress-fill');
      if (fill) fill.style.width = `${pct}%`;
      _syncPlayButton();
      const st = player.getPlayerState?.();
      if (st === window.YT?.PlayerState?.ENDED) {
        if (!ctx.seenEnded) _handleEnded();
        ctx.seenEnded = true;
      } else if (st === window.YT?.PlayerState?.PLAYING) {
        ctx.seenEnded = false;
      }
    } catch (_) {}
  }, 500);
}

export function _stopProg() {
  if (ctx.progIv) { clearInterval(ctx.progIv); ctx.progIv = null; }
}

export function _player() {
  return ctx.external?.player || ctx.ytPlayer;
}

export function _detachExternal() {
  ctx.external = null;
}

export function _toggleContinuous() {
  ctx.continuous = !ctx.continuous;
  _syncModeButtons();
}

export function _toggleRepeat() {
  ctx.repeatOne = !ctx.repeatOne;
  _syncModeButtons();
}

export function _toggleRepeatAll() {
  ctx.repeatAll = !ctx.repeatAll;
  try { localStorage.setItem(LS_REPEAT_ALL_KEY, ctx.repeatAll ? '1' : '0'); } catch (_) {}
  _syncModeButtons();
}

export function _syncModeButtons() {
  const cont = $('#mbar-continuous');
  if (cont) {
    cont.classList.toggle('is-on', ctx.continuous);
    cont.setAttribute('aria-pressed', ctx.continuous ? 'true' : 'false');
  }
  const rep = $('#mbar-repeat');
  if (rep) {
    rep.classList.toggle('is-on', ctx.repeatOne);
    rep.setAttribute('aria-pressed', ctx.repeatOne ? 'true' : 'false');
  }
  const repAll = $('#mbar-repeat-all');
  if (repAll) {
    repAll.classList.toggle('is-on', ctx.repeatAll);
    repAll.setAttribute('aria-pressed', ctx.repeatAll ? 'true' : 'false');
  }
  const shuffle = $('#mbar-shuffle');
  if (shuffle) {
    shuffle.classList.toggle('is-on', ctx.shuffle);
    shuffle.setAttribute('aria-pressed', ctx.shuffle ? 'true' : 'false');
  }
}

export function _syncPlayButton() {
  const player = _player();
  const btn = $('#mbar-play');
  if (!player || !btn) return;
  try {
    const st = player.getPlayerState?.();
    btn.setAttribute('data-playing', st === window.YT?.PlayerState?.PLAYING ? '1' : '0');
  } catch (_) {}
}
