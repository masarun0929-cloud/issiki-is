/**
 * 管理API（歌枠・開始時刻・リアルライブ・キー参照・静的データ生成）のテスト。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createD1 } from './helpers/d1.mjs';
import { onRequest as adminApi } from '../functions/api/admin/[[path]].js';

const schema = readFileSync(new URL('../d1/schema.sql', import.meta.url), 'utf8');

async function makeEnv(extra = {}) {
  const DB = createD1();
  await DB.exec(schema);
  return { DB, ADMIN_TOKEN: 'admin-token', STREAMER_TOKEN: 'streamer-token', ...extra };
}

const tokens = new WeakMap();
async function signIn(env) {
  if (tokens.has(env)) return tokens.get(env);
  const res = await call(env, 'POST', 'session', { body: {}, token: 'admin-token', raw: true });
  tokens.set(env, res.token);
  return res.token;
}

async function call(env, method, path, { body, token, raw } = {}) {
  if (!raw) token = token || await signIn(env);
  const [pathname, query] = path.split('?');
  const request = new Request(`https://example.test/${path}`, {
    method,
    headers: { ...(body !== undefined && { 'content-type': 'application/json' }), ...(token && { 'x-admin-token': token }) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const res = await adminApi({ request, env, params: { path: pathname ? pathname.split('/') : [] } });
  const text = await res.text();
  let json = {};
  try { json = text ? JSON.parse(text) : {}; } catch { json = { text }; }
  return { status: res.status, ...json };
}

test('歌枠: プレビュー→登録→一覧→編集→セトリ置換→削除', async () => {
  const env = await makeEnv();
  const preview = await call(env, 'POST', 'preview-stream', { body: { channelCode: 'new', songsText: '夜に駆ける / YOASOBI | +2 | J-POP\n新しい曲' } });
  assert.equal(preview.status, 200);
  assert.deepEqual(preview.songs.map((s) => [s.title, s.artist, s.displayKey, s.match]), [
    ['夜に駆ける', 'YOASOBI', '+2', 'new'],
    ['新しい曲', '', '', 'new'],
  ]);

  const added = await call(env, 'POST', 'streams', {
    body: { channelCode: 'new', streamedOn: '2026-05-03', title: '五月の歌枠', url: 'https://example.test/live/1', songsText: '夜に駆ける / YOASOBI | +2 | J-POP\n新しい曲' },
  });
  assert.equal(added.status, 200);
  assert.equal(added.songCount, 2);
  const streamId = added.streamId;

  const list = await call(env, 'GET', 'streams?channel=new');
  assert.equal(list.status, 200);
  assert.deepEqual(list.streams.map((s) => [s.id, s.title, s.songCount, s.channelCode]), [[streamId, '五月の歌枠', 2, 'new']]);

  const edit = await call(env, 'GET', `streams/${streamId}/songs`);
  assert.equal(edit.status, 200);
  assert.match(edit.songsText, /夜に駆ける \/ YOASOBI \| \+2 \| J-POP/);

  const updated = await call(env, 'POST', `streams/${streamId}`, {
    body: { streamedOn: '2026-05-04', title: '五月の歌枠（改）', url: 'https://example.test/live/1', sourceIndex: 2 },
  });
  assert.equal(updated.status, 200);
  assert.equal(updated.sourceIndex, 2);

  const replaced = await call(env, 'POST', `streams/${streamId}/setlist`, { body: { songsText: '別の曲 / 歌手B' } });
  assert.equal(replaced.status, 200);
  assert.equal(replaced.songCount, 1);

  const setlist = await call(env, 'GET', 'streams/new/2/setlist');
  assert.equal(setlist.status, 200);
  assert.deepEqual(setlist.songs.map((s) => [s.songIndex, s.title, s.artist, s.currentSeconds]), [[0, '別の曲', '歌手B', null]]);

  // タイムスタンプを保存してセトリに反映
  const saved = await call(env, 'POST', 'timestamps/bulk', { body: { channelCode: 'new', streamIndex: 2, items: [{ songIndex: 0, timeSeconds: 65, note: 'メモ' }] } });
  assert.equal(saved.status, 200);
  assert.equal(saved.saved, 1);
  const withTs = await call(env, 'GET', 'streams/new/2/setlist');
  assert.equal(withTs.songs[0].currentSeconds, 65);

  const deleted = await call(env, 'POST', `streams/${streamId}/delete`, {});
  assert.equal(deleted.status, 200);
  assert.equal(deleted.removedSongs, 1);
  const after = await call(env, 'GET', 'streams?channel=new');
  assert.equal(after.streams.length, 0);
});

test('歌枠: 入力の誤りは分かるエラーになり、存在しないIDは404', async () => {
  const env = await makeEnv();
  assert.equal((await call(env, 'POST', 'streams', { body: { channelCode: 'new', streamedOn: 'bad', songsText: 'x' } })).status, 500);
  assert.equal((await call(env, 'POST', 'streams', { body: { channelCode: 'unknown', streamedOn: '2026-01-01', songsText: 'x' } })).status, 500);
  assert.equal((await call(env, 'POST', 'streams', { body: { channelCode: 'new', streamedOn: '2026-01-01', songsText: '  ' } })).status, 500);
  assert.equal((await call(env, 'GET', 'streams/999/songs')).status, 404);
  assert.equal((await call(env, 'POST', 'streams/999/delete', {})).status, 404);
  assert.equal((await call(env, 'GET', 'streams/new/9/setlist')).status, 404);
});

test('リアルライブ: 登録と曲の解決', async () => {
  const env = await makeEnv();
  const added = await call(env, 'POST', 'live-events', {
    body: { performedOn: '2026-06-01', title: 'リアルライブ', songsText: '夜に駆ける / YOASOBI\n新曲' },
  });
  assert.equal(added.status, 200);
  assert.equal(added.songCount, 2);
  const rows = await env.DB.prepare('SELECT position, title_snapshot FROM live_event_songs ORDER BY position').all();
  assert.deepEqual(rows.results.map((r) => [r.position, r.title_snapshot]), [[1, '夜に駆ける'], [2, '新曲']]);
});

test('キー参照CSV: 曲名・アーティストで照合してキーとジャンルを更新する', async () => {
  const env = await makeEnv();
  await call(env, 'POST', 'streams', { body: { channelCode: 'new', streamedOn: '2026-05-03', songsText: '夜に駆ける / YOASOBI' } });
  const csv = '曲名,歌手,キー,ジャンル\n夜に駆ける,YOASOBI,+3,アニソン\n知らない曲,だれか,+1,J-POP\n';
  const imported = await call(env, 'POST', 'key-reference/import-csv', { body: { csvText: csv } });
  assert.equal(imported.status, 200);
  assert.deepEqual([imported.updated, imported.skipped], [1, 1]);
  const search = await call(env, 'GET', 'songs/search?q=夜に駆ける');
  assert.equal(search.songs[0].display_key, '+3');
  assert.equal(search.songs[0].genre, 'アニソン');
});

test('静的データ生成: GitHub Actions を起動し、トークン未設定ならエラー', async () => {
  const env = await makeEnv({ GITHUB_ACTIONS_TOKEN: 'gh-token', GITHUB_OWNER: 'owner', GITHUB_REPO: 'repo' });
  const calls = [];
  const prevFetch = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    calls.push({ url: String(url), init });
    return new Response('{}', { status: 200 });
  };
  try {
    const res = await call(env, 'POST', 'static-data/generate', {});
    assert.equal(res.status, 200);
    assert.equal(res.ok, true);
    assert.match(calls[0].url, /repos\/owner\/repo\/actions\/workflows\/update-static-data\.yml\/dispatches$/);
    assert.equal(calls[0].init.headers.authorization, 'Bearer gh-token');
  } finally {
    globalThis.fetch = prevFetch;
  }
  const missing = await makeEnv();
  const failed = await call(missing, 'POST', 'static-data/generate', {});
  assert.equal(failed.status, 500);
  assert.match(failed.error, /GITHUB_ACTIONS_TOKEN is missing/);
});
