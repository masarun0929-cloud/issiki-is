import test from 'node:test';
import assert from 'node:assert/strict';
import * as S from '../docs/obs/setlist.js';
import { startObsLive } from '../docs/js/views/songs/obs-live.js';

function makeEl(children = []) {
  const classes = new Set();
  return {
    children, textContent: '', title: '', disabled: false, hidden: false, onclick: null,
    classList: {
      toggle(name, on) { if (on) classes.add(name); else classes.delete(name); },
      contains(name) { return classes.has(name); },
    },
    setAttribute() {},
  };
}

function withDom(run) {
  const ids = ['obs-bar', 'obs-now', 'obs-next', 'obs-back', 'obs-visible', 'obs-undo', 'obs-note'];
  const els = Object.fromEntries(ids.map(id => [id, makeEl()]));
  els['obs-next'].children = [makeEl(), makeEl()];
  const bar = els['obs-bar'];
  bar._ui = false;
  bar.querySelector = (sel) => (bar._ui && sel === '#obs-next' ? els['obs-next'] : null);
  Object.defineProperty(bar, 'innerHTML', {
    set() { bar._ui = true; },
    get() { return ''; },
  });
  const prevDoc = globalThis.document;
  globalThis.document = {
    getElementById: (id) => els[id] || null,
    querySelectorAll: () => [],
  };
  return Promise.resolve(run({ els, $: (id) => els[id] })).finally(() => {
    globalThis.document = prevDoc;
  });
}

function fakeConnect({ seen = true, trouble = '' } = {}) {
  let state = S.emptyState();
  return async ({ onChange, onInfo }) => {
    const info = { trouble, seen, started: 0 };
    onInfo(info);
    return {
      store: {
        get busy() { return false; },
        view: () => state,
        update: async (op) => { state = op(state); onChange(state); },
      },
      info,
      viewUrl: 'https://example.test/obs/view/?key=k',
      stop() {},
    };
  };
}

const item = (id) => ({ id, title: id, artist: '', count: null, at: null });

test('obs-live: OBS接続中は「OBSと同期中」を出し、表示切替と次へが動く', async () => {
  await withDom(async ({ els, $ }) => {
    let items = [{ key: 'k1', title: '曲A', artist: '歌手A' }];
    const planner = {
      items: () => items,
      replace: (next) => { items = next; },
      findSong: () => null,
      isDragging: () => false,
      showCurrent: () => {},
    };
    const obs = await startObsLive('token', planner, fakeConnect({ seen: true }));
    assert.equal(els['obs-note'].textContent, 'OBSと同期中');
    assert.equal(els['obs-note'].classList.contains('is-on'), true);
    assert.equal(els['obs-visible'].textContent, 'OBSに表示中');
    assert.equal(els['obs-next'].children[0].textContent, '1曲目を始める');
    assert.equal(els['obs-next'].children[1].textContent, '曲A');

    // 表示の切り替え
    els['obs-visible'].onclick();
    await new Promise(r => setTimeout(r, 0));
    assert.equal(els['obs-visible'].textContent, 'OBSでは非表示');
    assert.equal(els['obs-visible'].classList.contains('is-off'), true);

    // 1曲目を始める → 最後の曲を終える
    els['obs-next'].onclick();
    await new Promise(r => setTimeout(r, 0));
    assert.equal(els['obs-now'].textContent, '曲A');
    assert.equal(els['obs-next'].children[0].textContent, '最後の曲を終える');
    obs.paint();
    assert.equal(els['obs-back'].disabled, false);
  });
});

test('obs-live: OBS未接続・接続トラブルを案内する', async () => {
  await withDom(async ({ els }) => {
    const planner = { items: () => [], replace() {}, findSong: () => null, isDragging: () => false, showCurrent() {} };
    await startObsLive('token', planner, fakeConnect({ seen: false }));
    assert.match(els['obs-note'].textContent, /OBSではまだ開かれていません/);
    assert.equal(els['obs-note'].classList.contains('is-on'), false);
  });
  await withDom(async ({ els }) => {
    const planner = { items: () => [], replace() {}, findSong: () => null, isDragging: () => false, showCurrent() {} };
    await startObsLive('token', planner, fakeConnect({ seen: true, trouble: 'サイトにつながりません' }));
    assert.equal(els['obs-note'].textContent, 'サイトにつながりません');
    assert.equal(els['obs-note'].classList.contains('is-warn'), true);
  });
});
