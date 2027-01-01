// ─── YouTube IFrame API ───────────────────────────────────────────────────────

let _ytApiReady = false;

const _ytApiQueue = [];

window.onYouTubeIframeAPIReady = () => {
  _ytApiReady = true;
  _ytApiQueue.splice(0).forEach(fn => fn());
  // 音楽プレイヤーモジュールに YT API 準備完了を通知
  import('../music-player.js').then(m => m.notifyYtReady()).catch(() => {});
};

export function _loadYtApi() {
  if (document.getElementById('yt-iframe-api-script')) return;
  const s = document.createElement('script');
  s.id = 'yt-iframe-api-script';
  s.src = 'https://www.youtube.com/iframe_api';
  document.head.appendChild(s);
}

export function _onYtReady(fn) {
  if (_ytApiReady && window.YT?.Player) { fn(); return; }
  _ytApiQueue.push(fn);
}
