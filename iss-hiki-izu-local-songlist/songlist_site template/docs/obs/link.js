/**
 * サーバーとのやり取りと、この端末での控え。
 * 控えがあるので、回線が切れたままOBSを開き直しても、最後の表示が出る。
 */
const NAME = 'isshiki-izu-obs';   // 他のサイトへ移すときはここだけ変える
const STORE = 'kv';

let dbPromise = null;
function openDb() {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(NAME, 1);
      req.onupgradeneeded = () => req.result.createObjectStore(STORE);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    dbPromise.catch(() => {});
  }
  return dbPromise;
}

export async function read(key) {
  try {
    const req = (await openDb()).transaction(STORE).objectStore(STORE).get(key);
    return await new Promise((ok, ng) => { req.onsuccess = () => ok(req.result ?? null); req.onerror = () => ng(req.error); });
  } catch (_) { return null; }
}

export async function write(key, value) {
  try {
    const tx = (await openDb()).transaction(STORE, 'readwrite');
    tx.objectStore(STORE).put(value, key);
    await new Promise((ok, ng) => { tx.oncomplete = ok; tx.onerror = tx.onabort = () => ng(tx.error); });
    return true;
  } catch (_) { return false; }
}

const PING_MS = 60000;

/**
 * サーバーとつないだまま、変わった時の知らせを待つ。こちらから何度も聞きには行かない。
 *
 * onData({ rev, state?, started, views }) は知らせが届くたび、onError(status) はつながらない時に呼ぶ（0 は回線）。
 * key は文字列か、いまの key を返す関数。onError が true を返したら（key が新しくなった時）、すぐつなぎ直す。
 * 切れたらつなぎ直し、その間に変わった分も受け取る。戻り値の send で、こちらからも送れる。
 */
export function listen({ key, view = false, rev, onOpen = () => {}, onData, onError }) {
  let ws = null;
  let waiting = false;   // 合図の返事を待っているか
  let miss = 0;
  let retry = 0;         // つなぎ直しの予約。0 なら、つながっているか、切れた理由を確かめている途中
  let stopped = false;
  const query = () => new URLSearchParams({ key: typeof key === 'function' ? key() : key, rev: rev(), ...(view && { view: 1 }) });

  function open() {
    if (stopped) return;
    clearTimeout(retry);
    retry = 0;
    const mine = ws = new WebSocket(`${location.origin.replace(/^http/, 'ws')}/api/obs-state?${query()}`);
    waiting = false;
    mine.onopen = () => onOpen();
    mine.onmessage = e => {
      waiting = false;
      if (e.data === 'pong') return;
      miss = 0;
      onData(JSON.parse(e.data));
    };
    mine.onclose = () => { if (ws === mine) down(); };
  }

  /** 切れた理由は WebSocket では分からないので、普通の通信で一度だけ確かめる */
  async function down() {
    ws = null;
    if (stopped) return;
    let status = 0, again = false;
    try {
      const res = await fetch(`/api/obs-state?${query()}`, { cache: 'no-store', signal: AbortSignal.timeout(10000) });
      status = res.status;
      if (!res.ok) throw new Error(String(status));
      onData(await res.json());
    } catch (_) { again = await onError(status) === true; }
    if (stopped) return;
    retry = setTimeout(open, again ? 0 : status === 401 ? 300000 : Math.min(30000, 500 * 2 ** miss++) * (.7 + Math.random() * .6));
  }

  /** つながって見えて実は切れていることがある（スリープ明けなど）。返事がなければ、つなぎ直す */
  function check() {
    if (!ws || stopped) return;
    if (waiting) { const old = ws; down(); old.close(); return; }
    if (ws.readyState !== WebSocket.OPEN) return;
    waiting = true;
    ws.send('ping');
  }
  const checkTimer = setInterval(check, PING_MS);
  const hurry = () => {
    if (stopped) return;
    if (!ws) { miss = 0; if (retry) open(); return; }
    check();
    setTimeout(() => { if (!stopped && waiting) check(); }, 5000);
  };
  const onOnline = () => hurry();
  const onVisibility = () => { if (!document.hidden) hurry(); };
  addEventListener('online', onOnline);
  document.addEventListener('visibilitychange', onVisibility);

  open();
  return {
    hurry,
    send(data) { if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify(data)); },
    stop() {
      stopped = true;
      clearInterval(checkTimer);
      clearTimeout(retry);
      removeEventListener('online', onOnline);
      document.removeEventListener('visibilitychange', onVisibility);
      try { ws?.close(); } catch (_) { /* すでに閉じている */ }
      ws = null;
    },
  };
}

/** 画像と取り込んだデザイン。中身を変える時は名前も変えるので、一度読めば控えを使い続けられる */
export async function loadFile(key, name) {
  const slot = name.startsWith('image-') ? 'image' : 'pack';
  const kept = await read(slot);
  if (kept?.name === name) return kept.body;
  const res = await fetch(`/api/obs-state?${new URLSearchParams({ key, file: name })}`, { signal: AbortSignal.timeout(30000) });
  if (!res.ok) throw new Error(String(res.status));
  const body = await res.text();
  await write(slot, { name, body });
  return body;
}

/** 回線が切れた状態で開き直しても動くよう、必要なファイルを Service Worker に持たせておく */
export async function keepOffline(paths) {
  if (!('serviceWorker' in navigator)) return;
  try {
    await navigator.serviceWorker.register('/sw.js');
    await navigator.serviceWorker.ready;
    if (!navigator.serviceWorker.controller) {
      await new Promise(done => navigator.serviceWorker.addEventListener('controllerchange', done, { once: true }));
    }
    // 先に開いた別のページが Service Worker を入れていることもあるので、足りないものだけ取りに行く
    await Promise.all(paths.map(async p => { if (!(await caches.match(p))) await fetch(p); }));
  } catch (_) { /* 使えない環境でも表示自体は動く */ }
}
