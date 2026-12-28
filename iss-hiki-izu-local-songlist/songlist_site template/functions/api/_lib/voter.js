/**
 * 投票者の識別子をつくる。生IPは保存せず、ソルト付きハッシュだけを持つ。
 *
 * localStorage だけで重複を防いでも、API を直接叩かれれば何度でも投票できてしまう。
 * サーバー側でも「1人1票」にするための鍵として使う。
 *
 * namespace は機能ごとに分ける。同じ人でも曲リクエストと年末投票では
 * 別のハッシュになり、機能をまたいで同一人物だと突き合わせられない。
 *
 * ソルトの組み立てを変えると過去の票と一致しなくなる（投票済みの人が
 * もう一度投票できてしまう）ので、既定の名前空間では以前と同じ入力になるようにしてある。
 *
 * @副作用 なし
 */
export async function voterHash(request, env, namespace = 'song-request-vote') {
  const ip = request.headers.get('CF-Connecting-IP')
    || request.headers.get('x-forwarded-for')
    || 'unknown';
  // VOTE_SALT 未設定なら salt = namespace となり、曲リクエストは従来と同じ入力になる
  const salt = env.VOTE_SALT ? `${env.VOTE_SALT}:${namespace}` : namespace;
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${salt}:${ip}`));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
