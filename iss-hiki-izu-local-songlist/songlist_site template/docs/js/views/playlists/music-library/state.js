/** 歌みた・オリ曲ライブラリで共有する状態と定数 */
import { SITE } from '../../../config.js';

export const MUSIC_CACHE_KEY = `${SITE.storagePrefix}-music-videos-cache-v2`;
export const PL_BOOKMARK_SVG = '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M6 4h12a1 1 0 0 1 1 1v15l-7-4-7 4V5a1 1 0 0 1 1-1z"/></svg>';

export const ctx = {
  musicView: 'grid',
  musicVideos: null,
  musicLoadPromise: null,
  musicLoading: false,
  musicQuery: '',
  musicSearchDebounce: null,
  musicSelectMode: false,
  musicSelection: new Set(),
  isActive: () => false,
  openAddModal: () => {},
};
