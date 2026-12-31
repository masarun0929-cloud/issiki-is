/**
 * OBS用セトリの置き場所。1サイトに1つだけ動く（Durable Object の中身。index.js が包む）。
 *
 * セトリはここが正。操作で書き換わった時に、つながっている画面へその場で知らせる。
 * 誰も操作しない間は何も動かず、OBSはつながったまま待つだけになる。
 */
const NAME = /^[a-z0-9-]{1,60}$/;
const PARTS = 20;
const PART_MAX = 600000;   // 1つの値は2MBまで。日本語は1文字で3バイトになる
const STATE_MAX = 500000;

export class Room {
  /** storage は get / put / delete / list。send(文字列) は全員に送り、views() はOBSの表示の数を返す */
  constructor({ storage, send, views }) {
    Object.assign(this, { storage, send, views });
  }

  /** rev は作った時刻から始める。作り直しても、前より小さい番号に戻らない */
  async read() {
    const now = await this.storage.get('state');
    return { rev: now?.rev ?? 1, state: now?.state ?? null, started: (await this.storage.get('started')) || 0, views: this.views() };
  }

  /** つないだ画面へ最初に送る内容。もう持っているセトリは省く */
  async hello(rev) {
    const { state, ...rest } = await this.read();
    return JSON.stringify(String(rest.rev) === String(rev) ? rest : { ...rest, state });
  }

  /** base が今の番号と同じ時だけ書く。違えば今の内容を返し、操作画面に重ね直してもらう */
  async save({ base, state }) {
    if (!state || !Array.isArray(state.items) || JSON.stringify(state).length > STATE_MAX) return null;
    const now = await this.read();
    if (Number(base) !== now.rev) return { conflict: true, ...now };
    const rev = Math.max(now.rev + 1, Date.now());
    await this.storage.put('state', { rev, state });
    this.send(JSON.stringify({ rev, state, started: now.started, views: now.views }));
    return { rev };
  }

  /** 配信を始めた時刻。曲ごとの経過時間に使う */
  async start(ms) {
    const now = Date.now();
    if (!(ms > now - 86400e3 && ms <= now + 60e3) || ms <= ((await this.storage.get('started')) || 0)) return;
    await this.storage.put('started', Math.floor(ms));
    await this.tell();
  }

  /** つながっているOBSの数などが変わったことを知らせる */
  async tell() {
    const { state, ...rest } = await this.read();
    this.send(JSON.stringify(rest));
  }

  /** 画像と取り込んだデザイン。大きいので、分けて送ってもらう */
  async saveFile({ name, part, body, remove }) {
    if (!NAME.test(name || '')) return null;
    if (remove) {
      await this.storage.delete(Array.from({ length: PARTS }, (_, i) => fileKey(name, i)));
      return { ok: true };
    }
    if (!Number.isInteger(part) || part < 0 || part >= PARTS || typeof body !== 'string' || !body || body.length > PART_MAX) return null;
    await this.storage.put(fileKey(name, part), body);
    return { ok: true };
  }

  async readFile(name) {
    if (!NAME.test(name || '')) return '';
    return [...(await this.storage.list({ prefix: `file/${name}/` })).values()].join('');
  }

  async handle(request) {
    const url = new URL(request.url);
    const json = (body, status = 200) => Response.json(body, { status });
    if (request.method === 'GET') {
      if (url.pathname === '/state') return json(await this.read());
      if (url.pathname === '/file') return new Response(await this.readFile(url.searchParams.get('name')));
    }
    if (request.method === 'POST') {
      const save = { '/state': 'save', '/file': 'saveFile' }[url.pathname];
      if (save) {
        const result = await this[save](await request.json());
        return json(result || { error: '保存できない内容です' }, result ? 200 : 400);
      }
    }
    return json({ error: 'not found' }, 404);
  }
}

const fileKey = (name, part) => `file/${name}/${String(part).padStart(2, '0')}`;
