// ストリームビューワー / ミニプレイヤー / YouTube IFrame API 管理のプレイヤーサブシステム。
// 実装は player/ 配下のモジュールに分けてある。ここは公開 API の入口。
import { getPlayerMode, handleViewerKeyboard, initPlayerShell, _epSetPrevTab, _epSetPendingTabOptions } from './mode.js';
import { _loadYtApi } from './youtube-api.js';
import { initYouTubePlayer } from './mini-player.js';
import { _maybeImportSharedPlaylist, _maybeOpenSharedVideo } from './deep-link.js';
import { playMyListInViewer, openMusicQueueInViewer } from './queue.js';
import {
  initStreamViewer, openStreamViewer, closeStreamViewer, closeStreamMiniPlayer,
} from './viewer.js';
import { registerMusicBridge } from './music-bridge.js';

export {
  getPlayerMode, handleViewerKeyboard, initPlayerShell, _epSetPrevTab, _epSetPendingTabOptions,
  _loadYtApi, initYouTubePlayer, _maybeImportSharedPlaylist, _maybeOpenSharedVideo,
  playMyListInViewer, openMusicQueueInViewer, initStreamViewer, openStreamViewer,
  closeStreamViewer, closeStreamMiniPlayer, registerMusicBridge,
};

// テスト・コンソールデバッグ用の公開フック。モジュール間連携には使用しない。
window.__kanauDebug = { openStreamViewer, playMyListInViewer };
