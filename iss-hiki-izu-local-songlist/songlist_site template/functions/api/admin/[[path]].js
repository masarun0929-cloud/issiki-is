/**
 * 管理APIの入口（認可とルーティング）。
 * 実処理は _lib/admin/ 配下のモジュールに分けてある。
 */
import { assertAdminAccess, issueSession, logout, logoutOthers, sessionCookie, clearSessionCookie } from '../_lib/auth.js';
import { json, readJson, getChannels } from '../_lib/admin/common.js';
import {
  searchSongs, saveSongMetadata, importKeyReferenceCsv, syncKeyReferenceUrl,
} from '../_lib/admin/songs.js';
import {
  previewStream, addStream, listStreams, getStreamSetlist, getStreamForEdit,
  updateStreamInfo, replaceSetlist, deleteStream, saveTimestamps,
} from '../_lib/admin/streams.js';
import { openObsState, saveObs, rotateObsKey } from '../_lib/admin/obs.js';
import { addLiveEvent } from '../_lib/admin/live-events.js';
import { triggerStaticDataWorkflow } from '../_lib/admin/static-data.js';
import { listSongRequests, updateSongRequest, deleteSongRequest } from '../_lib/admin/song-requests.js';

async function route(request, env, path) {
  if (!env.DB) throw new Error('D1 binding DB is missing');
  if (request.method === 'GET' && path === 'health') return { ok: true };
  if (request.method === 'GET' && path === 'channels') return { channels: await getChannels(env) };
  if (request.method === 'GET' && path === 'song-requests') return listSongRequests(env, request);
  const requestUpdateMatch = path.match(/^song-requests\/(\d+)$/);
  if (request.method === 'POST' && requestUpdateMatch) return updateSongRequest(env, Number(requestUpdateMatch[1]), await readJson(request));
  const requestDeleteMatch = path.match(/^song-requests\/(\d+)\/delete$/);
  if (request.method === 'POST' && requestDeleteMatch) return deleteSongRequest(env, Number(requestDeleteMatch[1]));
  if (request.method === 'GET' && path === 'songs/search') {
    const url = new URL(request.url);
    return { songs: await searchSongs(env, { q: url.searchParams.get('q') || '' }) };
  }
  if (request.method === 'GET' && path === 'streams') return listStreams(env, request);
  const setlistMatch = path.match(/^streams\/([^/]+)\/(\d+)\/setlist$/);
  if (request.method === 'GET' && setlistMatch) {
    return getStreamSetlist(env, decodeURIComponent(setlistMatch[1]), Number(setlistMatch[2]));
  }
  if (request.method === 'POST' && path === 'timestamps/bulk') return saveTimestamps(env, await readJson(request));
  // 歌枠の編集・削除（:id は数値。上の :channelCode/:index/setlist とは形が違うので衝突しない）
  const streamSongsMatch = path.match(/^streams\/(\d+)\/songs$/);
  if (request.method === 'GET' && streamSongsMatch) return getStreamForEdit(env, Number(streamSongsMatch[1]));
  const streamSetlistMatch = path.match(/^streams\/(\d+)\/setlist$/);
  if (request.method === 'POST' && streamSetlistMatch) return replaceSetlist(env, Number(streamSetlistMatch[1]), await readJson(request));
  const streamDeleteMatch = path.match(/^streams\/(\d+)\/delete$/);
  if (request.method === 'POST' && streamDeleteMatch) return deleteStream(env, Number(streamDeleteMatch[1]));
  const streamUpdateMatch = path.match(/^streams\/(\d+)$/);
  if (request.method === 'POST' && streamUpdateMatch) return updateStreamInfo(env, Number(streamUpdateMatch[1]), await readJson(request));
  if (request.method === 'POST' && path === 'preview-stream') return { songs: await previewStream(env, await readJson(request)) };
  if (request.method === 'POST' && path === 'streams') return addStream(env, await readJson(request));
  if (request.method === 'GET' && path === 'obs-state') return openObsState(env);
  if (request.method === 'POST' && path === 'obs-state') return saveObs(env, '/state', await readJson(request));
  if (request.method === 'POST' && path === 'obs-file') return saveObs(env, '/file', await readJson(request));
  if (request.method === 'POST' && path === 'obs-key') return rotateObsKey(env);
  if (request.method === 'POST' && path === 'live-events') return addLiveEvent(env, await readJson(request));
  if (request.method === 'POST' && path === 'songs/metadata') return saveSongMetadata(env, await readJson(request));
  if (request.method === 'POST' && path === 'key-reference/import-csv') return importKeyReferenceCsv(env, await readJson(request));
  if (request.method === 'POST' && path === 'key-reference/sync-url') return syncKeyReferenceUrl(env, await readJson(request));
  if (request.method === 'POST' && path === 'static-data/generate') return triggerStaticDataWorkflow(env);
  const error = new Error('Not found');
  error.status = 404;
  throw error;
}

/** ログインまわりの指定。scope はどの画面からか（obs / streamer）。本文がない・読めない時は指定なし */
async function options(request) {
  try { return (await readJson(request.clone())) || {}; } catch (_) { return {}; }
}

export async function onRequest({ request, env, params }) {
  try {
    const path = Array.isArray(params.path) ? params.path.join('/') : String(params.path || '');
    // 合言葉が使えるのはここだけ。ログイン用のトークンに交換し、HttpOnly Cookie に入れる
    if (request.method === 'POST' && path === 'session') {
      const { remember, scope } = await options(request);
      const session = await issueSession(request, env, scope);
      return json(session, 200, { 'set-cookie': sessionCookie(session.token, request, remember !== false, session.role) });
    }
    if (request.method === 'POST' && path === 'session/logout') {
      const role = await logout(request, env, (await options(request)).scope);
      return json({ ok: true }, 200, { 'set-cookie': clearSessionCookie(request, role) });
    }
    if (request.method === 'POST' && path === 'session/logout-others') return json(await logoutOthers(request, env, (await options(request)).scope));
    // 配信者トークンは許可されたルートだけ通る（歌枠の編集・削除などは 401）
    await assertAdminAccess(request, env, path);
    return json(await route(request, env, path));
  } catch (error) {
    return json({ error: error.message || String(error) }, error.status || 500);
  }
}
