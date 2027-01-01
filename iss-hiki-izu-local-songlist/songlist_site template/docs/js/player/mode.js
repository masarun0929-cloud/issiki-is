import { $ } from '../utils.js';
import { state } from '../store.js';
import { ctx } from './state.js';

// ─── playerMode 状態機械 ─────────────────────────────────────────────────────
// 再生サブシステムの表示状態を activeTab(URLルート)から分離して一元管理する。
// idle: 非表示 / embedded: ビューワー埋め込み / fullscreen: ビューワー全画面
// mini: ミニプレイヤー(ビューワー退避 or インライン再生) / music-bar: 音楽バー退避
const _MODE_TRANSITIONS = {
  idle: ['embedded', 'mini'],
  embedded: ['fullscreen', 'mini', 'music-bar', 'idle'],
  fullscreen: ['embedded', 'idle'],
  mini: ['embedded', 'idle'],
  'music-bar': ['embedded', 'idle'],
};
export function getPlayerMode() { return ctx.playerMode; }

// グローバルキー操作(Space/←→)のうちビューワー再生操作を処理する。消費したら true。
// シェルが YT.Player・共有モーダル DOM に直接触れないための公開 API。
export function handleViewerKeyboard(key) {
  if (!['embedded', 'fullscreen'].includes(ctx.playerMode)) return false;
  if ($('#sv-share-modal')?.hidden === false) return false;
  if (!ctx.player) return false;
  if (key === ' ') {
    try {
      const st = ctx.player.getPlayerState?.();
      if (st === window.YT?.PlayerState?.PLAYING) ctx.player.pauseVideo();
      else ctx.player.playVideo();
    } catch (_) {}
    return true;
  }
  if (key === 'ArrowLeft' || key === 'ArrowRight') {
    try {
      const cur = ctx.player.getCurrentTime?.() ?? 0;
      ctx.player.seekTo(Math.max(0, cur + (key === 'ArrowRight' ? 10 : -10)), true);
    } catch (_) {}
    return true;
  }
  return false;
}
export function _setPlayerMode(next) {
  if (next === ctx.playerMode) return;
  if (!_MODE_TRANSITIONS[ctx.playerMode]?.includes(next)) {
    console.warn(`[player] 不正なモード遷移: ${ctx.playerMode} → ${next}`);
  }
  ctx.playerMode = next;
}
// ─── プレイヤー→シェル依存の注入点 ──────────────────────────────────────────
// P3 でプレイヤーをモジュール分離する際に player 側から main.js を import しない
// ための境界。シェル機能は起動時に initPlayerShell() で注入される。

export function initPlayerShell(deps) { ctx.shellDeps = deps; }

// シェル側からプレイヤー内部変数(ctx.epPrevTab / ctx.pendingTabOptions)へ書き込むための setter
export function _epSetPrevTab(tab) { ctx.epPrevTab = tab; }

export function _epSetPendingTabOptions(options) { ctx.pendingTabOptions = options; }

export function showPlayerPanel() {
  ctx.epPrevTab = state.activeTab || 'timeline';
  // activeTab は URL ルートのまま維持し、表示状態は playerMode で表す。
  // パネル/タブUIの切替はシェル(syncActiveTabUi)が playerMode を見て行う。
  _setPlayerMode('embedded');
  ctx.shellDeps.syncTabUi();
}

/** 前のタブに戻る */
export function hidePlayerPanel() {
  const opts = ctx.pendingTabOptions;
  ctx.pendingTabOptions = {};
  ctx.shellDeps.activateTab(ctx.epPrevTab || 'timeline', opts);
}

/** 埋め込み → 全画面に切り替え
 *  DOM を移動すると iframe がリロードされ再生位置がリセットされるため、
 *  DOM は動かさず body クラスで .container の stacking context を解除して
 *  position:fixed が root レベルで機能するようにする */
export function enterStreamFullscreen() {
  ctx.fullscreen = true;
  _setPlayerMode('fullscreen');
  const viewer = $('#stream-viewer');
  if (!viewer) return;
  viewer.classList.add('sv-fullscreen');
  document.body.classList.add('has-sv-fullscreen');
  document.body.style.overflow = 'hidden';
  const closeBtn = $('#sv-close');
  if (closeBtn) closeBtn.setAttribute('data-tooltip', '通常表示に戻る（Esc）');
  const fsBtn = $('#sv-fullscreen-btn');
  if (fsBtn) fsBtn.setAttribute('aria-pressed', 'true');
}
