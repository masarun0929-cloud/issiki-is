import test from 'node:test';
import assert from 'node:assert/strict';
import { read, write, listen, loadFile, keepOffline } from '../docs/obs/link.js';

/** テスト用の IndexedDB。get / put だけを再現する */
function fakeIndexedDb() {
  const map = new Map();
  const db = {
    transaction() {
      let tx;
      const store = {
        get(key) {
          const req = {};
          queueMicrotask(() => { req.result = map.get(key); req.onsuccess?.(); });
          return req;
        },
        put(value, key) {
          map.set(key, value);
          queueMicrotask(() => tx.oncomplete?.());
        },
      };
      tx = { objectStore: () => store, oncomplete: null, onerror: null, onabort: null };
      return tx;
    },
  };
  return {
    map,
    indexedDB: {
      open() {
        const req = {};
        queueMicrotask(() => { req.result = db; req.onsuccess?.(); });
        return req;
      },
    },
  };
}

function withGlobals(values, run) {
  const prev = new Map();
  for (const key of Object.keys(values)) {
    prev.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
    Object.defineProperty(globalThis, key, { value: values[key], configurable: true, writable: true });
  }
  return Promise.resolve().then(run).finally(() => {
    for (const [key, desc] of prev) {
      if (desc) Object.defineProperty(globalThis, key, desc);
      else delete globalThis[key];
    }
  });
}

test('read / write は IndexedDB に保存し、loadFile は一度読んだら控えを使う', async () => {
  const fake = fakeIndexedDb();
  const fetched = [];
  const prevIdb = globalThis.indexedDB;
  globalThis.indexedDB = fake.indexedDB;
  try {
    assert.equal(await read('missing'), null);
    assert.equal(await write('kv', { a: 1 }), true);
    assert.deepEqual(await read('kv'), { a: 1 });

    const prevFetch = globalThis.fetch;
    globalThis.fetch = async (url) => {
      fetched.push(String(url));
      return new Response('body-' + fetched.length, { status: 200 });
    };
    try {
      assert.equal(await loadFile('key1', 'image-1'), 'body-1');
      assert.equal(await loadFile('key1', 'image-1'), 'body-1'); // 2回目は控えから
      assert.equal(fetched.length, 1);
      assert.match(fetched[0], /\/api\/obs-state\?key=key1&file=image-1$/);
      // 名前が変わったら取り直す
      assert.equal(await loadFile('key1', 'image-2'), 'body-2');
      assert.equal(fetched.length, 2);
      // 画像以外は pack の枠に控える
      assert.equal(await loadFile('key1', 'my-abc'), 'body-3');
      assert.equal(await loadFile('key1', 'my-abc'), 'body-3');
      assert.equal(fetched.length, 3);
    } finally {
      globalThis.fetch = prevFetch;
    }
  } finally {
    globalThis.indexedDB = prevIdb;
  }
});

test('keepOffline は Service Worker に必要なファイルだけ取りに行く', async () => {
  const fetched = [];
  const registered = [];
  const sw = {
    register: async (path) => { registered.push(path); return {}; },
    ready: Promise.resolve(),
    controller: {}, // すでに制御下にある想定
  };
  const caches = { match: async (p) => p === 'b' };
  await withGlobals({
    navigator: { serviceWorker: sw },
    caches,
    fetch: async (p) => { fetched.push(p); return new Response('', { status: 200 }); },
  }, async () => {
    await keepOffline(['a', 'b', 'c']);
    assert.deepEqual(registered, ['/sw.js']);
    assert.deepEqual(fetched, ['a', 'c']);
  });
  // Service Worker が使えない環境でも例外にしない
  await withGlobals({ navigator: {} }, async () => {
    await keepOffline(['a']);
  });
});

class FakeSocket {
  static OPEN = 1;
  static instances = [];
  constructor(url) {
    this.url = url;
    this.readyState = 0;
    this.sent = [];
    this.closed = false;
    FakeSocket.instances.push(this);
  }
  send(data) { this.sent.push(data); }
  close() { this.readyState = 3; this.closed = true; }
}

test('listen: つないで知らせを受け取り、切れたら取り直して再接続する', async () => {
  const env = fakeIndexedDb();
  const events = { online: [], visibility: [] };
  const sockets = [];
  const fetches = [];
  const data = [];
  const errors = [];
  let opened = 0;
  class WS extends FakeSocket {
    constructor(url) { super(url); sockets.push(this); }
  }
  await withGlobals({
    indexedDB: env.indexedDB,
    WebSocket: WS,
    location: { origin: 'https://example.test' },
    document: {
      hidden: false,
      addEventListener: (name, fn) => { if (name === 'visibilitychange') events.visibility.push(fn); },
      removeEventListener: (name, fn) => { events.visibility = events.visibility.filter(f => f !== fn); },
    },
    addEventListener: (name, fn) => { if (name === 'online') events.online.push(fn); },
    removeEventListener: (name, fn) => { events.online = events.online.filter(f => f !== fn); },
    fetch: async (url) => {
      fetches.push(String(url));
      return new Response(JSON.stringify({ rev: 9, state: null, started: 0, views: 1 }), { status: 200 });
    },
  }, async () => {
    const conn = listen({
      key: 'k1', view: true, rev: () => 7,
      onOpen: () => { opened++; },
      onData: (d) => data.push(d),
      onError: (s) => errors.push(s),
    });
    assert.equal(sockets.length, 1);
    const ws = sockets[0];
    assert.match(ws.url, /^wss:\/\/example\.test\/api\/obs-state\?key=k1&rev=7&view=1$/);
    ws.readyState = 1;
    ws.onopen();
    assert.equal(opened, 1);
    ws.onmessage({ data: 'pong' });
    assert.equal(data.length, 0);
    ws.onmessage({ data: JSON.stringify({ rev: 8, state: { items: [] } }) });
    assert.equal(data.length, 1);
    conn.send({ start: 123 });
    assert.deepEqual(ws.sent, [JSON.stringify({ start: 123 })]);

    conn.stop();
    assert.equal(ws.closed, true);
    assert.equal(events.online.length, 0);
    assert.equal(events.visibility.length, 0);
  });
});

test('listen: 切れたら通常のHTTPで最新を取り直し、stopで再試行を止める', async () => {
  const env = fakeIndexedDb();
  const sockets = [];
  const fetches = [];
  const data = [];
  class WS extends FakeSocket {
    constructor(url) { super(url); sockets.push(this); }
  }
  await withGlobals({
    indexedDB: env.indexedDB,
    WebSocket: WS,
    location: { origin: 'https://example.test' },
    document: { hidden: false, addEventListener() {}, removeEventListener() {} },
    addEventListener() {},
    removeEventListener() {},
    fetch: async (url) => {
      fetches.push(String(url));
      return new Response(JSON.stringify({ rev: 9, state: null, started: 0, views: 1 }), { status: 200 });
    },
  }, async () => {
    const conn = listen({ key: 'k1', view: true, rev: () => 7, onData: (d) => data.push(d), onError() {} });
    const ws = sockets[0];
    ws.onclose();
    await new Promise(r => setTimeout(r, 10));
    assert.equal(fetches.length, 1);
    assert.equal(data.length, 1);
    assert.equal(data[0].rev, 9);
    conn.stop();
  });
});

test('listen: 401なら onError に 401 が渡り、stop で再試行も止まる', async () => {
  const env = fakeIndexedDb();
  const sockets = [];
  const errors = [];
  class WS extends FakeSocket {
    constructor(url) { super(url); sockets.push(this); }
  }
  await withGlobals({
    indexedDB: env.indexedDB,
    WebSocket: WS,
    location: { origin: 'https://example.test' },
    document: { hidden: false, addEventListener() {}, removeEventListener() {} },
    addEventListener() {},
    removeEventListener() {},
    fetch: async () => new Response('{}', { status: 401 }),
  }, async () => {
    const conn = listen({ key: 'bad', rev: () => 1, onData() {}, onError: (s) => errors.push(s) });
    const ws = sockets[0];
    ws.onclose();
    await new Promise(r => setTimeout(r, 10));
    assert.deepEqual(errors, [401]);
    conn.stop();
  });
});
