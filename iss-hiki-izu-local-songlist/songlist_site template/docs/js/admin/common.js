/** 管理画面の共通部品（合言葉の保存・API呼び出し・表示ヘルパー） */
import { $ } from '../utils.js';

export const adminToken = $('#admin-token');
export const adminRemember = $('#admin-token-remember');
export const LOGIN_KEY = 'izu-admin-login';
const LEGACY_TOKEN_KEY = 'adminToken';
let adminLoggedIn = false;

if (adminToken) {
  const saved = localStorage.getItem(LEGACY_TOKEN_KEY) || '';
  if (saved) localStorage.removeItem(LEGACY_TOKEN_KEY);
  // 昔の保存データ（合言葉そのもの）は入力欄には引き継ぐ
  if (saved && !saved.startsWith('v2.')) adminToken.value = saved;
  if (localStorage.getItem(LOGIN_KEY)) {
    adminLoggedIn = true;
    adminToken.placeholder = 'ログイン中（変更する時だけ入力）';
    if (adminRemember) adminRemember.checked = true;
  }
  adminToken.addEventListener('input', () => {
    adminLoggedIn = false;
    localStorage.removeItem(LOGIN_KEY);
    adminToken.placeholder = 'ADMIN_TOKENを設定した場合だけ入力';
  });
}
/** ログインが切れた時に呼ぶ。次は合言葉から始める */
export function clearAdminSession() {
  adminLoggedIn = false;
  localStorage.removeItem(LOGIN_KEY);
  if (adminToken) adminToken.placeholder = 'ADMIN_TOKENを設定した場合だけ入力';
}
/** 合言葉を Cookie のログインに交換する。合言葉もトークンも JS には残さない */
export async function ensureAdminSession() {
  if (adminLoggedIn) return true;
  const raw = adminToken?.value?.trim() || '';
  if (!raw) throw new Error('管理トークンを入れてください。');
  const res = await fetch('/api/admin/session', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-admin-token': raw },
    body: JSON.stringify({ remember: !!adminRemember?.checked }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(data.error || String(res.status)), { status: res.status });
  adminLoggedIn = true;
  if (adminToken) { adminToken.value = ''; adminToken.placeholder = 'ログイン中（変更する時だけ入力）'; }
  localStorage.setItem(LOGIN_KEY, data.role || 'admin');
  return true;
}
export function parseDate(value) {
  if (!value) return null;
  const text = String(value).replaceAll('/', '-');
  const m = text.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (!m) return null;
  const date = new Date(+m[1], +m[2] - 1, +m[3]);
  date.setHours(0, 0, 0, 0);
  return date;
}

export function setBadge(ok, text) {
  const badge = $('#api-badge');
  badge.textContent = text;
  badge.classList.toggle('accent', ok);
}

export function stat(label, value, unit = '') {
  return `
    <div class="stat-card">
      <div class="stat-label">${label}</div>
      <div class="stat-value">${value}<span class="stat-unit">${unit}</span></div>
    </div>
  `;
}

export function statusRow(label, value, tone = '') {
  return `<div class="admin-status-row ${tone}"><span>${label}</span><strong>${value}</strong></div>`;
}


export function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (ch) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  }[ch]));
}

export function adminHeaders() {
  const role = localStorage.getItem(LOGIN_KEY) || 'admin';
  return { 'content-type': 'application/json', 'x-admin-role': role };
}
$('#admin-logout')?.addEventListener('click', async () => {
  if (!confirm('ログアウトします。よろしいですか？')) return;
  try { await fetch('/api/admin/session/logout', { method: 'POST', headers: adminHeaders() }); } catch (_) { /* すでに切れている */ }
  clearAdminSession();
  location.reload();
});

export async function adminApi(path, body) {
  await ensureAdminSession();
  const res = await fetch(`/api/admin/${path}`, {
    method: body ? 'POST' : 'GET',
    headers: adminHeaders(),
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json();
  if (!res.ok) {
    if (res.status === 401) clearAdminSession();
    throw new Error(data.error || 'Request failed');
  }
  return data;
}

export function streamFormData() {
  return {
    channelCode: $('#channel').value,
    streamedOn: $('#streamed-on').value,
    sourceIndex: $('#source-index').value,
    title: $('#stream-title').value,
    url: $('#stream-url').value,
    songsText: $('#songs-text').value,
  };
}

export function liveFormData() {
  return {
    performedOn: $('#live-performed-on').value,
    sourceIndex: $('#live-source-index').value,
    title: $('#live-title').value,
    songsText: $('#live-songs-text').value,
  };
}
