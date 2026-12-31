import test from 'node:test';
import assert from 'node:assert/strict';
import * as S from '../docs/obs/setlist.js';

const make = (...t) => S.add(S.emptyState(), t.map(x => ({ id: x, title: x, artist: '', count: null, at: null })));
const at = (s, id) => s.items.find(i => i.id === id).at;

test('最後まで進むと曲なしになり、もう一度押しても最初に戻らない', () => {
  let s = S.next(make('a', 'b'), 100);
  assert.equal(s.cur, 'a');
  s = S.next(s, 200);
  s = S.next(s, 300);
  assert.equal(s.cur, null);
  assert.equal(S.next(s, 400).cur, null);
  assert.equal(at(s, 'b'), 200);
});
test('押し間違いを戻すと、前の曲の開始時刻は残り、次の曲の時刻は消える', () => {
  const s = S.back(S.next(S.next(make('a', 'b'), 100), 200));
  assert.equal(s.cur, 'a');
  assert.equal(at(s, 'a'), 100);
  assert.equal(at(s, 'b'), null);
});
test('歌い終えた曲を誤って選んでも、戻せば歌った記録が残る', () => {
  const three = S.next(S.next(S.next(make('a', 'b', 'c', 'd'), 1), 2), 3);
  const wrong = S.jump(three, 'a', 9);
  assert.equal(wrong.cur, 'a');
  const s = S.back(S.cleanState(JSON.parse(JSON.stringify(wrong))));
  assert.deepEqual([s.cur, at(s, 'a'), S.sung(s).map(i => i.id), S.upcoming(s).id], ['c', 1, ['a', 'b'], 'd']);
});
test('消した曲は、場所も歌った記録も元に戻る。2回重なっても同じ', () => {
  const before = S.next(S.next(make('a', 'b', 'c', 'd'), 1), 2);
  for (const ids of [['a'], ['b'], ['b', 'c'], ['a', 'b', 'c', 'd']]) {
    const undo = S.createUndo();
    undo.keep(before, ids);
    const op = undo.take(), s = op(S.ops.remove(ids)(before));
    assert.deepEqual([s, op(s) === s, undo.name], [before, true, '']);
  }
});
test('消した曲の控えは、しばらくたつと消える', async () => {
  const name = await new Promise(done => { const undo = S.createUndo(() => done(undo.name), 5); undo.keep(make('a'), ['a']); assert.equal(undo.name, '「a」'); });
  assert.equal(name, '');
});
test('消した後に次の曲へ進んでいたら、戻しても今の曲は変わらない', () => {
  const before = S.next(S.next(make('a', 'b', 'c'), 1), 2);
  const s = S.ops.restore(before, ['b'])(S.next(S.ops.remove(['b'])(before), 3));
  assert.deepEqual([s.cur, s.items.map(i => i.id), S.sung(s).map(i => i.id)], ['c', ['a', 'b', 'c'], ['a', 'b']]);
});
test('最後の曲を終えた後に戻すと、最後の曲に戻る', () => {
  const end = S.next(S.next(make('a'), 100), 200);
  const s = S.back(end);
  assert.equal(s.cur, 'a');
  assert.equal(at(s, 'a'), 100);
});
test('最初の曲を戻すと開始前になる', () => assert.equal(S.back(S.next(make('a'), 1)).cur, null));
test('歌唱中に並べ替えても、いまの曲は変わらない', () => {
  const s = S.move(S.next(make('a', 'b', 'c'), 1), 'a', 1);
  assert.deepEqual(s.items.map(i => i.id), ['b', 'a', 'c']);
  assert.equal(s.cur, 'a');
  assert.equal(S.upcoming(s).id, 'c');
});
test('いまの曲を消しても、次は未歌唱の曲になる', () => {
  const s = S.remove(S.next(S.next(make('a', 'b', 'c'), 1), 2), 'b');
  assert.equal(s.cur, null);
  assert.equal(S.next(s, 3).cur, 'c');
});
test('壊れた保存データでも使える形に戻る', () => {
  for (const bad of [null, 1, 'x', {}, { items: 5 }]) assert.deepEqual(S.cleanState(bad), S.emptyState());
  assert.equal(S.cleanState({ items: [null, { id: 'a', title: 'A' }, { id: 'a', title: 'B' }], cur: 'zz' }).items.length, 1);
});
test('サイトの共有URLとテキストを読み込める', () => {
  const list = [{ key: 'k', title: '愛唄', artist: 'GRe4N BOYZ' }];
  const u = new URL('https://example.com/');
  u.searchParams.set('setlist', btoa(unescape(encodeURIComponent(JSON.stringify(list)))));
  assert.deepEqual(S.parseImport(u.toString()), [{ title: '愛唄', artist: 'GRe4N BOYZ' }]);
  assert.deepEqual(S.parseImport('# テーマ\n\n00:00　夜に駆ける / YOASOBI　00:00\nFate/stay'),
    [{ title: '夜に駆ける', artist: 'YOASOBI' }, { title: 'Fate/stay', artist: '' }]);
  assert.deepEqual(S.parseImport('https://example.com/?setlist=@@@'), []);
});
test('記録は歌った順で、配信開始からの時間がつく', () => {
  let s = S.jump(make('a', 'b'), 'b', 61000);
  s = S.jump(s, 'a', 3661000);
  assert.equal(S.formatLog(s, 1000), '0:01:00 b\n1:01:00 a');
  assert.equal(S.formatLog(s, null), 'b\na');
});

const one = id => [{ id, title: id, artist: '', count: null, at: null }];
const ids = s => s.items.map(i => i.id).join('');
test('歌い始める前の追加は末尾、始めた後の追加は次の曲に入り、続けて足すと足した順になる', () => {
  let s = S.add(make('a', 'b', 'c'), one('d'));
  assert.equal(ids(s), 'abcd');
  s = S.add(S.add(S.next(s, 1), one('x')), one('y'));
  assert.equal(ids(s), 'axybcd');
  s = S.next(s, 2);
  assert.equal(s.cur, 'x');
  assert.equal(ids(S.add(s, one('z'))), 'axyzbcd');
});
test('全曲終えた後や曲間に追加しても、次に歌う曲になる', () => {
  const end = S.add(S.next(S.next(make('a'), 1), 2), one('x'));
  assert.equal(S.upcoming(end).id, 'x');
  const gap = S.add(S.remove(S.next(S.next(make('a', 'b', 'c'), 1), 2), 'b'), one('x'));
  assert.equal(S.upcoming(gap).id, 'x');
});
test('歌った曲は歌った順で、いまの曲を含まない', () => {
  const s = S.jump(S.jump(S.jump(make('a', 'b', 'c'), 'c', 1), 'a', 2), 'b', 3);
  assert.deepEqual(S.sung(s).map(i => i.id), ['c', 'a']);
});

test('デザインはすべて検査を通り、一覧に載っている', async () => {
  const { scan, LIST } = await import('../tools/obs-designs.mjs');
  const { readFileSync } = await import('node:fs');
  const { problems, list } = scan();
  assert.deepEqual(problems, []);
  assert.deepEqual(JSON.parse(readFileSync(LIST, 'utf8')), list, 'npm run obs:designs をやり直してください');
});
test('ドラッグで動かすと、その曲の前か最後に入る', () => {
  const s = make('a', 'b', 'c'), ids = x => x.items.map(i => i.id).join('');
  assert.deepEqual([ids(S.place(s, 'c', 'a')), ids(S.place(s, 'a', 'c')), ids(S.place(s, 'a', null)), S.place(s, 'x', 'a') === s], ['cab', 'bac', 'bca', true]);
});

test('曲の出し方', () => {
  const f = (format, template, artist = 'aiko') => S.songText({ format, template }, { title: '花火', artist });
  assert.deepEqual(f('', ''), { title: '花火', artist: 'aiko' });
  assert.deepEqual([f('title').title, f('both').title, f('both', '', '').title], ['花火', '花火 / aiko', '花火']);
  assert.deepEqual([f('free', '♪曲名（アーティスト名）').title, f('free', 'アーティスト - 曲名').title, f('free', '').title], ['♪花火（aiko）', 'aiko - 花火', '花火']);
  assert.deepEqual([f('free', '♪曲名（アーティスト名）', '').title, f('free', 'アーティスト名 - 曲名', '').title, f('free', '曲名 / アーティスト名 ♪', '').title], ['♪花火', '花火', '花火 ♪']);
  // 曲名に「曲名」という字があっても、二重に置き換えない
  assert.equal(S.songText({ format: 'free', template: '曲名/アーティスト名' }, { title: '曲名のないアーティスト', artist: '曲名' }).title, '曲名のないアーティスト/曲名');
  assert.equal(S.cleanState({ items: [], format: 'x' }).format, '');
});

test('前の配信で歌った曲だけを片付ける', () => {
  const s = S.next(S.next(make('a', 'b', 'c'), 1000), 2000);
  assert.equal(S.dropOld(s, 2000 + 11 * 3600e3), s);
  const old = S.dropOld(s, 2000 + 13 * 3600e3);
  assert.deepEqual([old.items.map(i => i.id), old.cur, S.dropOld(make('a'), 1e13).items.length], [['c'], null, 1]);
});
test('前の配信の開始時刻は使わない', () => {
  assert.deepEqual([S.sameStream(1000, 2000), S.sameStream(1000, 1000 + 86400e3), S.sameStream(3000, 2000), S.sameStream(null, 5)], [true, false, false, false]);
});
test('「次に歌う」は、いまの曲のすぐ後ろへ移す。飛ばした曲も戻せ、2回重なっても同じ', () => {
  const ids = s => s.items.map(i => i.id).join('');
  const four = make('a', 'b', 'c', 'd');
  assert.equal(ids(S.ops.soon('c')(four)), 'cabd');              // 歌い始める前
  const now = S.jump(four, 'b', 1);                              // a を飛ばして b
  assert.deepEqual(four.items.map(i => S.canBeNext(now, i.id)), [true, false, false, true]);
  const s = S.ops.soon('d')(now);
  assert.deepEqual([ids(s), S.upcoming(s).id, S.ops.soon('d')(s) === s], ['abdc', 'd', true]);
  assert.deepEqual([ids(S.ops.soon('a')(now)), S.upcoming(S.ops.soon('a')(now)).id], ['bacd', 'a']);
  const last = S.jump(four, 'd', 1);                             // 後ろに曲がない
  assert.equal(S.upcoming(S.ops.soon('a')(last)).id, 'a');
});
