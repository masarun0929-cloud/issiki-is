/**
 * 企画（campaigns）・年末投票（year-end-vote）・曲リクエスト（song-requests）・
 * 管理API（admin）の API テスト。DB は node:sqlite のインメモリ DB を使う。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createD1 } from './helpers/d1.mjs';
import { onRequest as campaigns } from '../functions/api/campaigns/[[path]].js';
import { onRequest as yearEndVote } from '../functions/api/year-end-vote/[[path]].js';
import { onRequest as songRequests } from '../functions/api/song-requests/[[path]].js';
import { onRequest as adminApi } from '../functions/api/admin/[[path]].js';

function makeEnv(extra = {}) {
  return {
    DB: createD1(),
    ADMIN_TOKEN: 'admin-token',
    STREAMER_TOKEN: 'streamer-token',
    VOTE_DEADLINE: '2099-01-01T00:00:00Z',
    ...extra,
  };
}

/** 合言葉は、先にログイン用のトークンへ交換してから使う。raw を付けるとそのまま送る */
const logins = new WeakMap();
async function signIn(env, pass) {
  if (!env.DB || !pass || ![env.ADMIN_TOKEN, env.STREAMER_TOKEN].includes(pass)) return pass;
  const known = logins.get(env.DB) || logins.set(env.DB, {}).get(env.DB);
  known[pass] ||= (await call(adminApi, env, 'POST', 'session', { token: pass, raw: true })).token;
  return known[pass];
}

async function call(handler, env, method, path, { body, token, ip, raw } = {}) {
  if (!raw) token = await signIn(env, token);
  const headers = {};
  if (body !== undefined) headers['content-type'] = 'application/json';
  if (token) headers['x-admin-token'] = token;
  if (ip) headers['CF-Connecting-IP'] = ip;
  const [pathname, query] = path.split('?');
  const request = new Request(`https://example.test/${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : (typeof body === 'string' ? body : JSON.stringify(body)),
  });
  const res = await handler({
    request,
    env,
    params: { path: pathname ? pathname.split('/') : [] },
  });
  const text = await res.text();
  let json = {};
  try { json = text ? JSON.parse(text) : {}; } catch { json = { text }; }
  return { ...json, status: res.status, query };
}

const STREAMER = 'streamer-token';
const ADMIN = 'admin-token';

/* ========================================================================== */
/* 企画 API                                                                   */
/* ========================================================================== */

function campaignBody(overrides = {}) {
  return {
    slug: 'best-2026',
    title: 'ベストソング2026',
    description: '今年いちばん歌った曲',
    status: 'open',
    songMin: 1,
    songMax: 2,
    phases: [{ key: 'main', label: '本投票', showResults: true }],
    questions: [
      { key: 'comment', label: 'ひとこと', type: 'textarea', required: true, maxLength: 50, showInResults: false },
      { key: 'mood', label: '気分', type: 'choice', choices: ['わくわく', 'しっとり'], showInResults: true },
    ],
    ...overrides,
  };
}

const song = (id) => ({ key: id, title: `曲${id}`, artist: '歌手' });

test('企画: 保存には配信者以上のトークンが必要で、準備中は公開されない', async () => {
  const env = makeEnv();
  assert.equal((await call(campaigns, env, 'POST', 'admin/save', { body: campaignBody() })).status, 401);
  assert.equal((await call(campaigns, env, 'POST', 'admin/save', { body: campaignBody(), token: 'wrong' })).status, 401);

  const draft = await call(campaigns, env, 'POST', 'admin/save', {
    body: campaignBody({ status: 'draft' }),
    token: STREAMER,
  });
  assert.equal(draft.status, 200);
  assert.equal((await call(campaigns, env, 'GET', 'best-2026')).status, 404);
  assert.deepEqual((await call(campaigns, env, 'GET', '')).campaigns, []);

  assert.equal((await call(campaigns, env, 'POST', 'admin/save', { body: campaignBody(), token: ADMIN })).status, 200);
  const pub = await call(campaigns, env, 'GET', 'best-2026');
  assert.equal(pub.status, 200);
  assert.equal(pub.open, true);
  assert.equal(pub.phase.key, 'main');
  assert.equal(pub.questions.length, 2);
  assert.deepEqual((await call(campaigns, env, 'GET', '')).campaigns.map((c) => c.slug), ['best-2026']);
});

test('企画: 入力の誤りは分かるエラーで弾き、別企画を上書きしない', async () => {
  const env = makeEnv();
  const post = (body) => call(campaigns, env, 'POST', 'admin/save', { body, token: STREAMER });

  assert.equal((await post(campaignBody({ slug: 'admin' }))).status, 400);
  assert.equal((await post(campaignBody({ title: '  ' }))).status, 400);
  assert.equal((await post(campaignBody({ phases: [] }))).status, 400);
  assert.equal((await post(campaignBody({
    phases: [{ key: 'main', label: 'A' }, { key: 'main', label: 'B' }],
  }))).status, 400);
  assert.equal((await post(campaignBody({
    questions: [{ key: 'q', label: '選択', type: 'choice', choices: [] }],
  }))).status, 400);
  assert.equal((await post(campaignBody({
    questions: [{ key: 'q', label: 'A', type: 'text' }, { key: 'q', label: 'B', type: 'text' }],
  }))).status, 400);
  assert.equal((await post('{ broken json')).status, 400);

  assert.equal((await post(campaignBody())).status, 200);
  assert.equal((await post(campaignBody({ expectNew: true }))).status, 409);
});

test('企画: 回答は1人1件で出し直すと置き換わり、必須や曲数は検証される', async () => {
  const env = makeEnv();
  await call(campaigns, env, 'POST', 'admin/save', { body: campaignBody(), token: STREAMER });
  const entry = (body, ip = '1.1.1.1') => call(campaigns, env, 'POST', 'best-2026/entry', { body, ip });

  assert.equal((await entry({ songs: [song('a')], answers: { comment: 'よい', mood: 'わくわく' } })).status, 200);
  const mine = await call(campaigns, env, 'GET', 'best-2026/mine', { ip: '1.1.1.1' });
  assert.equal(mine.voted, true);
  assert.deepEqual(mine.songs.map((s) => s.key), ['a']);
  assert.deepEqual(mine.answers, { comment: ['よい'], mood: ['わくわく'] });
  assert.equal((await call(campaigns, env, 'GET', 'best-2026/mine', { ip: '2.2.2.2' })).voted, false);

  // 必須の設問が空
  assert.equal((await entry({ songs: [song('a')], answers: { mood: 'わくわく' } })).status, 400);
  // 曲数が範囲外
  assert.equal((await entry({ songs: [], answers: { comment: 'x' } })).status, 400);
  assert.equal((await entry({ songs: [song('a'), song('b'), song('c')], answers: { comment: 'x' } })).status, 400);
  // 用意していない選択肢は無視される（必須でなければ通る）
  assert.equal((await entry({
    songs: [song('a')], answers: { comment: 'x', mood: '存在しない選択肢' },
  })).status, 200);
  assert.deepEqual((await call(campaigns, env, 'GET', 'best-2026/mine', { ip: '1.1.1.1' })).answers, { comment: ['x'] });

  // 出し直すと前の曲は消える
  assert.equal((await entry({ songs: [song('b')], answers: { comment: '直した' } })).status, 200);
  assert.deepEqual((await call(campaigns, env, 'GET', 'best-2026/mine', { ip: '1.1.1.1' })).songs.map((s) => s.key), ['b']);

  // 別の人は別の票
  assert.equal((await entry({ songs: [song('b')], answers: { comment: '別の人', mood: 'しっとり' } }, '2.2.2.2')).status, 200);

  const results = await call(campaigns, env, 'GET', 'best-2026/results');
  assert.equal(results.status, 200);
  assert.equal(results.results[0].entries, 2);
  assert.equal(results.results[0].ranking[0].key, 'b');
  assert.equal(results.results[0].ranking[0].votes, 2);
  assert.deepEqual(results.results[0].questions[0].items.map((i) => [i.value, i.votes]), [['しっとり', 1]]);
});

test('企画: 結果は showResults の段階だけ公開され、管理向けには自由記述も返る', async () => {
  const env = makeEnv();
  await call(campaigns, env, 'POST', 'admin/save', {
    body: campaignBody({ phases: [{ key: 'main', label: '本投票', showResults: false }] }),
    token: STREAMER,
  });
  await call(campaigns, env, 'POST', 'best-2026/entry', {
    body: { songs: [song('a')], answers: { comment: '内緒の感想' }, voterName: 'たろう' },
    ip: '1.1.1.1',
  });
  assert.equal((await call(campaigns, env, 'GET', 'best-2026/results')).status, 403);

  // 管理用の集計・カードは配信者トークンで見られる
  const adminResults = await call(campaigns, env, 'GET', 'admin/results?slug=best-2026', { token: STREAMER });
  assert.equal(adminResults.status, 200);
  assert.equal(adminResults.phases[0].questions[0].answers[0].value, '内緒の感想');
  assert.equal(adminResults.phases[0].questions[0].answers[0].voterName, 'たろう');

  const cards = await call(campaigns, env, 'GET', 'admin/cards?slug=best-2026', { token: STREAMER });
  assert.equal(cards.status, 200);
  assert.equal(cards.cards.length, 1);
  assert.equal(cards.cards[0].songs[0].key, 'a');

  assert.equal((await call(campaigns, env, 'GET', 'admin/results?slug=best-2026')).status, 401);
  assert.equal((await call(campaigns, env, 'GET', 'admin/list', { token: STREAMER })).campaigns[0].entries, 1);
  assert.equal((await call(campaigns, env, 'GET', 'admin/get?slug=best-2026', { token: STREAMER })).slug, 'best-2026');
  assert.equal((await call(campaigns, env, 'GET', 'missing-slug', {})).status, 404);
});

test('企画: 段階の終了・再開で受付が止まり、また始まる', async () => {
  const env = makeEnv();
  await call(campaigns, env, 'POST', 'admin/save', { body: campaignBody(), token: STREAMER });
  const phase = (body, token = STREAMER) => call(campaigns, env, 'POST', 'admin/phase', { body, token });

  assert.equal((await phase({ slug: 'best-2026', phase: 'main', action: 'end' }, '')).status, 401);
  assert.equal((await phase({ slug: 'best-2026', phase: 'main', action: 'nope' })).status, 400);
  assert.equal((await phase({ slug: 'best-2026', phase: 'nope', action: 'end' })).status, 404);

  const ended = await phase({ slug: 'best-2026', phase: 'main', action: 'end' });
  assert.equal(ended.status, 200);
  assert.equal(ended.phase, null);
  assert.equal((await call(campaigns, env, 'POST', 'best-2026/entry', {
    body: { songs: [song('a')], answers: { comment: 'x' } },
  })).status, 403);

  const reopened = await phase({ slug: 'best-2026', phase: 'main', action: 'reopen' });
  assert.equal(reopened.phase, 'main');
  assert.equal((await call(campaigns, env, 'POST', 'best-2026/entry', {
    body: { songs: [song('a')], answers: { comment: 'x' } },
  })).status, 200);
});

/* ========================================================================== */
/* 年末投票 API                                                               */
/* ========================================================================== */

const threeSongs = (prefix = 's') => [1, 2, 3].map((n) => song(`${prefix}${n}`));

test('年末投票: 本投票は3〜5曲で、同じ人は出し直しで置き換わる', async () => {
  const env = makeEnv();
  const submit = (body, ip = '1.1.1.1') => call(yearEndVote, env, 'POST', '', { body, ip });

  const status = await call(yearEndVote, env, 'GET', 'status');
  assert.equal(status.phase, 'main');
  assert.equal(status.open, true);
  assert.equal(status.showResults, false);
  assert.deepEqual([status.minSongs, status.maxSongs], [3, 5]);

  assert.equal((await submit({ songs: [song('a'), song('b')] })).status, 400);
  assert.equal((await submit({ songs: [1, 2, 3, 4, 5, 6].map((n) => song(`x${n}`)) })).status, 400);
  // 重複キーは1曲と数える
  assert.equal((await submit({ songs: [song('a'), song('a'), song('b')] })).status, 400);

  const ok = await submit({ songs: threeSongs('a'), voterName: ' たろう ', message: '今年も最高' });
  assert.equal(ok.status, 200);
  assert.equal(ok.count, 3);

  const mine = await call(yearEndVote, env, 'GET', 'mine', { ip: '1.1.1.1' });
  assert.equal(mine.voted, true);
  assert.equal(mine.voterName, 'たろう');
  assert.deepEqual(mine.songs.map((s) => s.key), ['a1', 'a2', 'a3']);

  // 出し直し
  assert.equal((await submit({ songs: threeSongs('b') })).status, 200);
  assert.deepEqual((await call(yearEndVote, env, 'GET', 'mine', { ip: '1.1.1.1' })).songs.map((s) => s.key), ['b1', 'b2', 'b3']);
  assert.equal((await call(yearEndVote, env, 'GET', 'status')).ballots, 1);

  // 別の人の票は別カウント
  assert.equal((await submit({ songs: threeSongs('b') }, '2.2.2.2')).status, 200);
  assert.equal((await call(yearEndVote, env, 'GET', 'status')).ballots, 2);
});

test('年末投票: 集計は管理者だけ・途中経過は配信者も見られる（自由記述は出さない）', async () => {
  const env = makeEnv();
  await call(yearEndVote, env, 'POST', '', {
    body: { songs: threeSongs('a'), voterName: 'たろう', message: '楽しかった！' },
    ip: '1.1.1.1',
  });

  assert.equal((await call(yearEndVote, env, 'GET', 'results')).status, 401);
  assert.equal((await call(yearEndVote, env, 'GET', 'results', { token: STREAMER })).status, 401);
  const results = await call(yearEndVote, env, 'GET', 'results', { token: ADMIN });
  assert.equal(results.status, 200);
  assert.equal(results.main.ballots, 1);
  assert.equal(results.main.ranking.length, 3);
  assert.equal(results.main.messages[0].message, '楽しかった！');

  assert.equal((await call(yearEndVote, env, 'GET', 'progress')).status, 401);
  const progress = await call(yearEndVote, env, 'GET', 'progress', { token: STREAMER });
  assert.equal(progress.status, 200);
  assert.equal(progress.main.ballots, 1);
  assert.equal(progress.main.final, false);
  assert.equal(progress.main.messages, undefined);

  // 締切前は配信者にカードを渡さない。管理者はいつでも見られる
  assert.equal((await call(yearEndVote, env, 'GET', 'cards', { token: STREAMER })).status, 403);
  const cards = await call(yearEndVote, env, 'GET', 'cards', { token: ADMIN });
  assert.equal(cards.status, 200);
  assert.equal(cards.cards[0].message, '楽しかった！');
  assert.equal(cards.cards[0].songs.length, 3);
});

test('年末投票: 締切後はライブ投票に移り、終了させると結果が公開される', async () => {
  const env = makeEnv({ VOTE_DEADLINE: '2000-01-01T00:00:00Z' });
  const settings = (body, token = ADMIN) => call(yearEndVote, env, 'POST', 'settings', { body, token });

  assert.equal((await call(yearEndVote, env, 'GET', 'status')).phase, 'live');
  assert.equal((await call(yearEndVote, env, 'GET', 'live-results')).status, 403);

  // 本投票の票は残したまま、ライブ投票として追加できる
  assert.equal((await call(yearEndVote, env, 'POST', '', {
    body: { songs: threeSongs('live') }, ip: '1.1.1.1',
  })).status, 200);

  assert.equal((await settings({ action: 'end' }, STREAMER)).status, 401);
  assert.equal((await settings({ live_start: 'not-a-date' })).status, 400);
  assert.equal((await settings({ live_start: '2030-01-01T00:00:00Z', live_end: '2029-01-01T00:00:00Z' })).status, 400);

  const ended = await settings({ action: 'end' });
  assert.equal(ended.status, 200);
  assert.equal(ended.phase, 'closed');

  const live = await call(yearEndVote, env, 'GET', 'live-results');
  assert.equal(live.status, 200);
  assert.equal(live.live.ballots, 1);
  assert.equal(live.combined[0].votes, 1);
  assert.equal(live.combined[0].liveVotes, 1);
  assert.equal((await call(yearEndVote, env, 'POST', '', { body: { songs: threeSongs('x') } })).status, 403);

  // 締切後は配信者もカードを見られる
  assert.equal((await call(yearEndVote, env, 'GET', 'cards', { token: STREAMER })).status, 200);

  const reopened = await settings({ action: 'reopen' });
  assert.equal(reopened.phase, 'live');
  assert.equal((await call(yearEndVote, env, 'POST', '', { body: { songs: threeSongs('x') } })).status, 200);
});

/* ========================================================================== */
/* 曲リクエスト API                                                           */
/* ========================================================================== */

test('曲リクエスト: 投稿の検証・一覧・投稿者トークン', async () => {
  const env = makeEnv();
  const create = (body, ip = '1.1.1.1') => call(songRequests, env, 'POST', '', { body, ip });

  assert.equal((await create({ title: '   ' })).status, 400);
  assert.equal((await create({ title: '曲', url: 'javascript:alert(1)' })).status, 400);
  assert.equal((await create({ title: '曲', url: 'not a url' })).status, 400);

  const created = await create({ title: ' 夜に駆ける ', artist: ' YOASOBI ', requesterName: ' たろう ' });
  assert.equal(created.status, 201);
  assert.equal(created.item.title, '夜に駆ける');
  assert.equal(created.item.artist, 'YOASOBI');
  assert.match(created.ownerToken, /^[0-9a-f]{64}$/);

  // 一覧は票数の多い順
  const second = await create({ title: '別の曲' }, '2.2.2.2');
  await call(songRequests, env, 'POST', `${created.item.id}/vote`, { ip: '9.9.9.9' });
  const list = await call(songRequests, env, 'GET', '');
  assert.deepEqual(list.items.map((i) => i.id), [created.item.id, second.item.id]);
  assert.equal((await call(songRequests, env, 'POST', 'nope')).status, 404);
});

test('曲リクエスト: 1人1票で、取り消しもできる', async () => {
  const env = makeEnv();
  const { item } = await call(songRequests, env, 'POST', '', { body: { title: '曲' }, ip: '1.1.1.1' });
  const vote = (ip) => call(songRequests, env, 'POST', `${item.id}/vote`, { ip });
  const unvote = (ip) => call(songRequests, env, 'POST', `${item.id}/unvote`, { ip });

  assert.equal((await vote('2.2.2.2')).item.voteCount, 1);
  assert.equal((await vote('2.2.2.2')).item.voteCount, 1); // 同じ人は増えない
  assert.equal((await vote('3.3.3.3')).item.voteCount, 2);

  assert.equal((await unvote('2.2.2.2')).item.voteCount, 1);
  assert.equal((await unvote('2.2.2.2')).item.voteCount, 1); // 2回目は何も減らない
  assert.equal((await call(songRequests, env, 'POST', '999/vote')).status, 404);
});

test('曲リクエスト: 本人だけが取り消せ、投票や対応が始まった後は消せない', async () => {
  const env = makeEnv();
  const create = (title, ip) => call(songRequests, env, 'POST', '', { body: { title }, ip });

  // 1票だけなら消せる（自分の1票ぶんは許容）
  const one = await create('消す曲1', '1.1.1.1');
  const del1 = (body) => call(songRequests, env, 'POST', `${one.item.id}/delete`, { body });
  assert.equal((await del1({})).status, 400);
  assert.equal((await del1({ ownerToken: 'wrong' })).status, 403);
  await call(songRequests, env, 'POST', `${one.item.id}/vote`, { ip: '2.2.2.2' });
  assert.equal((await del1({ ownerToken: one.ownerToken })).status, 200);
  assert.equal((await del1({ ownerToken: one.ownerToken })).status, 404);

  // 他の人の投票が2票入ったら消せない
  const two = await create('消す曲2', '1.1.1.1');
  const del2 = (body) => call(songRequests, env, 'POST', `${two.item.id}/delete`, { body });
  await call(songRequests, env, 'POST', `${two.item.id}/vote`, { ip: '2.2.2.2' });
  await call(songRequests, env, 'POST', `${two.item.id}/vote`, { ip: '3.3.3.3' });
  assert.equal((await del2({ ownerToken: two.ownerToken })).status, 409);
  await call(songRequests, env, 'POST', `${two.item.id}/unvote`, { ip: '2.2.2.2' });
  await call(songRequests, env, 'POST', `${two.item.id}/unvote`, { ip: '3.3.3.3' });

  // 対応が始まったら消せない
  await call(adminApi, env, 'POST', `song-requests/${two.item.id}`, {
    body: { status: 'singable' }, token: STREAMER,
  });
  assert.equal((await del2({ ownerToken: two.ownerToken })).status, 409);

  // 状態を戻せば消せる
  await call(adminApi, env, 'POST', `song-requests/${two.item.id}`, {
    body: { status: 'unregistered' }, token: STREAMER,
  });
  const deleted = await del2({ ownerToken: two.ownerToken });
  assert.equal(deleted.status, 200);
  assert.equal(deleted.id, two.item.id);
});

test('曲リクエスト: 同じ人からの短時間の連続投稿は止める', async () => {
  const env = makeEnv();
  for (let i = 0; i < 5; i += 1) {
    assert.equal((await call(songRequests, env, 'POST', '', {
      body: { title: `曲${i}` }, ip: '1.1.1.1',
    })).status, 201);
  }
  assert.equal((await call(songRequests, env, 'POST', '', {
    body: { title: '6曲目' }, ip: '1.1.1.1',
  })).status, 429);
  assert.equal((await call(songRequests, env, 'POST', '', {
    body: { title: '別の人' }, ip: '2.2.2.2',
  })).status, 201);
});

/* ========================================================================== */
/* 管理API の認可                                                              */
/* ========================================================================== */

test('管理API: トークン未設定なら誰でも通る状態にせず、配信者は許可ルートだけ通す', async () => {
  const noTokens = await call(adminApi, makeEnv({ ADMIN_TOKEN: '', STREAMER_TOKEN: '' }), 'GET', 'health', { token: 'x' });
  assert.equal(noTokens.status, 503);

  const env = makeEnv();
  assert.equal((await call(adminApi, env, 'GET', 'health')).status, 401);
  assert.equal((await call(adminApi, env, 'GET', 'health', { token: 'wrong' })).status, 401);
  assert.equal((await call(adminApi, env, 'GET', 'health', { token: STREAMER })).status, 200);
  assert.equal((await call(adminApi, env, 'GET', 'health', { token: ADMIN })).status, 200);

  // 配信者では歌枠の編集・削除や静的データ生成に届かない
  for (const [method, path] of [
    ['GET', 'streams'],
    ['POST', 'streams'],
    ['POST', 'streams/1/delete'],
    ['POST', 'static-data/generate'],
  ]) {
    assert.equal((await call(adminApi, env, method, path, { body: method === 'POST' ? {} : undefined, token: STREAMER })).status, 401, path);
  }

  // DB が無いときは 500 で理由を返す
  assert.equal((await call(adminApi, makeEnv({ DB: undefined }), 'POST', 'session', { token: STREAMER })).status, 500);
});

/* ========================================================================== */
/* セッショントークンとOBS閲覧キー                                               */
/* ========================================================================== */

const login = (env, pass, ip) => call(adminApi, env, 'POST', 'session', { token: pass, raw: true, ip });
const use = async (env, token, path = 'health', method = 'GET') => (await call(adminApi, env, method, path, { token, raw: true })).status;

/** その時刻にいるつもりで run を行う */
async function at(ms, run) {
  const real = Date.now;
  Date.now = () => real() + ms;
  try { return await run(); } finally { Date.now = real; }
}
const HOUR = 3600e3;

test('ログイン: 合言葉は交換にだけ使え、権限はそのまま引き継ぐ', async () => {
  const env = makeEnv();
  assert.equal(await use(env, STREAMER), 401);
  assert.equal(await use(env, ADMIN, 'streams'), 401);
  const s = await login(env, STREAMER);
  assert.deepEqual([s.status, s.role], [200, 'streamer']);
  assert.equal(await use(env, s.token), 200);
  assert.equal(await use(env, s.token, 'streams'), 401);
  assert.equal(await use(env, s.token.replace('v2.s.', 'v2.a.'), 'streams'), 401);   // 管理者のふりはできない
  assert.equal(await use(env, `${s.token.slice(0, -2)}xx`), 401);
  assert.equal((await login(env, s.token)).status, 401);                             // トークンから新しいログインは作れない
  // 保存した記録の中に、トークンも合言葉も残っていない
  const rows = JSON.stringify((await env.DB.prepare('SELECT * FROM auth_sessions').all()).results);
  assert.equal(rows.includes(s.token.slice(5)) || rows.includes(STREAMER), false);
});

test('ログイン: 24時間使わないと切れ、使っていれば延びる', async () => {
  const env = makeEnv();
  const idle = (await login(env, STREAMER)).token, busy = (await login(env, STREAMER)).token;
  for (let h = 5; h <= 60; h += 5) assert.equal(await at(h * HOUR, () => use(env, busy)), 200, `${h}時間`);
  assert.equal(await at(23.9 * HOUR, () => use(env, (idle))), 200);
  assert.equal(await at(48 * HOUR, () => use(env, idle)), 401);
  assert.equal(await at(85 * HOUR, () => use(env, busy)), 401);
  const short = makeEnv({ SESSION_TTL_MINUTES: '30' });
  const t = (await login(short, STREAMER)).token;
  assert.equal(await at(31 * 60e3, () => use(short, t)), 401);
});

test('ログイン: ほかの端末をすぐ切れて、合言葉を変えると全部切れる', async () => {
  const env = makeEnv();
  const [pc, phone, admin] = [(await login(env, STREAMER)).token, (await login(env, STREAMER)).token, (await login(env, ADMIN)).token];
  assert.equal(await use(env, pc, 'session/logout-others', 'POST'), 200);
  assert.deepEqual([await use(env, pc), await use(env, phone), await use(env, admin)], [200, 401, 200]);   // 配信者は管理者を切れない
  assert.equal(await use(env, phone, 'session/logout-others', 'POST'), 401);
  const again = (await login(env, STREAMER)).token;
  assert.equal(await use(env, again, 'session/logout', 'POST'), 200);
  assert.deepEqual([await use(env, again), await use(env, pc)], [401, 200]);
  assert.equal(await use({ ...env, STREAMER_TOKEN: 'new' }, pc), 401);
  assert.equal(await use(env, admin, 'session/logout-others', 'POST'), 200);
  assert.deepEqual([await use(env, pc), await use(env, admin)], [401, 200]);
});

test('ログイン: 間違いが続くとしばらく止まり、ほかの人は入れる', async () => {
  const env = makeEnv();
  for (let i = 0; i < 10; i++) assert.equal((await login(env, `ng${i}`, '1.1.1.1')).status, 401);
  assert.equal((await login(env, STREAMER, '1.1.1.1')).status, 429);
  assert.equal((await login(env, STREAMER, '2.2.2.2')).status, 200);
  assert.equal(await at(16 * 60e3, async () => (await login(env, STREAMER, '1.1.1.1')).status), 200);
});

test('ログイン: 7日を過ぎても使っている間は切れず、しばらく使わなかった時に切れる', async () => {
  const env = makeEnv();
  const token = (await login(env, STREAMER)).token;
  for (let h = 10; h < 160; h += 10) assert.equal(await at(h * HOUR, () => use(env, token)), 200, `${h}時間`);
  for (let h = 160; h <= 176; h += 1) assert.equal(await at(h * HOUR, () => use(env, token)), 200, `${h}時間`);   // 7日（168時間）をまたぐ配信
  assert.equal(await at(190 * HOUR, () => use(env, token)), 401);
});

test('ログイン: 失敗回数の上限と待ち時間は設定でき、記録にIPは残らない', async () => {
  const env = makeEnv({ LOGIN_FAIL_MAX: '3', LOGIN_FAIL_WAIT_MINUTES: '1' });
  for (let i = 0; i < 3; i++) assert.equal((await login(env, `ng${i}`, '1.1.1.1')).status, 401);
  assert.equal((await login(env, STREAMER, '1.1.1.1')).status, 429);
  assert.equal(await at(2 * 60e3, async () => (await login(env, STREAMER, '1.1.1.1')).status), 200);
  const rows = JSON.stringify((await env.DB.prepare('SELECT who FROM auth_failures').all()).results);
  assert.equal(rows.includes('1.1.1.1'), false);
});

test('ログイン: HttpOnly Cookie でも認証でき、ログアウトで消える', async () => {
  const env = makeEnv();
  const sessionRes = await adminApi({
    env,
    params: { path: ['session'] },
    request: new Request('https://example.test/api/admin/session', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-admin-token': STREAMER, 'CF-Connecting-IP': '1.1.1.1' },
      body: JSON.stringify({ remember: true }),
    }),
  });
  assert.equal(sessionRes.status, 200);
  const cookie = sessionRes.headers.get('set-cookie') || '';
  assert.match(cookie, /obs_streamer=v2\.s\./);
  assert.match(cookie, /HttpOnly/);
  assert.match(cookie, /SameSite=Strict/);
  assert.match(cookie, /Max-Age=/);
  const token = cookie.match(/obs_streamer=([^;]+)/)[1];

  const health = () => adminApi({
    env,
    params: { path: ['health'] },
    request: new Request('https://example.test/api/admin/health', { headers: { cookie: `obs_streamer=${token}` } }),
  });
  assert.equal((await health()).status, 200);

  const logoutRes = await adminApi({
    env,
    params: { path: ['session', 'logout'] },
    request: new Request('https://example.test/api/admin/session/logout', { method: 'POST', headers: { cookie: `obs_streamer=${token}` } }),
  });
  assert.equal(logoutRes.status, 200);
  assert.match(logoutRes.headers.get('set-cookie') || '', /Max-Age=0/);
  assert.equal((await health()).status, 401);
});

test('合言葉: OBS_TOKEN を設定すると配信者メニューと操作パネルを分けられる', async () => {
  const env = makeEnv({ OBS_TOKEN: 'obs-token' });
  const obs = await login(env, 'obs-token');
  assert.equal(obs.role, 'obs');
  assert.equal(await use(env, obs.token), 200);                 // health
  assert.equal(await use(env, obs.token, 'streams'), 401);
  assert.equal(await use(env, obs.token, 'song-requests'), 401); // 配信者メニューの操作は不可
  const st = await login(env, STREAMER);
  assert.equal(st.role, 'streamer');
  assert.equal(await use(env, st.token), 200);
  assert.equal(await use(env, st.token, 'obs-state'), 401);      // 操作パネルの操作は不可
  // OBS_TOKEN 未設定なら従来どおり STREAMER_TOKEN を兼用する
  const legacy = makeEnv();
  assert.equal((await login(legacy, STREAMER)).role, 'streamer');
});

test('合言葉: 操作パネル用のログインは企画や年末投票に届かず、画面ごとに使える合言葉が分かれる', async () => {
  const env = makeEnv({ OBS_TOKEN: 'obs-token' });
  const obs = (await login(env, 'obs-token')).token;
  const other = (handler, method, path) => call(handler, env, method, path, { token: obs, raw: true, body: method === 'POST' ? campaignBody() : undefined });
  assert.equal((await other(campaigns, 'GET', 'admin/list')).status, 401);
  assert.equal((await other(campaigns, 'POST', 'admin/save')).status, 401);
  assert.equal((await other(yearEndVote, 'GET', 'cards')).status, 401);
  const from = async (pass, scope) => (await call(adminApi, env, 'POST', 'session', { token: pass, raw: true, body: { scope } })).status;
  assert.deepEqual([await from('obs-token', 'obs'), await from(STREAMER, 'obs'), await from(ADMIN, 'obs')], [200, 401, 200]);
  assert.deepEqual([await from('obs-token', 'streamer'), await from(STREAMER, 'streamer')], [401, 200]);
});

test('ログイン: 同じブラウザで役割ごとにログインしていても、その画面のログインだけを扱う', async () => {
  const env = makeEnv({ OBS_TOKEN: 'obs-token' });
  const enter = async (pass) => (await login(env, pass)).token;
  const names = { a: 'obs_admin', s: 'obs_streamer', o: 'obs_tool' };
  const send = async (tokens, method, path, scope) => (await adminApi({
    env,
    params: { path: path.split('/') },
    request: new Request('https://example.test/', { method, headers: { cookie: tokens.map((t) => `${names[t[3]]}=${t}`).join('; ') }, body: method === 'POST' ? JSON.stringify({ scope }) : undefined }),
  }));
  const ok = async (token, path = 'health') => (await send([token], 'GET', path)).status;
  const [a, s, o] = [await enter(ADMIN), await enter(STREAMER), await enter('obs-token')];
  const [s2, o2] = [await enter(STREAMER), await enter('obs-token')];
  const status = async (...args) => (await send(...args)).status;
  // OBS_ROOM が無いので 500。401 でなければ認可は通っている
  assert.equal(await status([s, o], 'GET', 'obs-state'), 500);
  assert.equal(await status([s, o], 'GET', 'song-requests'), 200);

  // 操作パネルから切るのは、ほかの操作パネルだけ。この端末の配信者メニューも残る
  assert.equal(await status([s, o], 'POST', 'session/logout-others', 'obs'), 200);
  assert.deepEqual([await ok(o), await ok(o2), await ok(s), await ok(s2), await ok(a)], [200, 401, 200, 200, 200]);

  const out = await send([a, s, o], 'POST', 'session/logout', 'obs');
  assert.match(out.headers.get('set-cookie'), /^obs_tool=;/);
  assert.deepEqual([await ok(o), await ok(s), await ok(a)], [401, 200, 200]);
});

test('Cookie: x-admin-role を指定すると、別の役割のCookieで権限昇格しない', async () => {
  const env = makeEnv();
  const cookieFor = async (pass) => {
    const res = await adminApi({
      env,
      params: { path: ['session'] },
      request: new Request('https://example.test/api/admin/session', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-admin-token': pass, 'CF-Connecting-IP': '1.1.1.1' },
        body: JSON.stringify({ remember: true }),
      }),
    });
    return (res.headers.get('set-cookie') || '').split(';')[0];
  };
  const adminCookie = await cookieFor(ADMIN);
  const streamerCookie = await cookieFor(STREAMER);
  const { assertAdminAccess } = await import('../functions/api/_lib/auth.js');
  const req = (role) => new Request('https://example.test/', { headers: { cookie: `${adminCookie}; ${streamerCookie}`, 'x-admin-role': role } });
  await assert.rejects(() => assertAdminAccess(req('streamer'), env, 'streams'), (e) => e.status === 401);
  assert.equal(await assertAdminAccess(req('admin'), env, 'streams'), 'admin');
  assert.equal(await assertAdminAccess(req('streamer'), env, 'song-requests'), 'streamer');
});

test('公開API: 同じ人からの短時間の連投を止める（企画・年末投票）', async () => {
  const env = makeEnv();
  await call(campaigns, env, 'POST', 'admin/save', { body: campaignBody(), token: STREAMER });
  const entry = (ip) => call(campaigns, env, 'POST', 'best-2026/entry', {
    body: { songs: [song('a')], answers: { comment: 'x' } }, ip,
  });
  for (let i = 0; i < 20; i++) assert.equal((await entry('1.1.1.1')).status, 200);
  assert.equal((await entry('1.1.1.1')).status, 429);
  assert.equal((await entry('2.2.2.2')).status, 200);

  const vote = (ip) => call(yearEndVote, env, 'POST', '', { body: { songs: threeSongs('a') }, ip });
  for (let i = 0; i < 20; i++) assert.equal((await vote('1.1.1.1')).status, 200);
  assert.equal((await vote('1.1.1.1')).status, 429);
  assert.equal((await vote('2.2.2.2')).status, 200);
});

test('設定: OBS_TOKEN が他の合言葉と同じ値なら設定ミスとして止める', async () => {
  const env = makeEnv({ OBS_TOKEN: STREAMER });
  assert.equal((await login(env, STREAMER)).status, 503);
});
