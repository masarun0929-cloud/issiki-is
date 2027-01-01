import { DurableObject } from 'cloudflare:workers';
import { Room } from './room.js';

const SILENT_MS = 150e3;   // 画面は60秒ごとに合図を送る。これだけ途切れたら、つながっていないとみなす

export class ObsRoom extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    // 合図には眠ったまま返事をする（待っている間は動作時間に数えられない）
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
    this.room = new Room({
      storage: ctx.storage,
      views: () => ctx.getWebSockets('view').filter((ws) => {
        const last = ctx.getWebSocketAutoResponseTimestamp(ws)?.getTime() ?? ws.deserializeAttachment()?.at ?? 0;
        return ws.readyState === WebSocket.OPEN && Date.now() - last < SILENT_MS;
      }).length,
      send(text) {
        for (const ws of ctx.getWebSockets()) try { ws.send(text); } catch (_) { /* 切れた相手は、つなぎ直した時に受け取る */ }
      },
      kick() {
        for (const ws of ctx.getWebSockets()) try { ws.close(4001, 'url changed'); } catch (_) { /* もう閉じている */ }
      },
    });
  }

  async fetch(request) {
    const url = new URL(request.url);
    if (url.pathname !== '/live') return this.room.handle(request);
    const view = url.searchParams.has('view');
    const [client, server] = Object.values(new WebSocketPair());
    this.ctx.acceptWebSocket(server, [view ? 'view' : 'control']);
    server.serializeAttachment({ at: Date.now() });
    server.send(await this.room.hello(url.searchParams.get('rev')));
    if (view) await this.room.tell();
    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(ws, text) {
    if (typeof text !== 'string' || text.length > 100 || !this.ctx.getTags(ws).includes('view')) return;
    try { await this.room.start(Number(JSON.parse(text).start)); } catch (_) { /* 読めないものは捨てる */ }
  }

  async webSocketClose(ws) {
    try { ws.close(); } catch (_) { /* もう閉じている */ }
    if (this.ctx.getTags(ws).includes('view')) await this.room.tell();
  }
}

/** 直接は開けない。サイト（Pages）からだけ使う */
export default { fetch: () => new Response('not found', { status: 404 }) };
