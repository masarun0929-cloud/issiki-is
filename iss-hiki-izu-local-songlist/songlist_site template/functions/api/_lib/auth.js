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
  /^obs-(state|file)$/,                    // OBS用セトリの操作
];

function fail(message, status) {
  const error = new Error(message);
  error.status = status;
  return error;
}

/**
 * どの権限で来ているかを返す。合致しなければ null。
 * @returns {'admin' | 'streamer' | null}
 */
export function authLevel(request, env) {
  const token = request.headers.get('x-admin-token');
  if (!token) return null;
  if (env.ADMIN_TOKEN && token === env.ADMIN_TOKEN) return 'admin';
  if (env.STREAMER_TOKEN && token === env.STREAMER_TOKEN) return 'streamer';
  return null;
}

/** 配信者トークンがこのルートを使ってよいか */
export function isStreamerRoute(path) {
  return STREAMER_ADMIN_ROUTES.some((re) => re.test(path));
}

/**
 * /api/admin/ 以下の認可。
 * ADMIN_TOKEN は全ルート、STREAMER_TOKEN は許可された一覧のみ。
 */
export function assertAdminAccess(request, env, path) {
  // どちらのトークンも未設定なら拒否する。
  // 素通りさせると、設定し忘れたまま公開したときに
  // 管理API(曲・歌枠・リクエストの編集/削除)が誰でも叩ける状態になるため。
  if (!env.ADMIN_TOKEN && !env.STREAMER_TOKEN) {
    throw fail('ADMIN_TOKEN is not configured', 503);
  }
  const level = authLevel(request, env);
  if (level === 'admin') return 'admin';
  if (level === 'streamer') {
    if (isStreamerRoute(path)) return 'streamer';
    throw fail('この操作は配信者用トークンでは行えません', 401);
  }
  throw fail('Invalid admin token', 401);
}

/**
 * 企画API用。配信者トークンでも管理トークンでも通る。
 * @returns {'admin' | 'streamer'}
 */
export function assertStreamerOrAdmin(request, env) {
  if (!env.ADMIN_TOKEN && !env.STREAMER_TOKEN) {
    throw fail('ADMIN_TOKEN is not configured', 503);
  }
  const level = authLevel(request, env);
  if (!level) throw fail('Invalid admin token', 401);
  return level;
}
