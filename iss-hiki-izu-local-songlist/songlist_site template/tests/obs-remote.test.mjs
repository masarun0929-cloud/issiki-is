import test from 'node:test';
import assert from 'node:assert/strict';
import { connect } from '../docs/obs/remote.js';
import * as S from '../docs/obs/setlist.js';

const item = (id) => ({ id, title: id, artist: '', count: null, at: null });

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

function fakeBackend() {
  const state = { rev: 1, state: null, started: 0, views: 0, key: 'k1' };
  const posts = [];
  const files = [];
  const good = new Set(['good']);
  const fetch = async (url, init = {}) => {
    const u = new URL(url, 'https://example.test');
    const method = init.method || 'GET';
    const token = init.headers?.['x-admin-token'];
    if (u.pathname.startsWith('/api/admin/')) {
      if (!good.has(token)) return new Response(JSON.stringify({ error: 'bad token' }), { status: 401 });
      if (u.pathname === '/api/admin/obs-state' && method === 'GET') {
        return new Response(JSON.stringify({ ...state }), { status: 200 });
      }
      if (u.pathname === '/api/admin/obs-state' && method === 'POST') {
        const body = JSON.parse(init.body);
        posts.push(body);
        if (body.base !== state.rev) {
          return new Response(JSON.stringify({ conflict: true, rev: state.rev, state: state.state, started: state.started, views: state.views }), { status: 200 });
        }
        state.rev += 1;
        state.state = body.state;
        return new Response(JSON.stringify({ rev: state.rev }), { status: 200 });
      }
      if (u.pathname === '/api/admin/obs-key' && method === 'POST') {
        state.key = 'newkey';
        return new Response(JSON.stringify({ ok: true, key: 'newkey' }), { status: 200 });
      }
      if (u.pathname === '/api/admin/obs-file' && method === 'POST') {
        const body = JSON.parse(init.body);
        files.push(body);
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      }
    }
    if (u.pathname === '/api/obs-state' && method === 'GET') {
      if (u.searchParams.get('key') !== state.key) return new Response('{}', { status: 401 });
      return new Response(JSON.stringify({ ...state }), { status: 200 });
    }
    return new Response('not found', { status: 404 });
  };
  return { state, posts, files, good, fetch };
}

function fakeSocketEnv() {
  const sockets = [];
  class WS {
    static OPEN = 1;
    constructor(url) { this.url = url; this.readyState = 0; this.sent = []; sockets.push(this); }
    send(d) { this.sent.push(d); }
    close() { this.readyState = 3; }
  }
  return { WS, sockets };
}

test('connect: 合言葉でつなぎ、状態の変更を送り、OBS用URLを返す', async () => {
  const backend = fakeBackend();
  const { WS, sockets } = fakeSocketEnv();
  const changes = [];
  const infos = [];
  const events = { online: [], visibility: [] };
  await withGlobals({
    fetch: backend.fetch,
    WebSocket: WS,
    location: { origin: 'https://example.test', href: 'https://example.test/obs/' },
    document: {
      hidden: false,
      addEventListener: (n, f) => { if (n === 'visibilitychange') events.visibility.push(f); },
      removeEventListener() {},
    },
    addEventListener: (n, f) => { if (n === 'online') events.online.push(f); },
    removeEventListener() {},
    setInterval: () => 1,
    clearInterval: () => {},
  }, async () => {
    const site = await connect({
      token: 'good',
      onChange: (s) => changes.push(s),
      onInfo: (i) => infos.push({ ...i }),
    });
    assert.equal(site.viewUrl, 'https://example.test/obs/view/?key=k1');
    assert.deepEqual(site.info, { trouble: '', expired: false, seen: false, started: 0 });
    assert.equal(infos.length >= 1, true);
    assert.equal(sockets.length, 1);
    assert.match(sockets[0].url, /^wss:\/\/example\.test\/api\/obs-state\?key=k1&rev=1$/);

    await site.store.update(S.ops.add([item('a'), item('b')], 10));
    assert.equal(backend.posts.length, 1);
    assert.equal(backend.posts[0].base, 1);
    assert.equal(backend.state.rev, 2);
    assert.equal(backend.state.state.items.map(i => i.id).join(''), 'ab');
    assert.equal(changes.at(-1).items.length, 2);

    // 別画面の変更が WebSocket から届く
    sockets[0].readyState = 1;
    sockets[0].onmessage({ data: JSON.stringify({ rev: 3, state: S.add(S.emptyState(), [item('x')]), started: 5, views: 1 }) });
    assert.equal(site.store.rev, 3);
    assert.equal(site.store.view().items[0].id, 'x');
    assert.equal(site.info.seen, true);
    assert.equal(site.info.started, 5);

    // 大きなファイルは分けて送る
    await site.saveFile('image-1', 'a'.repeat(500001));
    assert.equal(backend.files.length, 2);
    assert.deepEqual(backend.files.map(f => [f.name, f.part, f.body.length]), [
      ['image-1', 0, 500000], ['image-1', 1, 1],
    ]);
    await site.removeFile('image-1');
    assert.equal(backend.files.at(-1).remove, true);

    // 閲覧キーの再発行で viewUrl が新しいキーに変わる
    const newUrl = await site.rotateKey();
    assert.equal(newUrl, 'https://example.test/obs/view/?key=newkey');
    assert.equal(site.viewUrl, newUrl);

    site.stop();
    assert.equal(sockets[0].readyState, 3);
  });
});

test('connect: 合言葉が違えば status 401 の例外になる', async () => {
  const backend = fakeBackend();
  await withGlobals({
    fetch: backend.fetch,
    WebSocket: fakeSocketEnv().WS,
    location: { origin: 'https://example.test', href: 'https://example.test/obs/' },
    document: { hidden: false, addEventListener() {}, removeEventListener() {} },
    addEventListener() {},
    removeEventListener() {},
    setInterval: () => 1,
    clearInterval: () => {},
  }, async () => {
    await assert.rejects(
      () => connect({ token: 'bad', onChange() {}, onInfo() {} }),
      (err) => err.status === 401,
    );
  });
});

test('connect: 切れても、ログインし直せば送れていない操作から続き、作り直されたURLにもつなぎ直す', async () => {
  const backend = fakeBackend();
  const { WS, sockets } = fakeSocketEnv();
  const wait = () => new Promise((r) => setTimeout(r, 20));
  await withGlobals({
    fetch: backend.fetch,
    WebSocket: WS,
    location: { origin: 'https://example.test', href: 'https://example.test/obs/' },
    document: { hidden: false, addEventListener() {}, removeEventListener() {} },
    addEventListener() {},
    removeEventListener() {},
    setInterval: () => 1,
    clearInterval: () => {},
  }, async () => {
    const site = await connect({ token: 'good', onChange() {} });
    // 別の画面でURLが作り直され、古い接続が切られた
    backend.state.key = 'k2';
    sockets[0].onclose();
    await wait();
    assert.match(sockets.at(-1).url, /key=k2&/);
    assert.deepEqual([site.info.expired, site.viewUrl], [false, 'https://example.test/obs/view/?key=k2']);

    // ログインが切れた
    backend.good.clear();
    await site.store.update(S.ops.add([item('a')], 10));
    assert.equal(site.info.expired, true);
    assert.equal(backend.state.state, null);
    assert.equal(site.store.view().items.length, 1);

    backend.good.add('next');
    await site.relogin('next');
    await wait();
    assert.deepEqual([site.info.expired, site.info.trouble, backend.state.state.items.length], [false, '', 1]);
    site.stop();
  });
});

test('connect: 別のタブでログアウトされたら、このタブもログイン切れになる', async () => {
  const backend = fakeBackend();
  const { WS } = fakeSocketEnv();
  const storage = [];
  await withGlobals({
    fetch: backend.fetch,
    WebSocket: WS,
    location: { origin: 'https://example.test', href: 'https://example.test/obs/' },
    document: { hidden: false, addEventListener() {}, removeEventListener() {} },
    addEventListener: (name, fn) => { if (name === 'storage') storage.push(fn); },
    removeEventListener() {},
    setInterval: () => 1,
    clearInterval: () => {},
  }, async () => {
    const site = await connect({ token: 'good', onChange() {} });
    assert.equal(site.info.expired, false);
    storage.forEach(fn => fn({ key: 'izu-obs-login', newValue: null }));
    assert.equal(site.info.expired, true);
    assert.match(site.info.trouble, /ログインが切れました/);
    site.stop();
  });
});
