/** 操作する側（/obs/ とセトリ制作）から、サーバー上のセトリにつなぐ */
import { createStore } from './store.js';
import { listen } from './link.js';

// ログイン中かどうかを他のタブへ知らせるためだけの目印（秘密ではない）
export const LOGIN_KEY = 'izu-obs-login';
const PIECE = 500000;                            // 大きな画像やデザインは、分けて送る

/**
 * onChange(state) はセトリが変わるたび、onInfo({ trouble, seen, started }) は様子が変わるたびに呼ぶ。
 * ログインが切れると info.expired が true になる。ログインし直せば、送れていない操作から続ける。
 * 最初からログインできていない時は、status が 401 の例外を投げる。
 */
/** 合言葉をログインに使う。成功すると HttpOnly Cookie が付く（合言葉もトークンも JS には残さない） */
export async function login(passphrase, remember = true) {
  const res = await fetch('/api/admin/session', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-admin-token': passphrase },
    body: JSON.stringify({ remember, scope: 'obs' }),
    signal: AbortSignal.timeout(20000),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(data.error || String(res.status)), { status: res.status });
  return data;
}

export async function connect({ token = '', onChange, onInfo = () => {} }) {
  async function admin(path, body) {
    const role = typeof localStorage !== 'undefined' ? localStorage.getItem(LOGIN_KEY) : '';
    const res = await fetch(`/api/admin/${path}`, {
      method: body ? 'POST' : 'GET',
      headers: {
        'content-type': 'application/json',
        ...(token ? { 'x-admin-token': token } : {}),
        ...(!token && ['admin', 'streamer', 'obs'].includes(role) ? { 'x-admin-role': role } : {}),
      },
      body: body && JSON.stringify(body),
      cache: 'no-store',
      signal: AbortSignal.timeout(20000),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw Object.assign(new Error(data.error || String(res.status)), { status: res.status });
    return data;
  }

  const info = { trouble: '', expired: false, seen: false, started: 0 };
  const tell = patch => { Object.assign(info, patch); onInfo(info); };
  const troubleOf = status => (status === 401 ? 'ログインが切れました。合言葉を入れ直してください' : 'サイトにつながりません。自動でつなぎ直しています');
  const fail = status => tell({ trouble: troubleOf(status), ...(status === 401 && { expired: true }) });
  const note = d => tell({ ...(!info.expired && { trouble: '' }), seen: d.views > 0, started: d.started });

  const first = await admin('obs-state');
  let key = first.key;
  const urlOf = () => { const url = new URL('/obs/view/', location.href); url.searchParams.set('key', key); return url.href; };
  const store = createStore({
    post: body => admin('obs-state', body),
    onChange,
    onError: error => (!error ? tell({ trouble: '' }) : error.status === 400 ? tell({ trouble: '保存できない内容でした' }) : fail(error.status)),
  });
  store.receive(first);
  note(first);
  const listener = listen({
    key: () => key,
    rev: () => store.rev,
    onData: d => { store.receive(d); note(d); },
    // 401 は、URLが作り直されたか、ログインが切れたか。ログインできていれば新しい key でつなぎ直す
    onError: async status => {
      if (status !== 401) { fail(status); return false; }
      return refresh();
    },
  });

  async function refresh() {
    const before = key;
    try {
      const now = await admin('obs-state');
      key = now.key;
      store.receive(now);
      tell({ expired: false });
      note(now);
    } catch (error) { fail(error.status); return false; }
    return key !== before;
  }
  async function request(path, body) {
    try { return await admin(path, body); } catch (error) {
      if (error.status === 401) fail(401);
      throw error;
    }
  }
  /** 別のタブでログインし直した時は、こちらも続きから動かす */
  const onStorage = e => {
    if (e.key !== LOGIN_KEY) return;
    if (!e.newValue) { fail(401); return; }   // 別のタブでログアウトされた
    site.relogin();
  };
  addEventListener('storage', onStorage);

  const site = {
    store,
    info,
    stop() { removeEventListener('storage', onStorage); listener.stop(); },
    get viewUrl() { return urlOf(); },
    async relogin(next) {
      if (next) token = next;
      await refresh();
      if (!info.expired) { listener.hurry(); store.flush(); }
    },
    logout: () => request('session/logout', { scope: 'obs' }),
    logoutOthers: () => request('session/logout-others', { scope: 'obs' }),
    async rotateKey() {
      const result = await request('obs-key', {});
      if (result?.key) key = result.key;
      return site.viewUrl;
    },
    async saveFile(name, text) {
      for (let i = 0; i * PIECE < text.length; i++) await admin('obs-file', { name, part: i, body: text.slice(i * PIECE, (i + 1) * PIECE) });
    },
    removeFile: name => admin('obs-file', { name, remove: true }).catch(() => {}),
  };
  return site;
}
