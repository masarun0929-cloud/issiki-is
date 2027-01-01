import test from 'node:test';
import assert from 'node:assert/strict';
import * as S from '../docs/obs/setlist.js';
import { fold, sizeOf, makeItem, searchHits, isInSetlist } from '../docs/obs/control/model.js';
import { initTools } from '../docs/obs/control/tools.js';
import { initFiles } from '../docs/obs/control/files.js';
import { initObsFit } from '../docs/obs/control/obs-fit.js';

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

const item = (id, at = null) => ({ id, title: id, artist: '', count: null, at });
const el = () => ({
  hidden: false, value: '', textContent: '', onclick: null, onchange: null, onsubmit: null, onpaste: null,
  files: [], selected: false, focused: false,
  select() { this.selected = true; },
  focus() { this.focused = true; },
});

test('control/model: 検索は全角半角をそろえ、曲名の先頭一致と歌唱回数で並べる', () => {
  assert.equal(fold('  ＡＢＣ　ｄｅｆ  '), 'abc def');
  const songs = [
    { title: '夜に駆ける', artist: 'YOASOBI', count: 3, find: fold('夜に駆ける YOASOBI') },
    { title: '夜明け', artist: '別の人', count: 10, find: fold('夜明け 別の人') },
    { title: '千本桜', artist: '黒うさP', count: 1, find: fold('千本桜 黒うさP') },
  ];
  assert.deepEqual(searchHits(songs, '夜').map(s => s.title), ['夜明け', '夜に駆ける']);
  assert.deepEqual(searchHits(songs, ''), []);
  assert.deepEqual(searchHits(songs, '存在しない'), []);
});

test('control/model: 曲の追加はアーティスト名のない行をDBの曲とみなし、同名複数なら推測しない', () => {
  const songs = [
    { title: '夜に駆ける', artist: 'YOASOBI', count: 3, find: '' },
    { title: '花火', artist: 'aiko', count: 1, find: '' },
    { title: '花火', artist: '別の人', count: 2, find: '' },
  ];
  const a = makeItem({ title: '夜に駆ける', artist: '' }, songs, 'id-a');
  assert.deepEqual(a, { id: 'id-a', title: '夜に駆ける', artist: 'YOASOBI', count: 3, at: null });
  const b = makeItem({ title: '花火', artist: '' }, songs, 'id-b');
  assert.deepEqual([b.artist, b.count], ['', null]);
  const c = makeItem({ title: '新しい曲', artist: '' }, songs, 'id-c');
  assert.deepEqual([c.artist, c.count], ['', null]);
  assert.equal(isInSetlist(S.add(S.emptyState(), [a]), { title: '夜に駆ける', artist: 'YOASOBI' }), true);
  assert.equal(isInSetlist(S.add(S.emptyState(), [a]), { title: '夜に駆ける', artist: '別の人' }), false);
  assert.equal(sizeOf({ width: 480, height: 640 }), '幅 480・高さ 640');
  assert.equal(sizeOf(null), '');
});

test('control/tools: まとめて追加と、歌った曲のコピー', async () => {
  const els = {
    import: el(), 'import-text': el(), 'copy-url': el(), copy: el(), 'view-url': el(), log: el(),
  };
  els['view-url'].value = 'https://example.test/obs/view/?key=k';
  const $ = id => els[id];
  const messages = [];
  const updates = [];
  const now = Date.now();
  let state = S.jump(S.add(S.emptyState(), [item('a'), item('b')]), 'a', now - 60000);
  state = { ...state, stamp: true };
  const site = { info: { started: now - 120000 } };
  initTools({
    $, getState: () => state, getSite: () => site,
    update: (op) => { updates.push(op); state = op(state); },
    say: (t) => messages.push(t),
    makeItem: (song) => ({ id: song.title, title: song.title, artist: song.artist, count: null, at: null }),
  });

  els['import-text'].value = '曲A / 歌手\n# コメント\n曲B';
  els.import.onclick();
  assert.equal(updates.length, 1);
  assert.deepEqual(state.items.map(i => i.id), ['a', '曲A', '曲B', 'b']);
  assert.equal(els['import-text'].value, '');
  assert.match(messages.at(-1), /2曲を追加しました/);

  // コピーはクリップボード成功時はログを隠し、失敗時は選択できるよう残す
  await withGlobals({ navigator: { clipboard: { writeText: async () => {} } } }, async () => {
    await els.copy.onclick();
    assert.equal(els.log.value, '0:01:00 a');
    assert.equal(els.log.hidden, true);
  });
  await withGlobals({ navigator: { clipboard: { writeText: async () => { throw new Error('no'); } } }, document: { execCommand: () => false } }, async () => {
    await els.copy.onclick();
    assert.equal(els.log.hidden, false);
    assert.equal(els.log.selected, true);
  });
  await withGlobals({ navigator: { clipboard: { writeText: async () => {} } } }, async () => {
    await els['copy-url'].onclick();
  });
  assert.equal(els['view-url'].selected, true);
});

test('control/files: デザインの取り込みと画像クリアの無駄通信を防ぐ', async () => {
  const els = { pack: el(), image: el(), 'image-clear': el() };
  const $ = id => els[id];
  let state = { packs: [{ id: 'my:old', name: 'テスト', width: 100, height: 100 }], design: 'widget', color: '', alpha: null, imageId: 0 };
  const saved = [], removed = [], previews = [], messages = [];
  const site = {
    saveFile: async (name, body) => { saved.push([name, body]); },
    removeFile: (name) => { removed.push(name); },
  };
  const set = async (patch) => { state = { ...state, ...patch }; };
  initFiles({
    $, getState: () => state, getSite: () => site, set,
    say: (t) => messages.push(t), preview: (id) => previews.push(id), fileOf: (id) => id.replace(':', '-'),
    parsePack: () => ({ name: 'テスト', width: 480, height: 640 }),
  });

  // imageId が 0 の時は何もしない
  await els['image-clear'].onclick();
  assert.deepEqual([saved.length, removed.length], [0, 0]);

  // デザインを取り込むと保存し、同じ名前の古いデザインを消す
  els.pack.files = [{ size: 100, text: async () => '<obs-design></obs-design>' }];
  await els.pack.onchange({ target: els.pack });
  assert.equal(saved.length, 1);
  assert.equal(saved[0][0], fileOfId(saved[0][0]));
  assert.equal(saved[0][1], '<obs-design></obs-design>');
  assert.match(state.design, /^my:[0-9a-f]{16}$/);
  assert.equal(state.packs.length, 1);
  assert.equal(state.packs[0].name, 'テスト');
  assert.deepEqual(removed, ['my-old']);
  assert.deepEqual(previews, [state.design]);
  assert.match(messages.at(-1), /取り込みました/);

  // 画像がある時だけクリアできる
  state = { ...state, imageId: 42 };
  await els['image-clear'].onclick();
  assert.equal(state.imageId, 0);
  assert.deepEqual(removed.at(-1), 'image-42');
});

function fileOfId(id) { return id.replace(':', '-'); }

test('control/obs-fit: OBSの大きさを合わせ、保存した接続情報を消せる', async () => {
  const store = new Map();
  const localStorage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: (k) => store.delete(k),
  };
  const ids = ['obs-login', 'obs-on', 'obs-status', 'obs-port', 'obs-password', 'obs-paste', 'obs-by-hand', 'obs-fit', 'obs-off'];
  const els = Object.fromEntries(ids.map(id => [id, el()]));
  els['obs-port'].value = '4455';
  const $ = id => els[id];
  const messages = [];
  const site = { viewUrl: 'https://example.test/obs/view/?key=k' };

  class WS {
    static OPEN = 1;
    constructor(url) { this.url = url; this.readyState = 0; WS.last = this; queueMicrotask(() => {
      this.readyState = 1;
      this.onopen?.();
      this.onmessage?.({ data: JSON.stringify({ op: 0, d: { authentication: null } }) });
    }); }
    send(raw) {
      const msg = JSON.parse(raw);
      if (msg.op === 1) queueMicrotask(() => this.onmessage?.({ data: JSON.stringify({ op: 2, d: {} }) }));
      if (msg.op === 6) {
        const { requestType, requestId, requestData } = msg.d;
        const respond = (data) => queueMicrotask(() => this.onmessage?.({ data: JSON.stringify({ op: 7, d: { requestId, requestStatus: { result: true }, responseData: data } }) }));
        if (requestType === 'GetInputList') respond({ inputs: [{ inputName: 'X' }] });
        else if (requestType === 'GetInputSettings') respond({ inputSettings: { url: site.viewUrl, width: 100, height: 100 } });
        else respond({});
      }
    }
    close() { this.readyState = 3; }
  }

  await withGlobals({ localStorage, WebSocket: WS }, async () => {
    const obs = initObsFit({
      $, getState: () => ({ design: 'widget' }),
      getDesigns: () => [{ id: 'widget', name: 'W', width: 480, height: 640 }],
      getSite: () => site, say: (t) => messages.push(t),
      sizeOf: (d) => `幅 ${d.width}・高さ ${d.height}`,
    });
    assert.equal(els['obs-login'].hidden, false);
    assert.equal(els['obs-on'].hidden, true);
    const ok = await obs.fitObs({ id: 'widget', name: 'W', width: 480, height: 640 }, '', { port: 4455, password: 'secret' });
    assert.equal(ok, true);
    assert.match(els['obs-status'].textContent, /OBSの大きさも合わせました/);
    els['obs-off'].onclick();
    assert.equal(obs.saved(), null);
    assert.equal(els['obs-on'].hidden, true);
  });
});

test('お気に入り: 付け外しが残り、壊れた保存や別のタブの変更でも失わない', async () => {
  const { createFavorites } = await import('../docs/obs/control/favorites.js');
  const data = new Map();
  const storage = { getItem: (k) => data.get(k) ?? null, setItem: (k, v) => { data.set(k, v); } };
  const a = createFavorites(storage), b = createFavorites(storage);
  assert.equal(a.toggle('station'), true);
  assert.equal(b.toggle('my:abc'), true);
  assert.deepEqual([a.has('station'), a.has('my:abc'), a.has('widget')], [true, true, false]);
  assert.equal(a.toggle('station'), false);
  assert.deepEqual([b.has('station'), b.has('my:abc')], [false, true]);
  for (const broken of ['{', '{"a":1}', 'null', '[1,null]']) {
    data.set(a.key, broken);
    assert.equal(a.has('station'), false);
  }
  assert.equal(a.toggle('station'), true);
  assert.deepEqual(JSON.parse(data.get(a.key)), ['station']);
});
