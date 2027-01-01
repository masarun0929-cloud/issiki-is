/** 配信者メニューの共通部品（合言葉・API呼び出し・共有状態） */
export const $ = (id) => document.getElementById(id);
export const TOKEN_KEY = 'izu-streamer-token';

export const REQUEST_STATUS = {
  unregistered: '未確認',
  practicing: '練習中',
  singable: '歌える',
  sung: '歌唱済み',
  rejected: '対象外',
};

export const QUESTION_TYPES = {
  text: '短い文（1行）',
  textarea: '長い文（ひとこと・感想）',
  choice: '選択肢からひとつ',
  multi: '選択肢からいくつでも',
};

export const state = {
  campaigns: [],
  editing: null,     // 編集中の企画（新規なら slug 空）
  results: null,
  cards: [],
  yevCards: [],      // 年末投票で届いた一言のカード
  yevCardsLoaded: false,
};

export function escapeHtml(value) {
  return String(value == null ? '' : value)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

export const LOGIN_KEY = 'izu-streamer-login';
const LEGACY_TOKEN_KEY = 'izu-streamer-token';
let loggedIn = false;

/** 合言葉を Cookie のログインに交換する。合言葉もトークンも JS には残さない */
async function ensureSession() {
  if (loggedIn) return true;
  const raw = $('token')?.value?.trim() || '';
  if (!raw) return false;
  const res = await fetch('/api/admin/session', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-admin-token': raw },
    body: JSON.stringify({ remember: !!$('token-remember')?.checked, scope: 'streamer' }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(data.error || String(res.status)), { status: res.status });
  loggedIn = true;
  if ($('token')) $('token').value = '';
  localStorage.setItem(LOGIN_KEY, data.role || 'streamer');
  return true;
}

/** 管理APIを叩く。ログインは HttpOnly Cookie で送られる */
export async function api(path, { method = 'GET', body } = {}) {
  if (!loggedIn && !($('token')?.value?.trim())) throw new Error('合言葉を入れてください。');
  try { await ensureSession(); }
  catch (err) {
    if (err.status === 401) throw new Error('合言葉が違うようです。もう一度確認してください。');
    if (err.status === 429) throw err;
    if (err.status === 503) throw new Error('サイト側の準備がまだ整っていません。この画面を用意した人に伝えてください。');
    throw new Error('サイトにつながりませんでした。もう一度試してください。');
  }
  const role = localStorage.getItem(LOGIN_KEY) || 'streamer';
  const res = await fetch(path, {
    method,
    headers: { 'content-type': 'application/json', 'x-admin-role': role },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 401) {
      loggedIn = false;
      localStorage.removeItem(LOGIN_KEY);
      throw new Error('ログインが切れました。合言葉をもう一度入れてください。');
    }
    if (res.status === 503) {
      throw new Error('サイト側の準備がまだ整っていません。この画面を用意した人に伝えてください。');
    }
    throw new Error(data.error || 'うまくいきませんでした');
  }
  return data;
}

// ── 合言葉 ──────────────────────────────────────────────────────────────────

export function initToken() {
  const field = $('token');
  const remember = $('token-remember');
  const status = $('token-status');
  // 昔の保存データ（合言葉そのもの）は残さない。入力欄には引き継ぐ
  const legacy = localStorage.getItem(LEGACY_TOKEN_KEY);
  if (legacy) {
    localStorage.removeItem(LEGACY_TOKEN_KEY);
    if (!legacy.startsWith('v2.')) field.value = legacy;
  }
  if (localStorage.getItem(LOGIN_KEY)) {
    loggedIn = true;
    if (remember) remember.checked = true;
    status.textContent = 'ログイン中です。しばらく使わないと、合言葉の入れ直しが必要です。';
  }
  field.addEventListener('change', () => {
    loggedIn = false;
    localStorage.removeItem(LOGIN_KEY);
  });
  $('token-logout')?.addEventListener('click', async () => {
    if (!confirm('ログアウトします。よろしいですか？')) return;
    const role = localStorage.getItem(LOGIN_KEY) || 'streamer';
    try { await fetch('/api/admin/session/logout', { method: 'POST', headers: { 'content-type': 'application/json', 'x-admin-role': role } }); } catch (_) { /* すでに切れている */ }
    loggedIn = false;
    localStorage.removeItem(LOGIN_KEY);
    field.value = '';
    status.textContent = 'ログアウトしました。';
  });
}
