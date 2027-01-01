import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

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

const fakeDocument = { getElementById: () => null };

test('view/state: URLの key と design を読み取る', async () => {
  await withGlobals({
    location: { search: '?key=abc123&design=my-test' },
    document: fakeDocument,
  }, async () => {
    const state = await import('../docs/obs/view/view/state.js?case=params');
    assert.equal(state.viewKey, 'abc123');
    assert.equal(state.fixedDesign, 'my-test');
    assert.equal(state.FALLBACK, 'widget');
    assert.equal(state.root, null);
    assert.equal(state.sheet, null);
  });
});

test('view/layout: 一覧の行の動き（rowFrames）は端で薄くなり、clippedなら等速', async () => {
  await withGlobals({ location: { search: '' }, document: fakeDocument }, async () => {
    const { rowFrames } = await import('../docs/obs/view/view/layout.js');
    assert.deepEqual(rowFrames('Y', 0, 20, 100, 300, true), [
      { offset: 0, translate: '0px 0px', opacity: 1 },
      { offset: 1, translate: '0px -300px', opacity: 1 },
    ]);
    const frames = rowFrames('X', 0, 20, 100, 300, false);
    assert.deepEqual(frames.map(f => f.offset), [0, 24 / 300, 1]);
    assert.deepEqual(frames.map(f => f.translate), ['0px 0px', '-24px 0px', '-300px 0px']);
    assert.deepEqual(frames.map(f => f.opacity), [1, 0, 0]);
  });
});

test('view/layout: 線に沿った動き（pathFrames）は始点と終点を0/1にそろえる', async () => {
  await withGlobals({ location: { search: '' }, document: fakeDocument }, async () => {
    const { pathFrames } = await import('../docs/obs/view/view/layout.js');
    const line = { getAttribute: () => 'M0 0L100 0', getPointAtLength: (d) => ({ x: d, y: 0 }), length: 100 };
    const path = { lines: [{ line, length: 100 }], fade: 40, total: 100, point: (l, d) => `${l.line.getPointAtLength(d).x}px 0px` };
    const frames = pathFrames(path, 100, 100);
    assert.equal(frames[0].offset, 0);
    assert.equal(frames.at(-1).offset, 1);
    assert.equal(frames[0].translate, '100px 0px');
    assert.equal(frames.at(-1).translate, '0px 0px');
    // 線の上を一度も通らない範囲なら、透明の2フレームを返す
    assert.deepEqual(pathFrames(path, 200, 50), [{ opacity: 0 }, { opacity: 0 }]);
  });
});

test('view/update: keyOf は部品・文字種・画像srcで要素を見分ける', async () => {
  await withGlobals({ location: { search: '' }, document: fakeDocument }, async () => {
    const { keyOf, COUNTERS, STYLES, STYLE_OF } = await import('../docs/obs/view/view/update.js');
    const el = (nodeName, dataset, src) => ({ nodeName, dataset, getAttribute: (n) => (n === 'src' ? src : null) });
    assert.equal(keyOf(el('P', { part: 'now', text: 'title' })), 'P|now|title|');
    assert.equal(keyOf(el('IMG', {}, 'art/night.webp')), 'IMG|||art/night.webp');
    assert.equal(COUNTERS.test('sung'), true);
    assert.equal(COUNTERS.test('title'), false);
    assert.equal(STYLE_OF['和'], 'ink');
    assert.equal(STYLES[STYLE_OF['宇宙・星']], STYLES.star);
  });
});

test('OBS表示のオフラインキャッシュ対象に、view/ の全モジュールが入っている', () => {
  const entry = readFileSync(join(root, 'docs/obs/view/view.js'), 'utf8');
  const match = entry.match(/keepOffline\(\[([\s\S]*?)\]\)/);
  assert.ok(match, 'keepOffline の一覧が見つかりません');
  const list = match[1];
  for (const file of readdirSync(join(root, 'docs/obs/view/view'))) {
    if (!file.endsWith('.js')) continue;
    assert.match(list, new RegExp(`['"]view/${file}['"]`), `keepOffline に view/${file} がありません`);
  }
  for (const required of ['view.css', 'view.js', '../setlist.js', '../link.js', '../pack.js']) {
    assert.match(list, new RegExp(`['"]${required.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}['"]`));
  }
});

test('操作パネルにサイトで曲を選ぶリンクがあり、合言葉なしの案内は操作パネルへ誘導する', () => {
  const index = readFileSync(join(root, 'docs/obs/index.html'), 'utf8');
  assert.match(index, /id="open-site"[^>]*href="\.\.\/\?tab=songs&audience=singer"/);
  const storage = readFileSync(join(root, 'docs/js/views/songs/setlist-planner/storage.js'), 'utf8');
  assert.match(storage, /<a href="obs\/">操作パネル<\/a>/);
  assert.doesNotMatch(storage, /配信者ページ/);
});

test('view/layout: 曲がまだない一覧は、枠だけにして流さない', async () => {
  await withGlobals({ location: { search: '' }, document: fakeDocument }, async () => {
    const { flow } = await import('../docs/obs/view/view/layout.js');
    const { ctx } = await import('../docs/obs/view/view/state.js');
    const blank = { classList: { contains: (c) => c === 'blank' } };
    for (const kind of ['scroll', 'across', 'stack', 'path']) {
      const removed = [];
      const box = { dataset: { list: kind }, classList: { remove: (c) => removed.push(c) }, querySelectorAll: () => [{ children: [blank, blank, blank] }] };
      let stopped = 0;
      ctx.lists.set(box, { stop: () => { stopped++; } });
      flow(box);
      assert.equal(stopped, 1);            // 空にした時、前の流れは止まる
      assert.equal(ctx.lists.has(box), false);
      assert.deepEqual(removed, ['is-long']);
    }
  });
});
