/**
 * 管理APIの認可。
 *
 * トークンは2本立てにしている。
 *   ADMIN_TOKEN    … 開発者用。従来どおり管理APIのすべてに通る。
 *   STREAMER_TOKEN … 配信者用。下の一覧にあるルートにしか通らない。
 *
 * 配信者には歌枠の編集・削除や静的データ生成を触らせない。
 * 誤操作で歌唱データが壊れると元に戻せないため、
 * 「本人にしか判断できないもの」だけを通す考え方で一覧を作っている。
 *
 * 合言葉が使えるのは /api/admin/session だけ。そこで受け取ったログイン用のトークンを
 * ブラウザに保存する。使わないまま既定24時間（SESSION_TTL_MINUTES）で切れる。
 * 既定7日（SESSION_MAX_HOURS）を過ぎたログインは、次に12時間使わなかった時に切れる。
 * 使っている途中では切らない（配信中に操作できなくなるため）。途中でも取り消せる
 * （記録は D1 の auth_sessions）。
 */

/**
 * 配信者トークンで通してよい /api/admin/ 以下のルート。
 * ここに無いものはすべて 401 になる（追加するときはその都度ここへ）。
 */
const STREAMER_ADMIN_ROUTES = [
  /^health$/,                              // 画面の疎通確認
  /^song-requests$/,                       // リクエスト一覧
  /^song-requests\/\d+$/,                  // 状態・票数の変更
  /^song-requests\/\d+\/delete$/,          // 削除
  /^songs\/search$/,                       // 読むだけ。もう歌った曲か確かめる用
];

// 操作パネル（/obs/）とサイトのOBS同期用。OBS_TOKEN を設定した時だけ配信者メニューと分かれる
const OBS_ADMIN_ROUTES = [
  /^health$/,
  /^obs-(state|file)$/,
  /^obs-key$/,
];

/**
 * トークン比較用。文字列の比較で処理時間が変わらないようにする。
 * 長さが違っても、最後まで同じ回数だけ比べる。
 */
export function safeEqual(a, b) {
  const left = new TextEncoder().encode(String(a ?? ''));
  const right = new TextEncoder().encode(String(b ?? ''));
  let diff = left.length ^ right.length;
  const length = Math.max(left.length, right.length);
  for (let i = 0; i < length; i += 1) {
    diff |= (left[i] ?? 0) ^ (right[i] ?? 0);
  }
  return diff === 0;
}

function fail(message, status) {
  const error = new Error(message);
  error.status = status;
  return error;
}

const HOUR = 60 * 60 * 1000;
const DEFAULT_TTL = 24 * HOUR;          // 使わずにこれだけ経つと切れる（使うたびに延びる）
const DEFAULT_MAX_TTL = 7 * 24 * HOUR;  // これを過ぎたら、次に REST だけ使わなかった時に切れる
const REST = 12 * HOUR;                 // 配信と配信の間とみなす長さ。使っている途中では切らない
const FAIL_MAX = 10;                    // 続けてこれだけ間違えたら
const FAIL_WAIT = 15 * 60 * 1000;       // しばらく受け付けない
const encoder = new TextEncoder();

const TABLES = [
  'CREATE TABLE IF NOT EXISTS auth_sessions (id TEXT PRIMARY KEY, role TEXT NOT NULL, created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL)',
  'CREATE TABLE IF NOT EXISTS auth_failures (who TEXT PRIMARY KEY, count INTEGER NOT NULL, until INTEGER NOT NULL)',
];

/** 表がまだ無い時だけ作って、もう一度行う */
async function db(env, run) {
  if (!env.DB) throw fail('D1 binding DB is missing', 500);
  try { return await run(env.DB); } catch (error) {
    if (!/no such table/i.test(String(error?.message))) throw error;
    for (const sql of TABLES) await env.DB.prepare(sql).run();
    return run(env.DB);
  }
}

function ttlOf(env) {
  const minutes = Number(env.SESSION_TTL_MINUTES);
  return minutes >= 5 && minutes <= 7 * 24 * 60 ? minutes * 60 * 1000 : DEFAULT_TTL;
}

function maxTtlOf(env) {
  const hours = Number(env.SESSION_MAX_HOURS);
  return hours >= 1 && hours <= 30 * 24 ? hours * 60 * 60 * 1000 : DEFAULT_MAX_TTL;
}

function failLimits(env) {
  const max = Number(env.LOGIN_FAIL_MAX);
  const minutes = Number(env.LOGIN_FAIL_WAIT_MINUTES);
  return {
    max: Number.isFinite(max) && max >= 3 && max <= 1000 ? Math.floor(max) : FAIL_MAX,
    wait: (Number.isFinite(minutes) && minutes >= 1 && minutes <= 1440 ? minutes : 15) * 60 * 1000,
  };
}

const secretOf = (role, env) => {
  if (role === 'admin') return env.ADMIN_TOKEN;
  if (role === 'obs') return env.OBS_TOKEN || '';
  return env.STREAMER_TOKEN;
};
const cookieName = role => (role === 'admin' ? 'obs_admin' : role === 'obs' ? 'obs_tool' : 'obs_streamer');

/** ブラウザから来たログイン用トークン。ヘッダー（API用）か、役割ごとの HttpOnly Cookie */
function tokensFromRequest(request) {
  const header = request.headers.get('x-admin-token');
  if (header) return [header];
  const cookie = request.headers.get('cookie') || '';
  // ブラウザは画面の役割を教える。管理者と配信者の両方にログインしていても、
  // 配信者画面が管理者Cookieで権限を昇格しないように、その役割のCookieだけを見る
  const hint = request.headers.get('x-admin-role');
  const roles = ['admin', 'streamer', 'obs'].includes(hint) ? [hint] : ['admin', 'streamer', 'obs'];
  const out = [];
  for (const role of roles) {
    const match = cookie.match(new RegExp(`(?:^|;\\s*)${cookieName(role)}=([^;]+)`));
    if (match) out.push(decodeURIComponent(match[1]));
  }
  return out;
}

/** ログイン時に付ける HttpOnly Cookie。remember=false ならブラウザを閉じると消える */
export function sessionCookie(token, request, remember, role) {
  const maxAge = 400 * 24 * 60 * 60;   // 期限はサーバーが決める。Cookie が先に消えると配信中に切れるので、長くしておく
  const secure = new URL(request.url).protocol === 'https:' ? '; Secure' : '';
  return `${cookieName(role)}=${token}; Path=/; HttpOnly; SameSite=Strict${remember ? `; Max-Age=${maxAge}` : ''}${secure}`;
}

export function clearSessionCookie(request, role) {
  const secure = new URL(request.url).protocol === 'https:' ? '; Secure' : '';
  return `${cookieName(role)}=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0${secure}`;
}

async function hmacHex(secret, text) {
  const key = await crypto.subtle.importKey('raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sign = await crypto.subtle.sign('HMAC', key, encoder.encode(text));
  return [...new Uint8Array(sign)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** ログイン失敗の記録用キー。IPそのものは保存せず、サーバーの合言葉で混ぜたハッシュにする */
async function loginWho(request, env) {
  const ip = request.headers.get('CF-Connecting-IP')
    || request.headers.get('x-forwarded-for')
    || request.headers.get('x-real-ip')
    || 'unknown';
  const secret = env.OBS_TOKEN || env.STREAMER_TOKEN || env.ADMIN_TOKEN || 'login';
  return hmacHex(secret, `login:${ip}`);
}

/**
 * 保存するのは、トークンそのものではなく照合用の値だけ。
 * 合言葉も混ぜるので、その合言葉を変えると、その権限のログインは使えなくなる。
 */
async function sessionId(token, env) {
  const role = { a: 'admin', s: 'streamer', o: 'obs' }[/^v2\.([aso])\.[\w-]{43}$/.exec(token || '')?.[1]];
  const secret = role && secretOf(role, env);
  if (!secret) return null;
  const key = await crypto.subtle.importKey('raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sign = await crypto.subtle.sign('HMAC', key, encoder.encode(token));
  return { role, id: [...new Uint8Array(sign)].map((b) => b.toString(16).padStart(2, '0')).join('') };
}

/** このリクエストに付いている、有効なログイン全部。同じブラウザで役割ごとにログインしていると複数になる */
async function findSessions(request, env) {
  const now = Date.now(), ttl = ttlOf(env), maxTtl = maxTtlOf(env), out = [];
  for (const token of tokensFromRequest(request)) {
    const found = await sessionId(token, env);
    if (!found) continue;
    const row = await db(env, (d) => d.prepare('SELECT created_at, expires_at FROM auth_sessions WHERE id = ? AND role = ?').bind(found.id, found.role).first());
    if (!row) continue;
    const rested = now - (row.expires_at - ttl) >= Math.min(ttl, REST);   // expires_at - ttl は、最後に使った時刻
    if (row.expires_at <= now || (row.created_at + maxTtl <= now && rested)) {
      await db(env, (d) => d.prepare('DELETE FROM auth_sessions WHERE id = ?').bind(found.id).run()).catch(() => {});
      continue;
    }
    out.push({ ...found, expires: row.expires_at });
  }
  return out;
}

/** roles のうち、先に書いた役割のログインを選ぶ。選んだものは期限を延ばす */
async function pick(sessions, roles, env) {
  const mine = roles.map((role) => sessions.find((x) => x.role === role)).find(Boolean);
  if (!mine) return null;
  const now = Date.now(), ttl = ttlOf(env);
  // 毎回書かず、期限が少し減った時だけ延ばす
  if (mine.expires < now + ttl - ttl / 24) {
    await db(env, (d) => d.prepare('UPDATE auth_sessions SET expires_at = ? WHERE id = ?').bind(now + ttl, mine.id).run());
  }
  return mine;
}

/** どの画面からの操作か（scope）ごとに、使ってよい役割。OBS_TOKEN が未設定なら、操作パネルは配信者の合言葉を兼用する */
function rolesOf(scope, env) {
  if (scope === 'obs') return [env.OBS_TOKEN ? 'obs' : 'streamer', 'admin'];
  if (scope === 'streamer') return ['streamer', 'admin'];
  return ['admin', 'obs', 'streamer'];
}

/**
 * 合言葉を、ログイン用のトークンに交換する。合言葉が使えるのはここだけ。
 * トークンはただの乱数なので、盗まれても合言葉は割り出せない。
 * scope を付けると、その画面で使えない合言葉は断る。
 */
export async function issueSession(request, env, scope) {
  if (!env.ADMIN_TOKEN && !env.STREAMER_TOKEN && !env.OBS_TOKEN) throw fail('ADMIN_TOKEN is not configured', 503);
  if (env.OBS_TOKEN && env.STREAMER_TOKEN && safeEqual(env.OBS_TOKEN, env.STREAMER_TOKEN)) throw fail('OBS_TOKEN と STREAMER_TOKEN は別の値にしてください', 503);
  if (env.OBS_TOKEN && env.ADMIN_TOKEN && safeEqual(env.OBS_TOKEN, env.ADMIN_TOKEN)) throw fail('OBS_TOKEN と ADMIN_TOKEN は別の値にしてください', 503);
  const now = Date.now();
  const who = await loginWho(request, env);
  const limits = failLimits(env);
  const failed = await db(env, (d) => d.prepare('SELECT count, until FROM auth_failures WHERE who = ?').bind(who).first());
  if (failed && failed.until > now && failed.count >= limits.max) {
    throw fail('間違いが続いたため、しばらく受け付けを止めています。時間をおいてから入れてください', 429);
  }

  const raw = request.headers.get('x-admin-token') || '';
  const role = rolesOf(scope, env).find((r) => secretOf(r, env) && safeEqual(raw, secretOf(r, env)));
  if (!role) {
    await db(env, (d) => d.prepare(`INSERT INTO auth_failures (who, count, until) VALUES (?1, 1, ?2)
      ON CONFLICT(who) DO UPDATE SET count = CASE WHEN until > ?3 THEN count + 1 ELSE 1 END, until = ?2`).bind(who, now + limits.wait, now).run());
    throw fail('Invalid admin token', 401);
  }

  const random = btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32)))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const token = `v2.${role[0]}.${random}`;
  const expires = now + ttlOf(env);
  await db(env, (d) => d.batch([
    d.prepare('DELETE FROM auth_sessions WHERE expires_at <= ?').bind(now),
    d.prepare('DELETE FROM auth_failures WHERE who = ? OR until <= ?').bind(who, now),
  ]));
  const { id } = await sessionId(token, env);
  await db(env, (d) => d.prepare('INSERT INTO auth_sessions (id, role, created_at, expires_at) VALUES (?, ?, ?, ?)').bind(id, role, now, expires).run());
  return { token, role, expiresAt: new Date(expires).toISOString() };
}

/** この端末の、その画面のログインを終える。終えた役割を返す */
export async function logout(request, env, scope) {
  const mine = await pick(await findSessions(request, env), rolesOf(scope, env), env);
  if (!mine) throw fail('Invalid admin token', 401);
  await db(env, (d) => d.prepare('DELETE FROM auth_sessions WHERE id = ?').bind(mine.id).run());
  return mine.role;
}

/**
 * ほかの端末のログインを全部終える。この端末のログインは、役割が違うものも残す。
 * 終えられるのは自分と同じ役割のログインだけ。管理者は全員分。
 */
export async function logoutOthers(request, env, scope) {
  const sessions = await findSessions(request, env);
  const mine = await pick(sessions, rolesOf(scope, env), env);
  if (!mine) throw fail('Invalid admin token', 401);
  const keep = sessions.map((x) => x.id);
  await db(env, (d) => d.prepare(`DELETE FROM auth_sessions WHERE id NOT IN (${keep.map(() => '?').join(', ')}) AND (role = ? OR ? = 'admin')`).bind(...keep, mine.role, mine.role).run());
  return { ok: true };
}

/**
 * 管理者か配信者として来ていれば、その権限を返す。違えば null。
 * 操作パネル用のログイン（obs）は、ここでは権限なしとして扱う。
 * 合言葉そのものは受け付けない（/api/admin/session で交換してから使う）。
 * @returns {Promise<'admin' | 'streamer' | null>}
 */
export async function authLevel(request, env) {
  return (await pick(await findSessions(request, env), ['admin', 'streamer'], env))?.role ?? null;
}

/** 配信者トークンがこのルートを使ってよいか */
export function isStreamerRoute(path) {
  return STREAMER_ADMIN_ROUTES.some((re) => re.test(path));
}

/** 操作パネル用のログインがこのルートを使ってよいか */
export function isObsRoute(path) {
  return OBS_ADMIN_ROUTES.some((re) => re.test(path));
}

/**
 * /api/admin/ 以下の認可。
 * ADMIN_TOKEN は全ルート、STREAMER_TOKEN は許可された一覧のみ。
 */
export async function assertAdminAccess(request, env, path) {
  // どれかの合言葉が未設定なら拒否する。
  // 素通りさせると、設定し忘れたまま公開したときに
  // 管理API(曲・歌枠・リクエストの編集/削除)が誰でも叩ける状態になるため。
  if (!env.ADMIN_TOKEN && !env.STREAMER_TOKEN && !env.OBS_TOKEN) {
    throw fail('ADMIN_TOKEN is not configured', 503);
  }
  // このルートを使ってよい役割の中から選ぶ。別の役割でもログインしていることがあるので、最初の1つで決めない
  const roles = [];
  if (isObsRoute(path)) roles.push(...rolesOf('obs', env));
  if (isStreamerRoute(path)) roles.push(...rolesOf('streamer', env));
  roles.push('admin');
  const sessions = await findSessions(request, env);
  const mine = await pick(sessions, roles, env);
  if (mine) return mine.role;
  if (sessions.length) throw fail('この操作は、いまのログインでは行えません', 401);
  throw fail('Invalid admin token', 401);
}

/**
 * 企画API用。配信者トークンでも管理トークンでも通る。
 * @returns {Promise<'admin' | 'streamer'>}
 */
export async function assertStreamerOrAdmin(request, env) {
  if (!env.ADMIN_TOKEN && !env.STREAMER_TOKEN) {
    throw fail('ADMIN_TOKEN is not configured', 503);
  }
  const level = await authLevel(request, env);
  if (!level) throw fail('Invalid admin token', 401);
  return level;
}
