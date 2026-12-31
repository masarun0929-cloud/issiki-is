/**
 * OBS に元から入っている「WebSocketサーバー」に、このパソコンの中だけでつなぎ、
 * セトリのブラウザソースの幅と高さをデザインに合わせる。使わなくても、他の機能は変わらない。
 */
const KEY = 'obs-websocket';
export const saved = () => { try { return JSON.parse(localStorage.getItem(KEY)); } catch (_) { return null; } };
export const save = login => (login ? localStorage.setItem(KEY, JSON.stringify(login)) : localStorage.removeItem(KEY));

/** コピーされた文字がパスワードらしければ返す。URLや曲名などを送ってしまわないため */
export const asPassword = text => (/^[\x21-\x7e]{6,64}$/.test(text.trim()) && !text.includes('://') ? text.trim() : '');

const sha = async text => btoa(String.fromCharCode(...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)))));

/** つないで work を行い、終わったら切る */
function talk({ port, password }, work) {
  return new Promise((ok, ng) => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}`);
    const waiting = new Map();
    let opened = false;
    const end = (done, value) => { clearTimeout(timer); done(value); ws.close(); };
    // 初回は、ブラウザが接続の許可を尋ねることがあるので長めに待つ
    const timer = setTimeout(() => end(ng, new Error('OBSから返事がありません')), 20000);
    const send = (op, d) => ws.send(JSON.stringify({ op, d }));
    const ask = (requestType, requestData = {}) => new Promise((yes, no) => {
      const requestId = String(waiting.size + 1);
      waiting.set(requestId, r => (r.requestStatus.result ? yes(r.responseData || {}) : no(new Error(r.requestStatus.comment || 'OBSが受け付けませんでした'))));
      send(6, { requestType, requestId, requestData });
    });
    ws.onmessage = async e => {
      const { op, d } = JSON.parse(e.data);
      if (op === 0) {
        opened = true;
        const a = d.authentication;
        send(1, { rpcVersion: 1, eventSubscriptions: 0, ...(a && { authentication: await sha(await sha(password + a.salt) + a.challenge) }) });
      } else if (op === 2) work(ask).then(v => end(ok, v), err => end(ng, err));
      else if (op === 7) waiting.get(d.requestId)?.(d);
    };
    ws.onclose = e => end(ng, new Error(e.code === 4009 ? 'パスワードが違うようです。OBSでもう一度コピーしてください' : opened ? 'OBSとの接続が切れました'
      : 'OBSにつながりません。OBSが開いていて、手順1が済んでいるか確かめてください'));
  });
}

/** このサイトのセトリを出しているソースを探して、大きさを合わせる。見つけた数を返す */
export function fitSource(login, viewUrl, { width, height }) {
  const mine = new URL(viewUrl);
  const isMine = url => {
    try {
      const u = new URL(url);
      // design を付けて別のデザインに固定したソースには触らない
      return u.origin === mine.origin && u.pathname === mine.pathname && u.searchParams.get('key') === mine.searchParams.get('key') && !u.searchParams.has('design');
    } catch (_) { return false; }
  };
  return talk(login, async ask => {
    const { inputs } = await ask('GetInputList', { inputKind: 'browser_source' });
    let found = 0;
    for (const { inputName } of inputs) {
      const { inputSettings: now } = await ask('GetInputSettings', { inputName });
      if (!isMine(now.url)) continue;
      found++;
      if (now.width !== width || now.height !== height) await ask('SetInputSettings', { inputName, inputSettings: { width, height }, overlay: true });
    }
    return found;
  });
}
