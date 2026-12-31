/**
 * 操作画面が持つセトリ。押した操作はすぐ画面に出し、裏でサーバーへ送る。
 *
 * 操作は「state を受け取り、新しい state を返す関数」で持つ。別の画面が先に書いていたら、
 * 届いた内容にもう一度重ねて送り直す。同じ操作が2回重なっても変わらないように書くこと。
 */
import { cleanState, emptyState } from './setlist.js';

const RETRY_MS = 2000;

/** post({ base, state }) は { rev } か { conflict, rev, state } を返し、つながらなければ例外を投げる */
export function createStore({ post, onChange, onError = () => {}, retry = RETRY_MS }) {
  let server = { rev: 0, state: emptyState() };
  let pending = [];
  let sending = false;
  const view = () => pending.reduce((s, op) => op(s), server.state);

  async function flush() {
    if (sending) return;
    sending = true;
    while (pending.length) {
      const count = pending.length;
      const state = view();
      if (state === server.state) { pending = []; break; }
      const base = server.rev;
      try {
        const result = await post({ base, state });
        if (result.conflict) server = { rev: result.rev, state: cleanState(result.state) };
        else {
          if (result.rev > server.rev) server = { rev: result.rev, state };
          pending.splice(0, count);
        }
        onError(null);
        onChange(view());
      } catch (error) {
        onError(error);
        if (error.status === 401) break;
        if (error.status === 400) { pending.splice(0, count); onChange(view()); continue; }
        await new Promise(done => setTimeout(done, retry));
      }
    }
    sending = false;
  }

  return {
    view,
    get rev() { return server.rev; },
    get busy() { return pending.length > 0; },
    flush,
    update(op) { pending.push(op); onChange(view()); return flush(); },
    receive({ rev, state }) {
      if (!(rev > server.rev) || state === undefined) return;
      server = { rev, state: cleanState(state) };
      onChange(view());
    },
  };
}
