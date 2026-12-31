/** 操作する側（/obs/ とセトリ制作）から、サーバー上のセトリにつなぐ */
import { createStore } from './store.js';
import { listen } from './link.js';

export const TOKEN_KEY = 'izu-streamer-token';   // 配信者ページ（streamer.js）と同じ
const PIECE = 500000;                            // 大きな画像やデザインは、分けて送る

/**
 * onChange(state) はセトリが変わるたび、onInfo({ trouble, seen, started }) は様子が変わるたびに呼ぶ。
 * 合言葉が違う時は、status が 401 の例外を投げる。
 */
export async function connect({ token, onChange, onInfo = () => {} }) {
  async function admin(path, body) {
    const res = await fetch(`/api/admin/${path}`, {
      method: body ? 'POST' : 'GET',
      headers: { 'content-type': 'application/json', 'x-admin-token': token },
      body: body && JSON.stringify(body),
      cache: 'no-store',
      signal: AbortSignal.timeout(20000),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw Object.assign(new Error(data.error || String(res.status)), { status: res.status });
    return data;
  }

  const info = { trouble: '', seen: false, started: 0 };
  const tell = patch => { Object.assign(info, patch); onInfo(info); };
  const troubleOf = status => (status === 401 ? '合言葉が変わりました。入れ直してください' : 'サイトにつながりません。自動でつなぎ直しています');
  const note = d => tell({ trouble: '', seen: d.views > 0, started: d.started });

  const first = await admin('obs-state');
  const store = createStore({
    post: body => admin('obs-state', body),
    onChange,
    onError: error => tell({ trouble: error ? (error.status === 400 ? '保存できない内容でした' : troubleOf(error.status)) : '' }),
  });
  store.receive(first);
  note(first);
  listen({
    key: first.key,
    rev: () => store.rev,
    onData: d => { store.receive(d); note(d); },
    onError: status => tell({ trouble: troubleOf(status) }),
  });

  return {
    store,
    info,
    viewUrl: `${new URL('/obs/view/', location.href).href}?key=${first.key}`,
    async saveFile(name, text) {
      for (let i = 0; i * PIECE < text.length; i++) await admin('obs-file', { name, part: i, body: text.slice(i * PIECE, (i + 1) * PIECE) });
    },
    removeFile: name => admin('obs-file', { name, remove: true }).catch(() => {}),
  };
}
