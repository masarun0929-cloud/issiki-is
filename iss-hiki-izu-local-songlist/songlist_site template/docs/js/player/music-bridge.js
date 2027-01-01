import { ctx } from './state.js';

// music-player.js が起動時に登録する連携ブリッジ(音楽バー⇔ビューワーの引き継ぎ)。
// window.__* の代わりにモジュール間の明示的な登録で結合する。
export function registerMusicBridge(bridge) { ctx.musicBridge = bridge; }
// bridge は music-player.js のモジュール評価時に登録される。破壊的移譲(ビューワーを
// 閉じてから再生要求を渡す)で要求を失わないよう、ロード完了と initMusicPlayer
// (#music-bar の DOM 生成、冪等)の両方を保証してから解決する。
// 注意: bootstrap 側の import().then(initMusicPlayer) とは別 promise のため、
// bridge 登録済みでも DOM 未生成の瞬間があり得る。fast path は置かない。
export function _ensureMusicBridge() {
  if (!ctx.musicBridgeLoading) {
    ctx.musicBridgeLoading = import('../music-player.js')
      .then((m) => { m.initMusicPlayer(); return ctx.musicBridge; })
      .catch(() => null);
  }
  return ctx.musicBridgeLoading;
}
