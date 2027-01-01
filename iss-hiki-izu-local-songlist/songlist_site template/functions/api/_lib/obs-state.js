/**
 * OBS用セトリの置き場所（obs-relay/）への取り次ぎ。
 *
 * 書くのは /api/admin/obs-state（合言葉が必要）、読むのは /api/obs-state。
 * 読む側のURLはOBSに貼るので、合言葉ではなく、合言葉から作った読み取り専用の key を付ける。
 */
const encoder = new TextEncoder();

/** OBS_TOKEN（未設定なら STREAMER_TOKEN）を変えるか、閲覧キーを再発行すると key も変わり、前のURLでは読めなくなる */
export async function viewKey(env) {
  const secret = env.OBS_TOKEN || env.STREAMER_TOKEN || env.ADMIN_TOKEN;
  if (!secret) return '';
  // 中継役に届かない時は失敗にする。違う key を作ると、正しいURLまで「古い」と断ってしまう
  const res = await room(env, '/view-secret');
  if (!res.ok) throw new Error(`OBS用の中継役が応答しません（${res.status}）`);
  const epoch = (await res.text()).trim();
  const key = await crypto.subtle.importKey('raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sign = await crypto.subtle.sign('HMAC', key, encoder.encode(`obs-view:${epoch}`));
  return [...new Uint8Array(sign)].slice(0, 12).map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** path は /state /file /live */
export function room(env, path, init) {
  if (!env.OBS_ROOM) throw new Error('OBS用の中継役（OBS_ROOM）がつながっていません');
  return env.OBS_ROOM.get(env.OBS_ROOM.idFromName('main')).fetch(new Request(`https://room${path}`, init));
}

export const readState = async (env) => (await room(env, '/state')).json();

/** 保存できない内容なら null */
export async function save(env, path, input) {
  const res = await room(env, path, { method: 'POST', body: JSON.stringify(input) });
  if (res.status === 400) return null;
  if (!res.ok) throw new Error(`OBS用の中継役が応答しません（${res.status}）`);
  return res.json();
}
