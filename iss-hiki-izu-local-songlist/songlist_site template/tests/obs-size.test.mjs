import test from 'node:test';
import assert from 'node:assert/strict';
import { asPassword, saved, save, fitSource } from '../docs/obs/obs-size.js';

function withLocalStorage(run) {
  const store = new Map();
  const prev = globalThis.localStorage;
  globalThis.localStorage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: (k) => store.delete(k),
  };
  return Promise.resolve(run(store)).finally(() => { globalThis.localStorage = prev; });
}

test('OBSのパスワードとして使える文字列だけを受け取る', () => {
  assert.equal(asPassword('  abcdef123456  '), 'abcdef123456');
  assert.equal(asPassword('https://example.com/abc'), '');
  assert.equal(asPassword('abc'), '');
  assert.equal(asPassword('日本語のパスワード'), '');
  assert.equal(asPassword('abc def ghi'), '');
  assert.equal(asPassword(''), '');
});

test('OBSの接続情報を保存して読み出し、nullで消せる', () => withLocalStorage(() => {
  assert.equal(saved(), null);
  save({ port: 4455, password: 'secret123' });
  assert.deepEqual(saved(), { port: 4455, password: 'secret123' });
  save(null);
  assert.equal(saved(), null);
  // 壊れた保存値でも落ちない
  localStorage.setItem('obs-websocket', '{broken');
  assert.equal(saved(), null);
}));

/** OBS WebSocket のやり取りを再現するテスト用クライアント */
function fakeObs({ authentication = true, inputs = [], settings = {}, closeCode = null } = {}) {
  const calls = [];
  const sent = [];
  class FakeSocket {
    static OPEN = 1;
    constructor(url) {
      this.url = url;
      this.readyState = 0;
      FakeSocket.last = this;
      queueMicrotask(() => {
        if (closeCode) { this.onclose?.({ code: closeCode }); return; }
        this.readyState = 1;
        this.onopen?.();
        this.onmessage?.({ data: JSON.stringify({
          op: 0,
          d: { authentication: authentication ? { salt: 'salt', challenge: 'challenge' } : null },
        }) });
      });
    }
    send(raw) {
      const msg = JSON.parse(raw);
      sent.push(msg);
      if (msg.op === 1) {
        queueMicrotask(() => this.onmessage?.({ data: JSON.stringify({ op: 2, d: { negotiatedRpcVersion: 1 } }) }));
      }
      if (msg.op === 6) {
        const { requestType, requestId, requestData } = msg.d;
        calls.push({ requestType, requestData });
        const respond = (data = {}) => queueMicrotask(() => this.onmessage?.({ data: JSON.stringify({
          op: 7,
          d: { requestId, requestStatus: { result: true, code: 100 }, responseData: data },
        }) }));
        if (requestType === 'GetInputList') respond({ inputs });
        else if (requestType === 'GetInputSettings') respond({ inputSettings: settings[requestData.inputName] || {} });
        else respond({});
      }
    }
    close() { this.readyState = 3; }
  }
  return { FakeSocket, calls, sent };
}

async function withSocket(fake, run) {
  const prev = globalThis.WebSocket;
  globalThis.WebSocket = fake.FakeSocket;
  try { return await run(); } finally { globalThis.WebSocket = prev; }
}

test('fitSource: 同じキーのブラウザソースだけを見つけ、大きさが違えば直す', async () => {
  const mine = 'https://example.test/obs/view/?key=k1';
  const fake = fakeObs({
    inputs: [{ inputName: 'A' }, { inputName: 'B' }, { inputName: 'C' }, { inputName: 'D' }],
    settings: {
      A: { url: 'https://example.test/obs/view/?key=k1', width: 100, height: 100 },
      B: { url: 'https://example.test/obs/view/?key=k2', width: 100, height: 100 },
      C: { url: 'https://example.test/obs/view/?key=k1&design=widget', width: 100, height: 100 },
      D: { url: mine, width: 480, height: 640 },
    },
  });
  const found = await withSocket(fake, () => fitSource({ port: 4455, password: 'secret' }, mine, { width: 480, height: 640 }));
  assert.equal(found, 2); // A と D（D は大きさ一致なので設定変更なし）
  const sets = fake.calls.filter(c => c.requestType === 'SetInputSettings');
  assert.equal(sets.length, 1);
  assert.deepEqual(sets[0].requestData, { inputName: 'A', inputSettings: { width: 480, height: 640 }, overlay: true });
  // 認証情報は OBS の方式（SHA256 の二重）で送る
  const hello = fake.sent.find(m => m.op === 1);
  assert.equal(hello.d.rpcVersion, 1);
  assert.equal(typeof hello.d.authentication, 'string');
  assert.equal(hello.d.authentication.length > 0, true);
  // 接続先は 127.0.0.1
  assert.equal(fake.FakeSocket.last.url, 'ws://127.0.0.1:4455'.replace('127.0.0.1', '127.0.0.1'));
});

test('fitSource: 認証なしのOBSにもつながる', async () => {
  const fake = fakeObs({ authentication: false, inputs: [] });
  const found = await withSocket(fake, () => fitSource({ port: 4455, password: 'secret' }, 'https://example.test/obs/view/?key=k', { width: 480, height: 640 }));
  assert.equal(found, 0);
  const hello = fake.sent.find(m => m.op === 1);
  assert.equal('authentication' in hello.d, false);
});

test('fitSource: パスワード違い・OBS未起動は分かりやすいエラーになる', async () => {
  const badPass = fakeObs({ closeCode: 4009 });
  await assert.rejects(
    () => withSocket(badPass, () => fitSource({ port: 4455, password: 'wrong' }, 'https://example.test/obs/view/?key=k', { width: 480, height: 640 })),
    /パスワードが違う/,
  );
  const noObs = fakeObs({ closeCode: 1006 });
  await assert.rejects(
    () => withSocket(noObs, () => fitSource({ port: 4455, password: 'secret' }, 'https://example.test/obs/view/?key=k', { width: 480, height: 640 })),
    /OBSにつながりません/,
  );
});
