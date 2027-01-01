// OBS表示のファイル構成やキャッシュ対象を変えた時は、ここを上げて古いキャッシュを捨てる
const CACHE_VERSION = 'v25';
const ASSET_CACHE = `isshiki-izu-assets-${CACHE_VERSION}`;
const DATA_CACHE  = `isshiki-izu-data-${CACHE_VERSION}`;

self.addEventListener('install', () => self.skipWaiting());

self.addEventListener('activate', event => {
  event.waitUntil(
    Promise.all([
      self.clients.claim(),
      caches.keys().then(keys =>
        Promise.all(
          keys
            .filter(k => k !== ASSET_CACHE && k !== DATA_CACHE)
            .map(k => caches.delete(k))
        )
      ),
    ])
  );
});

self.addEventListener('fetch', event => {
  const { request } = event;
  const url = new URL(request.url);

  // 同一オリジンの GET のみ処理
  if (url.origin !== self.location.origin || request.method !== 'GET') return;

  const path = url.pathname;

  // /api/* は投票状況など「今の状態」を返すので、Service Worker では一切触らない。
  // networkFirst に流すと response.ok をキャッシュに積んでしまい、
  // オフライン時に古い「未投票」などを返してしまうため。
  if (path.startsWith('/api/')) return;

  // /data/*.json → stale-while-revalidate（即座に返しつつ裏で更新）
  if (path.startsWith('/data/') && path.endsWith('.json')) {
    event.respondWith(staleWhileRevalidate(request, DATA_CACHE));
    return;
  }

  // OBSに出すセトリ → 回線が切れていてもすぐ開けるよう、手元のものを先に返して裏で更新
  // （表示ページと、そこから読むファイルだけ。操作画面はいつも最新を使う）
  if (path.startsWith('/obs/view/') || (path.startsWith('/obs/') && request.referrer.includes('/obs/view/'))) {
    event.respondWith(staleWhileRevalidate(request, ASSET_CACHE));
    return;
  }

  // JS/CSS はコード更新を確実に反映するため network-first（オフライン時のみキャッシュ）
  if (path.startsWith('/js/') || path.startsWith('/css/') || path.startsWith('/dist/')) {
    event.respondWith(networkFirst(request, ASSET_CACHE));
    return;
  }

  // 画像・フォント等の変化しない静的アセットは cache-first
  if (path.startsWith('/assets/') || path.endsWith('.woff2')) {
    event.respondWith(cacheFirst(request, ASSET_CACHE));
    return;
  }

  // HTML・その他 → network-first（常に最新を優先）
  event.respondWith(networkFirst(request, ASSET_CACHE));
});

// キャッシュがあれば即返し、裏でネットワーク取得してキャッシュ更新
async function staleWhileRevalidate(request, cacheName) {
  const cache = await caches.open(cacheName);
  const cached = await cache.match(request);

  const fetchPromise = fetch(request).then(response => {
    if (response.ok) cache.put(request, response.clone());
    return response;
  }).catch(() => null);

  return cached ?? fetchPromise;
}

// キャッシュ優先、ミスのときだけネットワーク
async function cacheFirst(request, cacheName) {
  const cache = await caches.open(cacheName);
  const cached = await cache.match(request);
  if (cached) return cached;
  const response = await fetch(request);
  if (response.ok) cache.put(request, response.clone());
  return response;
}

// ネットワーク優先、失敗したらキャッシュ
async function networkFirst(request, cacheName) {
  const cache = await caches.open(cacheName);
  try {
    const response = await fetch(request);
    if (response.ok) cache.put(request, response.clone());
    return response;
  } catch (_) {
    const cached = await cache.match(request);
    if (cached) return cached;
    return new Response('Offline', { status: 503 });
  }
}
