import test from 'node:test';
import assert from 'node:assert/strict';

function withWindow(search, run) {
  const prevWindow = globalThis.window;
  const calls = [];
  globalThis.window = {
    location: { search, pathname: '/' },
    history: {
      pushState: (...args) => calls.push(['push', args]),
      replaceState: (...args) => calls.push(['replace', args]),
    },
  };
  return Promise.resolve(run(calls)).finally(() => {
    globalThis.window = prevWindow;
  });
}

test('url-state: audience=singer を読み取り、URLにも書き出す', async () => {
  const { readUrlState, writeUrlState } = await import('../docs/js/url-state.js');
  await withWindow('?tab=songs&audience=singer', async () => {
    assert.deepEqual(readUrlState(), {
      tab: 'songs', channel: 'new', q: '', v: '', t: 0, audience: 'singer',
    });
  });
  await withWindow('?tab=songs&audience=unknown', async () => {
    assert.equal(readUrlState().audience, 'listener');
  });
  await withWindow('?tab=songs', async (calls) => {
    writeUrlState({ audience: 'singer' });
    assert.equal(calls[0][0], 'push');
    assert.equal(calls[0][1][2], '/?tab=songs&audience=singer');
  });
  await withWindow('?tab=songs&audience=singer', async (calls) => {
    writeUrlState({ audience: 'listener' });
    assert.equal(calls[0][1][2], '/?tab=songs');
  });
});
