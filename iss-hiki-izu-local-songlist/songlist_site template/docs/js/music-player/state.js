/** 音楽プレイヤーで共有する状態と定数 */
import { SITE } from '../config.js';

export const LS_REPEAT_ALL_KEY = `${SITE.storagePrefix}-repeat-all`;
export const LS_SHUFFLE_KEY = `${SITE.storagePrefix}-shuffle`;
export const LS_VOLUME_KEY = `${SITE.storagePrefix}-volume`;

export const ctx = {
  queue: [],
  qIdx: -1,
  ytPlayer: null,
  external: null,
  progIv: null,
  continuous: true,
  repeatOne: false,
  repeatAll: localStorage.getItem(LS_REPEAT_ALL_KEY) === '1',
  seenEnded: false,
  shuffle: localStorage.getItem(LS_SHUFFLE_KEY) === '1',
  queuePopupOpen: false,
};
