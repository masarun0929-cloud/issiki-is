/** OBS用セトリの読み書き（実体は _lib/obs-state.js と obs-relay） */
import { readState, save, viewKey, room } from '../obs-state.js';
import { badRequest } from './common.js';

export async function openObsState(env) {
  return { ...await readState(env), key: await viewKey(env) };
}

export async function saveObs(env, path, input) {
  const result = await save(env, path, input);
  if (!result) throw badRequest('保存できない内容です');
  return result;
}

/** OBSの閲覧URLを無効にして、新しいURLを発行する */
export async function rotateObsKey(env) {
  const res = await room(env, '/view-secret/rotate', { method: 'POST' });
  if (!res.ok) throw new Error('OBS用の中継役が応答しません');
  return { ok: true, key: await viewKey(env) };
}
