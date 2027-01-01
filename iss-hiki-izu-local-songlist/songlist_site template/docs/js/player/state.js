/** プレイヤーサブシステムで共有する状態と定数 */
import { SITE } from '../config.js';

export const LS_VOLUME_KEY = `${SITE.storagePrefix}-volume`;
export const LS_LIST_REPEAT_KEY = `${SITE.storagePrefix}-list-repeat`;
export const SV_SETLIST_COLLAPSED_KEY = `${SITE.storagePrefix}-viewer-setlist-collapsed`;
export const SV_QUEUE_COLLAPSED_KEY = `${SITE.storagePrefix}-viewer-queue-collapsed`;

export const ctx = {
  playerMode: 'idle',
  shellDeps: null,
  urlTimer: null,
  player: null,
  gen: 0,
  lastStream: null,
  miniStartAt: 0,
  miniStartWallTime: 0,
  fullscreen: false,
  epPrevTab: 'timeline',
  pendingTabOptions: {},
  communityTs: {},
  communityTsCache: new Map(),
  autoPlay: false,
  repeat: false,
  miniPlayer: null,
  miniProgressInterval: null,
  endedWatchInterval: null,
  setlistCollapsed: false,
  curSongIdx: -1,
  listQueue: null,
  queueNavigating: false,
  mvVideosCache: null,
  musicBridge: null,
  musicBridgeLoading: null,
};
