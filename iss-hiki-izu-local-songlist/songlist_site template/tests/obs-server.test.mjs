import test from 'node:test';
import assert from 'node:assert/strict';
import { onRequest } from '../functions/api/admin/[[path]].js';
import { onRequestGet } from '../functions/api/obs-state.js';
import { createD1 } from './helpers/d1.mjs';
import { Room } from '../obs-relay/room.js';
import { createStore } from '../docs/obs/store.js';
import * as S from '../docs/obs/setlist.js';

/** 中継役の代わり。sent は、つながっている画面に届いた知らせ */
function makeEnv() {
  const data = new Map(), sent = [], here = { views: 0, kicked: 0 };
  const storage = {
    get: async (k) => structuredClone(data.get(k)),
    put: async (k, v) => { data.set(k, structuredClone(v)); },
    delete: async (ks) => { for (const k of ks) data.delete(k); },
    list: async ({ prefix }) => new Map([...data].filter(([k]) => k.startsWith(prefix)).sort(([a], [b]) => (a < b ? -1 : 1))),
  };
  const room = new Room({ storage, send: (t) => sent.push(JSON.parse(t)), views: () => here.views, kick: () => { here.kicked += 1; } });
  return { room, sent, here, DB: createD1(), OBS_ROOM: { idFromName: (n) => n, get: () => ({ fetch: (r) => room.handle(r) }) }, ADMIN_TOKEN: 'a', STREAMER_TOKEN: 's' };
}
const logins = new WeakMap();
async function admin(env, path, body, token = 's') {
  if (token === 's' && path !== 'session') {
    if (!logins.has(env.DB)) logins.set(env.DB, (await admin(env, 'session', {})).token);
    token = logins.get(env.DB);
  }
  const res = await onRequest({ env, params: { path: path.split('/') }, request: new Request('http://x/', { method: body ? 'POST' : 'GET', headers: { 'x-admin-token': token }, body: body && JSON.stringify(body) }) });
  return { status: res.status, ...(await res.json()) };
}
async function view(env, q) {
  const res = await onRequestGet({ env, request: new Request(`http://x/?${new URLSearchParams(q)}`) });
  const text = await res.text();
  return { status: res.status, text, ...(text.startsWith('{') ? JSON.parse(text) : {}) };
}
const item = (id) => ({ id, title: id, artist: '', count: null, at: null });
const ids = (s) => s.items.map((it) => it.id).join('');
const make = (...t) => S.add(S.emptyState(), t.map(item));

test('配信者の合言葉では、歌枠の上書き・編集・削除はできない', async () => {
  const env = makeEnv();
  for (const p of ['streams', 'streams/1', 'streams/1/setlist', 'streams/1/delete', 'timestamps/bulk', 'static-data/generate']) assert.equal((await admin(env, p, {})).status, 401, p);
});
test('OBSのURLでは読めるだけ。合言葉が違えば読めず、変えれば前のURLも使えなくなる', async () => {
  const env = makeEnv();
  const { key, rev, state } = await admin(env, 'obs-state');
  assert.equal(state, null);
  assert.equal((await admin(env, 'obs-state', undefined, 'ng')).status, 401);
  assert.equal((await admin(env, 'obs-state', { base: rev, state: make('a') }, key)).status, 401);
  assert.equal((await view(env, { key: 'ng' })).status, 401);
  await admin(env, 'obs-state', { base: rev, state: make('a') });
  assert.equal(ids((await view(env, { key })).state), 'a');
  assert.equal((await view({ ...env, STREAMER_TOKEN: 'new' }, { key })).status, 401);
});
test('知らせが飛ぶのは変わった時だけで、読むだけでは飛ばない', async () => {
  const env = makeEnv();
  const { key, rev } = await admin(env, 'obs-state');
  await view(env, { key });
  assert.equal(env.sent.length, 0);
  const saved = await admin(env, 'obs-state', { base: rev, state: make('z') });
  assert.equal(env.sent.length, 1);
  assert.deepEqual([env.sent[0].rev, ids(env.sent[0].state)], [saved.rev, 'z']);
  assert.equal((await admin(env, 'obs-state', { base: rev, state: make('y') })).conflict, true);
  assert.equal(env.sent.length, 1);
  assert.equal(JSON.parse(await env.room.hello(saved.rev)).state, undefined);
  assert.equal(ids(JSON.parse(await env.room.hello(rev)).state), 'z');
});
test('OBSで開いたことと配信開始の時刻が、操作画面に伝わる', async () => {
  const env = makeEnv();
  await env.room.start(Date.now() - 3 * 86400e3);
  await env.room.start(NaN);
  assert.equal(env.sent.length, 0);
  const start = Date.now() - 5000;
  env.here.views = 1;
  await env.room.start(start);
  await env.room.start(start);   // つなぎ直すたびに、同じ時刻が届く
  assert.deepEqual(env.sent.map(({ started, views }) => [started, views]), [[start, 1]]);
});
test('画像は分けて送ってもつながり、おかしな名前や大きすぎるものは断る', async () => {
  const env = makeEnv();
  const { key } = await admin(env, 'obs-state');
  await admin(env, 'obs-file', { name: 'image-1', part: 1, body: 'い' });
  await admin(env, 'obs-file', { name: 'image-1', part: 0, body: 'あ' });
  assert.equal((await view(env, { key, file: 'image-1' })).text, 'あい');
  for (const bad of [{ name: '../x', part: 0, body: 'a' }, { name: 'a', part: 99, body: 'a' }, { name: 'a', part: 0, body: 'a'.repeat(600001) }]) assert.equal((await admin(env, 'obs-file', bad)).status, 400);
  await admin(env, 'obs-file', { name: 'image-1', remove: true });
  assert.equal((await view(env, { key, file: 'image-1' })).status, 404);
});

/** 2つの画面が同じサーバーにつながっている状態を作る */
async function open(env, hook = (f) => f()) {
  const store = createStore({ retry: 1, onChange() {}, post: (body) => hook(async () => { const r = await admin(env, 'obs-state', body); if (r.status !== 200) throw r; return r; }) });
  store.receive(await admin(env, 'obs-state'));
  return store;
}
test('2つの画面で同時に変えても、両方の変更が残る', async () => {
  const env = makeEnv();
  const pc = await open(env), phone = await open(env);
  await pc.update(S.ops.add([item('a'), item('b'), item('c')], 1));
  await Promise.all([pc.update(S.ops.order(['c', 'a', 'b'])), phone.update(S.ops.add([item('d')], 1))]);
  phone.receive(await admin(env, 'obs-state')); pc.receive(await admin(env, 'obs-state'));
  assert.equal(ids(pc.view()), 'cabd');
  assert.equal(ids(phone.view()), 'cabd');
});
test('返事が届かず送り直しても、2曲進んだり二重に入ったりしない', async () => {
  const env = makeEnv();
  let lose = 0;
  const pc = await open(env, async (f) => { const r = await f(); if (lose-- > 0) throw new Error('返事が届かない'); return r; });
  await pc.update(S.ops.add([item('a'), item('b'), item('c')], 1));
  lose = 1; await pc.update(S.ops.next(pc.view(), 10));
  assert.equal(pc.view().cur, 'a');
  lose = 1; await pc.update(S.ops.next(pc.view(), 20));
  assert.equal(pc.view().cur, 'b');
  lose = 1; await pc.update(S.ops.back(pc.view()));
  assert.equal(pc.view().cur, 'a');
  lose = 1; await pc.update(S.ops.add([item('d')], 30));
  assert.equal(ids((await admin(env, 'obs-state')).state), 'adbc');
});
test('続けて押した操作は、つながらない間も順番どおり残る', async () => {
  const env = makeEnv();
  let down = 3;
  const pc = await open(env, (f) => { if (down-- > 0) throw new Error('回線'); return f(); });
  pc.update(S.ops.add([item('a'), item('b')], 1));
  pc.update(S.ops.next(pc.view(), 10));
  pc.update(S.ops.next(pc.view(), 20));
  assert.equal(pc.view().cur, 'b');
  while (pc.busy) await new Promise((r) => setTimeout(r, 5));
  assert.equal((await admin(env, 'obs-state')).state.cur, 'b');
});
test('セトリ制作の一覧の変化を、足す・消す・並べ替えに分ける', () => {
  const apply = (s, before, after, added = []) => S.diffOps([...before], [...after], added.map(item), 50).reduce((x, op) => op(x), s);
  assert.equal(ids(apply(make('a', 'b', 'c'), 'abc', 'cb')), 'cb');
  assert.equal(S.diffOps(['a'], ['a'], [], 1).length, 0);
  const live = S.next(make('a', 'b', 'c'), 10);
  assert.equal(ids(apply(live, 'abc', 'abcd', ['d'])), 'adbc');           // 配信中の追加は次の曲へ
  assert.equal(ids(apply(make('a', 'x', 'b'), 'ab', 'ba')), 'bxa');       // 他の画面が足した x は動かさない
});

test('画像のパーツはstorageの返却順に頼らず、キー順に結合する', async () => {
  const map = new Map([['file/image-1/01', 'い'], ['file/image-1/00', 'あ']]);
  const storage = { list: async ({ prefix }) => new Map([...map].filter(([k]) => k.startsWith(prefix))) };
  const room = new Room({ storage, send() {}, views: () => 0 });
  assert.equal(await room.readFile('image-1'), 'あい');
  assert.equal(await room.readFile('../x'), '');
});

test('OBS閲覧キーを再発行すると古いURLはすぐ使えなくなる', async () => {
  const env = makeEnv();
  const first = await admin(env, 'obs-state');
  assert.equal((await view(env, { key: first.key })).status, 200);
  const rotated = await admin(env, 'obs-key', {});
  assert.equal(rotated.status, 200);
  assert.notEqual(rotated.key, first.key);
  assert.equal((await view(env, { key: first.key })).status, 401);
  assert.equal(env.here.kicked, 1);     // つながったままの画面も切る
  assert.equal((await view(env, { key: rotated.key })).status, 200);
  assert.equal((await admin(env, 'obs-state')).key, rotated.key);
  // 権限のないトークンでは再発行できない
  assert.equal((await admin(env, 'obs-key', {}, 'ng')).status, 401);
});

test('中継役に届かない時は、正しいURLを「古い」と断らない', async () => {
  const env = makeEnv();
  const { key } = await admin(env, 'obs-state');
  env.OBS_ROOM.get = () => ({ fetch: async () => new Response('', { status: 503 }) });
  assert.equal((await view(env, { key })).status, 500);
});

test('OBS_TOKEN: 操作パネル用の合言葉を分け、OBS閲覧URLもOBS_TOKENに紐づく', async () => {
  const env = { ...makeEnv(), OBS_TOKEN: 'o' };
  const loginRaw = async (pass) => {
    const res = await onRequest({ env, params: { path: ['session'] }, request: new Request('http://x/', { method: 'POST', headers: { 'x-admin-token': pass, 'content-type': 'application/json' }, body: '{}' }) });
    return (await res.json()).token;
  };
  const streamer = await loginRaw('s');
  const obs = await loginRaw('o');
  assert.equal((await admin(env, 'obs-state', undefined, streamer)).status, 401); // 配信者メニューの合言葉では操作パネル不可
  const state = await admin(env, 'obs-state', undefined, obs);
  assert.equal(state.status, 200);
  assert.equal((await view(env, { key: state.key })).status, 200);
  // STREAMER_TOKEN を変えても、OBS_TOKEN が別なら閲覧URLは無効にならない
  assert.equal((await view({ ...env, STREAMER_TOKEN: 's2' }, { key: state.key })).status, 200);
  // OBS_TOKEN を変えると閲覧URLは無効になる
  assert.equal((await view({ ...env, OBS_TOKEN: 'o2' }, { key: state.key })).status, 401);
});
