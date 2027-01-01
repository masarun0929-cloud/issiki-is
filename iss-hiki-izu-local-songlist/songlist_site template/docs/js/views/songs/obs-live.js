/**
 * セトリ制作の「今日のセトリ」と、OBSに出ているセトリを同じものにする。
 *
 * 正はサーバー上のセトリ（/obs/ の操作画面と共通）。ここで曲を足す・消す・並べ替えると、
 * その差分だけを操作として送る。スマホなど別の画面での変更は、こちらの一覧にも入る。
 * 合言葉を覚えたブラウザでだけ読み込まれる。
 */
import * as S from '../../../obs/setlist.js';
import { connect } from '../../../obs/remote.js';

const byId = (id) => document.getElementById(id);

/**
 * planner = { items(), replace(items), findSong(title, artist), isDragging(), showCurrent() }
 *   replace は一覧を入れ替えて保存し、曲の行だけを描き直す（入力中の検索欄は消さない）
 */
export async function startObsLive(token, planner, connectFn = connect) {
  let site = null;
  let view = S.emptyState();
  let mirrored = [];      // 最後にそろえた時の id の並び。ここからの差を操作として送る
  let trouble = '';
  let retry = 0;
  const undo = S.createUndo(() => paint());
  let shown;              // 最後に見える所まで送った「いまの曲」
  let holdUntil = 0;      // 「次の曲へ」の二度押し防止

  /** 届いたセトリに、一覧を合わせる */
  function mirror() {
    clearTimeout(retry);
    if (planner.isDragging()) { retry = setTimeout(mirror, 300); return; }
    const local = new Map(planner.items().map((it) => [it.obsId, it]));
    const saved = !site?.store.busy;
    const items = view.items.map((it) => {
      const mine = local.get(it.id) || fromObs(it);
      return saved && !mine.obsSent ? { ...mine, obsSent: true } : mine;
    });
    mirrored = view.items.map((it) => it.id);
    planner.replace(items);
    paint();
  }

  function fromObs(it) {
    const song = planner.findSong(it.title, it.artist);
    return song
      ? { ...song, obsId: it.id }
      : { key: `custom:${it.id}`, custom: true, title: it.title, artist: it.artist, displayKey: '', genre: '新規', moodTags: [], seasonTags: [], daysSinceLast: null, obsId: it.id };
  }

  /** 一覧をいじった後に呼ぶ。前にそろえた時との差を送る */
  function push() {
    const items = planner.items();
    for (const it of items) it.obsId ||= crypto.randomUUID();
    const added = items.filter((it) => !mirrored.includes(it.obsId)).map((it) => ({
      id: it.obsId, title: it.title, artist: it.artist || '', count: Number.isFinite(it.count) ? it.count : planner.findSong(it.title, it.artist)?.count ?? null, at: null,
    }));
    const list = S.diffOps(mirrored, items.map((it) => it.obsId), added, Date.now());
    undo.keep(view, mirrored.filter((id) => !items.some((it) => it.obsId === id)));
    if (list.length) site.store.update((s) => list.reduce((x, op) => op(x), s));
  }

  function paint() {
    const bar = byId('obs-bar');
    if (!bar) return;
    const cur = view.items[S.currentIndex(view)];
    const up = S.upcoming(view);
    if (!bar.querySelector('#obs-next')) {
      bar.innerHTML = `
        <div class="obs-main">
          <div class="obs-now"><small>いま</small><b id="obs-now"></b></div>
          <button class="obs-next" id="obs-next" type="button"><b></b><small></small></button>
          <button class="btn ghost" id="obs-back" type="button" aria-label="前の曲に戻る">←<span> 戻る</span></button>
        </div>
        <button class="btn ghost" id="obs-visible" type="button"></button>
        <a class="btn ghost" href="obs/" target="_blank" rel="noopener" title="デザインとOBSの設定（別のタブで開く）">デザイン・設定</a>
        <button class="btn ghost obs-undo" id="obs-undo" type="button" hidden></button>
        <p class="obs-note" id="obs-note" role="status"></p>`;
      byId('obs-next').onclick = () => {
        if (Date.now() < holdUntil) return;
        holdUntil = Date.now() + 700;
        site.store.update(S.ops.next(view, Date.now()));
      };
      byId('obs-back').onclick = () => site.store.update(S.ops.back(view));
      byId('obs-undo').onclick = () => { const op = undo.take(); if (op) site.store.update(op); };
      byId('obs-visible').onclick = () => site.store.update(S.ops.set({ visible: !view.visible }));
    }
    byId('obs-now').textContent = cur ? cur.title : '—';
    byId('obs-now').title = cur ? cur.title : '';
    const [label, next] = byId('obs-next').children;
    label.textContent = up ? (S.isStarted(view) ? '次の曲へ' : '1曲目を始める') : cur ? '最後の曲を終える' : '次の曲がありません';
    next.textContent = up ? up.title : '';
    byId('obs-next').disabled = !up && !cur;
    byId('obs-back').disabled = !S.isStarted(view);
    byId('obs-undo').hidden = !undo.name;
    byId('obs-undo').textContent = `消した${undo.name}を元に戻す`;
    byId('obs-visible').textContent = view.visible ? 'OBSに表示中' : 'OBSでは非表示';
    byId('obs-visible').setAttribute('aria-pressed', String(view.visible));
    byId('obs-visible').classList.toggle('is-off', !view.visible);
    const note = byId('obs-note');
    note.textContent = trouble || (site && !site.info.seen ? 'OBSではまだ開かれていません。「デザイン・設定」のURLをOBSに貼ってください' : 'OBSと同期中');
    note.classList.toggle('is-on', !!site && !!site.info.seen && !trouble);
    note.classList.toggle('is-warn', !!trouble);
    document.querySelectorAll('#setlist-planner .setlist-item[data-obs]').forEach((row) => {
      const it = view.items.find((x) => x.id === row.dataset.obs);
      row.classList.toggle('is-obs-now', !!it && it.id === view.cur);
      const done = !!it && it.at != null && it.id !== view.cur;
      row.classList.toggle('is-obs-done', done);
      row.querySelector('.setlist-soon').hidden = !it || !S.canBeNext(view, it.id);
      if (it?.id === view.cur) row.querySelector('.setlist-no').textContent = '♪';
      else if (done) row.querySelector('.setlist-no').textContent = '✓';
      else row.querySelector('.setlist-no').textContent = Number(row.dataset.index) + 1;
    });
    if (shown !== view.cur) { shown = view.cur; planner.showCurrent(); }
  }

  site = await connectFn({
    token,
    onChange(s) { view = s; if (site) mirror(); },
    onInfo(info) { trouble = info.trouble; if (site) paint(); },
  });
  // つなぐ前からあった曲：まだ送っていないものは足し、送り済みなのに無いものは他の画面で消されたもの
  view = site.store.view();
  mirrored = view.items.map((it) => it.id);
  const waiting = planner.items().filter((it) => !it.obsSent);
  if (waiting.length) {
    planner.replace([...planner.items().filter((it) => mirrored.includes(it.obsId)), ...waiting.filter((it) => !mirrored.includes(it.obsId))]);
    // 並びの違いは送らない。足すだけ
    const keep = mirrored;
    mirrored = keep.filter((id) => planner.items().some((it) => it.obsId === id));
    push();
    view = site.store.view();
  }
  mirror();
  return { push, paint, soon: (id) => site.store.update(S.ops.soon(id)) };
}
