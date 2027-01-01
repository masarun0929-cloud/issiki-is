/** セトリビルダーで共有する状態と定数 */
import { state } from '../../../store.js';
import { SITE } from '../../../config.js';

export const SETLIST_STORAGE_KEY = `${SITE.storagePrefix}-setlist-v1`;

export const ctx = {
  dragCleanup: null,
  messageTimer: 0,
  lastAdd: { key: '', at: 0 },
  getCandidatePool: () => state.data?.songs || [],
  onItems: () => {},
  obs: null,
  obsStarting: false,
};
