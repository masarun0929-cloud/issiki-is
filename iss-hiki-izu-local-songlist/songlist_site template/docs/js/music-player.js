/**
 * 音楽プレイヤーモジュール（入口）
 * Spotify風の常駐底バー + キュー管理。実装は music-player/ 配下にある。
 */
import { notifyYtReady } from './music-player/yt.js';
import { initMusicPlayer } from './music-player/init.js';
import {
  playMusicQueue, playNext, playPrev, closeMusicPlayer, pauseMusicPlayer,
  releaseMusicPlayerVideo, isMusicBarVisible, playMusicBarVideo,
  adoptExternalPlayer, takeOverMusicPlayerVideo, restoreExternalPlayer,
} from './music-player/controls.js';
import { registerMusicBridge } from './player/stream-player.js';

export {
  notifyYtReady, initMusicPlayer, playMusicQueue, playNext, playPrev, closeMusicPlayer,
  pauseMusicPlayer, releaseMusicPlayerVideo, isMusicBarVisible, playMusicBarVideo,
  adoptExternalPlayer, takeOverMusicPlayerVideo, restoreExternalPlayer,
};

// 音楽バー⇔ビューワーの引き継ぎ連携をブリッジ登録(window.__* 廃止)
registerMusicBridge({
  takeOverVideo: takeOverMusicPlayerVideo,
  restoreExternalPlayer,
  releaseVideo: releaseMusicPlayerVideo,
  pause: pauseMusicPlayer,
  playVideo: playMusicBarVideo,
  adoptExternalPlayer,
});
