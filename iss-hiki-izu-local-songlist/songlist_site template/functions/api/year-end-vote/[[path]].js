/** 年末企画「ベストソング投票」API の入口。実処理は _lib/year-end-vote/ 配下にある。 */
import { json } from '../_lib/year-end-vote/common.js';
import { submitBallot, myBallot, status } from '../_lib/year-end-vote/votes.js';
import { saveSettings, liveResults, progress, results, ballotCards } from '../_lib/year-end-vote/results.js';

export async function onRequest(context) {
  const { request, env, params } = context;
  if (!env.DB) return json({ error: 'D1 binding DB is missing' }, 500);

  const path = Array.isArray(params.path) ? params.path.join('/') : (params.path || '');
  try {
    if (request.method === 'POST' && !path) return json(await submitBallot(env, request));
    if (request.method === 'POST' && path === 'settings') return json(await saveSettings(env, request));
    if (request.method === 'GET' && path === 'mine') return json(await myBallot(env, request));
    if (request.method === 'GET' && path === 'status') return json(await status(env));
    if (request.method === 'GET' && path === 'live-results') return json(await liveResults(env));
    if (request.method === 'GET' && path === 'progress') return json(await progress(env, request));
    if (request.method === 'GET' && path === 'results') return json(await results(env, request));
    if (request.method === 'GET' && path === 'cards') return json(await ballotCards(env, request));
    return json({ error: 'Not found' }, 404);
  } catch (error) {
    return json({ error: error.message || 'Request failed' }, error.status || 500);
  }
}
