/** YouTube IFrame API の準備待ち */
import { _loadYtApi } from '../player/stream-player.js';

export const apiLoader = _loadYtApi;

let _ytReady = false;
const _ytQ = [];

export function notifyYtReady() {
  _ytReady = true;
  _ytQ.splice(0).forEach(fn => fn());
}

export function _onYtReady(fn) {
  if (_ytReady && window.YT?.Player) { fn(); return; }
  _ytQ.push(fn);
}
