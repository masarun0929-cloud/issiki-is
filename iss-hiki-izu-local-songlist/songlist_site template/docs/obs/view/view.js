import { cleanState } from '../setlist.js';
import { read, write, listen, keepOffline } from '../link.js';
import { params, viewKey, FALLBACK, JACKETS, ctx } from './view/state.js';
import { draw } from './view/draw.js';
import { fit } from './view/update.js';

addEventListener('resize', () => { clearTimeout(ctx.resizeTimer); ctx.resizeTimer = setTimeout(fit, 150); });

if (params.has('demo')) {
  import('./demo.js').then(m => {
    const base = m.demoState(params.get('demo'));
    if (params.get('demo') !== 'parent') { draw(base); return; }
    // 設定画面の見本。親の画面から届いた設定で出す
    addEventListener('message', e => {
      if (e.origin === location.origin && e.data?.look) draw(cleanState({ ...base, ...e.data.look }));
    });
    parent.postMessage('ready', location.origin);
  });
} else {
  let now = { rev: 0, state: null };   // state が null なら、まだ一度も操作していない
  let streaming = false;
  let start = 0;
  let line = null;
  let trouble = viewKey ? '' : '操作画面に出ているURLを、OBSに貼り直してください';

  /** 準備中の人にだけ見える案内。配信中は出さない */
  const hint = () => {
    const el = document.getElementById('hint');
    const empty = !now.state?.items.length && now.state?.visible !== false;
    el.textContent = trouble || (now.rev && empty ? 'つながりました。ここにセトリが出ます' : '');
    el.hidden = streaming || !el.textContent;
  };
  const apply = next => {
    now = next;
    if (now.state) draw(now.state);
    hint();
  };
  const setStreaming = (on, at) => { streaming = on; if (at) { start = at; write('start', at); line?.send({ start }); } hint(); };
  addEventListener('obsStreamingStarted', () => setStreaming(true, Date.now()));
  addEventListener('obsStreamingStopped', () => setStreaming(false));
  window.obsstudio?.getStatus?.(s => setStreaming(!!s?.streaming));

  // まず控えを出し、つながったら新しい内容に替える
  const kept = await read('kept');
  start = await read('start') || 0;
  apply(kept?.key === viewKey && kept.state ? { rev: kept.rev, state: cleanState(kept.state) } : now);
  if (viewKey) line = listen({
    key: viewKey,
    view: true,
    rev: () => now.rev,
    onOpen: () => { if (start) line.send({ start }); },
    async onData({ rev, state }) {
      trouble = '';
      if (state === undefined) { hint(); return; }
      apply({ rev, state: state && cleanState(state) });
      await write('kept', { key: viewKey, rev, state });
    },
    onError(status) {
      if (status === 401) trouble = '操作画面に出ているURLを、OBSに貼り直してください';
      hint();
    },
  });

  keepOffline([location.href, 'view.css', 'view.js', 'view/state.js', 'view/pack.js', 'view/fill.js', 'view/layout.js', 'view/update.js', 'view/draw.js', '../setlist.js', '../link.js', '../pack.js',
    ...JACKETS.map(n => `art/${n}.webp`), `designs/${FALLBACK}.html`]);
}
