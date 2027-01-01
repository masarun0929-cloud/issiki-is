import { viewKey, room } from './_lib/obs-state.js';
import { safeEqual } from './_lib/auth.js';

const reply = (body, status = 200, type = 'application/json') => new Response(body, {
  status, headers: { 'content-type': `${type}; charset=utf-8`, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' },
});

/** OBSの表示と操作画面が、セトリを受け取る。WebSocket でつなぐと、変わった時だけ知らせが届く */
export async function onRequestGet({ request, env }) {
  const q = new URL(request.url).searchParams;
  try {
    const key = await viewKey(env);
    if (!key || !safeEqual(q.get('key') || '', key)) return reply('{"error":"URLが古くなっています"}', 401);
    if (request.headers.get('upgrade') === 'websocket') {
      const pass = new URLSearchParams({ rev: q.get('rev') || '', ...(q.has('view') && { view: 1 }) });
      return await room(env, `/live?${pass}`, { headers: request.headers });
    }
    if (q.has('file')) {
      const body = await (await room(env, `/file?${new URLSearchParams({ name: q.get('file') })}`)).text();
      return reply(body, body ? 200 : 404, 'text/plain');
    }
    return reply(await (await room(env, '/state')).text());
  } catch (error) {
    return reply(JSON.stringify({ error: error.message }), 500);
  }
}
