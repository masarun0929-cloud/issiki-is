import { $ } from '../utils.js';
import { icon } from '../icons.js';
import { ctx, LS_VOLUME_KEY } from './state.js';

export function _isResponsivePlaybackDisabled() {
  return window.matchMedia('(max-width: 700px)').matches;
}
export function _svIsDocked(viewer = $('#stream-viewer')) {
  return !!viewer && (
    viewer.classList.contains('sv-minified') ||
    viewer.classList.contains('sv-music-minified')
  );
}
export const _storedVol = () => Math.max(0, Math.min(100, parseInt(localStorage.getItem(LS_VOLUME_KEY) ?? '100') || 100));

export const _saveVol   = v  => localStorage.setItem(LS_VOLUME_KEY, String(v));

export const _volIcon   = () => icon('volume');

export function _applyVol(slider, btn, player, v) {
  if (slider) { slider.value = v; slider.style.setProperty('--pct', `${v}%`); }
  if (btn) btn.innerHTML = _volIcon(v);
  if (player) try { player.setVolume(v); } catch (_) {}
}
export function _fmtTs(sec) {
  const s = Math.floor(sec);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const ss = s % 60;
  return h > 0
    ? `${h}:${String(m).padStart(2, '0')}:${String(ss).padStart(2, '0')}`
    : `${m}:${String(ss).padStart(2, '0')}`;
}
