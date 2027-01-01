import * as S from './setlist.js';
import { createFavorites } from './control/favorites.js';
import { connect, login, LOGIN_KEY } from './remote.js';
import { fold, sizeOf, makeItem as buildItem, searchHits, isInSetlist } from './control/model.js';
import { initFiles } from './control/files.js';
import { initObsFit } from './control/obs-fit.js';
import { initTools } from './control/tools.js';

const $ = id => document.getElementById(id);
let state = S.emptyState();
let site = null;     // サイトとの接続。つながるまで操作は出さない
let songs = [];      // { title, artist, count, find }
const options = [...document.querySelectorAll('[data-opt]')];
$('colors').append(...S.COLORS.map(([c, name]) => {
  const b = button('', name, () => set({ color: c }), 'color');
  b.style.background = c;
  b.dataset.color = c;
  return b;
}));
let designs = [];    // list.json のデザインと、取り込んだデザイン
let dragging = false; // 曲をドラッグしている間は、一覧を描き直さない
let holdUntil = 0;   // 「次の曲へ」の二度押し防止
const undo = S.createUndo(() => render());
let seenCur = null;  // 最後に一覧の中へ送った曲

let sayTimer = 0;
function say(text) {
  $('message').textContent = $('settings-message').textContent = text;
  clearTimeout(sayTimer);
  sayTimer = setTimeout(() => { $('message').textContent = ''; $('settings-message').textContent = ''; }, 4000);
}

/** 押した操作はすぐ画面に出て、裏でサイトへ送られる */
const update = op => site.store.update(op);
const set = patch => update(S.ops.set(patch));
const removeSongs = ids => { undo.keep(state, ids); say(''); update(S.ops.remove(ids)); };

const makeItem = song => buildItem(song, songs);

function button(text, label, onClick, className = 'tool') {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = className;
  b.textContent = text;
  if (label) b.setAttribute('aria-label', label);
  b.onclick = onClick;
  return b;
}

function withSmall(node, text) {
  if (text) node.append(Object.assign(document.createElement('small'), { textContent: text }));
  return node;
}

function render() {
  const cur = state.items[S.currentIndex(state)];
  const up = S.upcoming(state);
  const left = state.items.slice(S.currentIndex(state) + 1).filter(it => it.at == null).length;
  $('now-info').textContent = [cur ? `いま ${S.started(state).length}曲目` : '', state.items.length ? `残り ${left}曲` : ''].filter(Boolean).join('・');
  $('now-title').textContent = cur ? cur.title : '曲は表示していません';
  $('now-artist').textContent = cur?.artist || '';
  const [label, name] = $('next').children;
  label.textContent = up ? (S.isStarted(state) ? '次の曲へ' : '1曲目を始める') : cur ? '最後の曲を終える' : '次の曲がありません';
  name.textContent = up ? up.title : '';
  $('next').disabled = !up && !cur;
  $('back').disabled = !state.items.some(it => it.at != null);
  $('undo').hidden = !undo.name;
  $('undo').textContent = `消した${undo.name}を元に戻す`;
  $('visible').textContent = state.visible ? 'OBSに表示中' : 'OBSでは非表示';
  $('visible').classList.toggle('is-off', !state.visible);
  $('visible').setAttribute('aria-pressed', String(state.visible));
  renderDesign();
  $('image-clear').hidden = !state.imageId;
  $('alpha').value = state.alpha ?? 90;
  $('alpha-out').textContent = state.alpha == null ? 'おすすめ' : `${state.alpha}%`;
  $('look-reset').hidden = !state.color && state.alpha == null;
  $('colors').querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.color === state.color)));
  $('format').querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.format === state.format)));
  $('template-box').hidden = state.format !== 'free';
  if (document.activeElement !== $('template')) $('template').value = state.template;
  options.forEach(o => { o.checked = state[o.dataset.opt]; });

  if (!dragging) renderList();
}

function emptyRow() {
  const empty = Object.assign(document.createElement('li'), { className: 'empty' });
  empty.append('曲を探して追加してください。');
  empty.append(button('まとめて追加・共有URLから読み込み', '', () => openSettings('songs'), 'empty-action'));
  return empty;
}

function renderList() {
  const top = $('list').scrollTop;
  const at = S.currentIndex(state);
  $('list').replaceChildren(...(state.items.length ? state.items.map((it, i) => {
    const li = document.createElement('li');
    li.className = it.id === state.cur ? 'is-now' : it.at != null ? 'is-done' : i < at ? 'is-skip' : '';
    li.dataset.id = it.id;
    const grip = button('⠿', `${it.title}の順番。ドラッグか上下キーで変える`, null, 'tool grip');
    grip.onpointerdown = e => dragSong(e, li);
    grip.onkeydown = e => {
      const by = { ArrowUp: -1, ArrowDown: 1 }[e.key];
      if (!by) return;
      e.preventDefault();
      update(S.ops.order(S.move(state, it.id, by).items.map(x => x.id)));
      $('list').querySelector(`[data-id="${CSS.escape(it.id)}"] .grip`)?.focus();
    };
    const pick = button('', '', () => { const now = Date.now(); update(s => S.jump(s, it.id, now)); say(`「${it.title}」にしました。間違えた時は「戻る」で戻れます`); }, 'pick');
    pick.title = '押すと、この曲をいま歌う曲にします';
    const mark = document.createElement('span');
    mark.className = 'no';
    mark.textContent = it.id === state.cur ? '♪' : it.at != null ? '✓' : i + 1;
    const song = document.createElement('span');
    song.className = 'song';
    song.textContent = it.title;
    pick.append(mark, withSmall(song, it.artist));
    li.append(grip, pick);
    if (S.canBeNext(state, it.id)) li.append(button('次に歌う', `${it.title}を次に歌う`, () => { update(S.ops.soon(it.id)); say(`「${it.title}」を次に歌う曲にしました`); }, 'soon'));
    li.append(button('×', `${it.title}を削除`, () => removeSongs([it.id])));
    return li;
  }) : [emptyRow()]));
  $('list').scrollTop = top;
  if (state.cur !== seenCur) showCurrent();
}

/** 曲が替わった時だけ、いまの曲が見える所まで一覧を送る */
function showCurrent() {
  const list = $('list');
  if (!list.clientHeight) return;      // まだ画面に出ていない
  seenCur = state.cur;
  const li = list.querySelector('.is-now');
  if (li) list.scrollTop = li.offsetTop - (list.clientHeight - li.offsetHeight) / 3;
}

/** つかんだ行は動かさず、隣の行を入れ替えていく（動かすとポインターが外れるため） */
function dragSong(e, li) {
  if (e.button) return;
  e.preventDefault();
  const grip = e.currentTarget;
  grip.setPointerCapture(e.pointerId);
  dragging = true;
  li.classList.add('is-drag');
  const middle = el => { const r = el.getBoundingClientRect(); return r.top + r.height / 2; };
  grip.onpointermove = ev => {
    const box = $('list').getBoundingClientRect();
    if (ev.clientY < box.top + 30) $('list').scrollTop -= 12;
    else if (ev.clientY > Math.min(box.bottom, innerHeight) - 30) $('list').scrollTop += 12;
    while (li.previousElementSibling && ev.clientY < middle(li.previousElementSibling)) li.after(li.previousElementSibling);
    while (li.nextElementSibling && ev.clientY > middle(li.nextElementSibling)) li.before(li.nextElementSibling);
  };
  const end = drop => {
    if (!dragging) return;
    dragging = false;
    const to = S.place(state, li.dataset.id, li.nextElementSibling?.dataset.id ?? null);
    renderList();
    if (drop && to.items.some((it, i) => it !== state.items[i])) update(S.ops.order(to.items.map(it => it.id)));
  };
  grip.onpointerup = () => end(true);
  grip.onpointercancel = grip.onlostpointercapture = () => end(false);
}

function search() {
  const raw = $('search').value.trim();
  const hits = searchHits(songs, raw);
  const pick = song => () => {
    update(S.ops.add([makeItem(song)], Date.now()));
    $('search').value = '';
    search();
    $('search').focus();
    say(S.isStarted(state) ? `「${song.title}」を次に歌う曲へ入れました` : `「${song.title}」を追加しました`);
  };
  const row = s => {
    const b = button(s.title, '', pick(s), '');
    if (isInSetlist(state, s)) b.append(Object.assign(document.createElement('i'), { textContent: '✓ セトリにあります' }));
    return withSmall(b, `${s.artist || 'アーティスト未登録'}・${s.count}回`);
  };
  $('results').replaceChildren(
    ...hits.map(row),
    ...(raw ? [button(`「${raw}」をそのまま追加`, '', pick(S.parseImport(raw)[0] || { title: raw, artist: '' }), '')] : []),
  );
}

$('search').oninput = search;
// Enter で一番上、↑↓で選んだ曲を足す。Esc で閉じる。変換中のキーでは何もしない
$('search').onkeydown = e => {
  if (e.isComposing) return;
  const list = [...$('results').children];
  const now = list.findIndex(b => b.classList.contains('is-pick'));
  if (e.key === 'Enter') (list[now] || list[0])?.click();
  else if (e.key === 'Escape') { $('search').value = ''; search(); }
  else if (list.length && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
    e.preventDefault();
    const to = now < 0 ? (e.key === 'ArrowDown' ? 0 : list.length - 1) : (now + (e.key === 'ArrowDown' ? 1 : -1) + list.length) % list.length;
    list.forEach((b, i) => b.classList.toggle('is-pick', i === to));
  }
};
// 外を押したら候補を閉じる。打った文字は残し、欄に戻ればまた出す
document.addEventListener('pointerdown', e => { if (!e.target.closest('.add')) $('results').replaceChildren(); });
$('search').onfocus = () => { if (!$('results').firstChild) search(); };
$('next').onclick = () => {
  if (Date.now() < holdUntil) return;
  holdUntil = Date.now() + 700;
  update(S.ops.next(state, Date.now()));
};
$('back').onclick = () => update(S.ops.back(state));
$('undo').onclick = () => { const op = undo.take(); if (op) { update(op); say('元に戻しました'); } };
$('visible').onclick = () => set({ visible: !state.visible });
// 色と濃さは、選び直すたびにそのデザインのおすすめへ戻す
const fileOf = id => id.replace(':', '-');
const useDesign = design => set({ design, color: '', alpha: null });
$('look-reset').onclick = () => set({ color: '', alpha: null });

function renderDesign() {
  const now = designs.find(d => d.id === state.design);
  if (now) $('setup-size').textContent = sizeOf(now);
  $('pins').querySelector('[data-group]')?.setAttribute('aria-pressed', String($('pins').querySelector('[data-group]').dataset.group === kind));
  document.querySelectorAll('#designs .design, #pins [data-id]').forEach(b => {
    b.classList.toggle('in-use', b.dataset.id === state.design);
    b.setAttribute('aria-pressed', String(b.dataset.id === picked));
  });
  const d = designs.find(x => x.id === picked);
  if (!d) return;
  $('pick-name').textContent = d.name;
  $('pick-size').textContent = sizeOf(d);
  $('use').hidden = tab !== 'design';
  $('use').disabled = d.id === state.design;
  $('use').textContent = d.id === state.design ? '使用中' : 'このデザインにする';
  $('pick-remove').hidden = !d.id.startsWith('my:');
  sendPreview();
}

/* ---- 設定 ----
 * 色や表示は、変えるとすぐ配信にも出る。デザインだけは、見本で確かめてから「このデザインにする」で替える */
const ALL = 'すべて';
const FAV = '★ お気に入り';
const favorites = createFavorites();
/** 一番上にいつも出しておくもの。design は押すと見本に出し、group は押すとその分類を開く */
const PINS = [{ group: '月と星の枠', thumb: 'night-arch' }, { design: 'night-bookmark' }, { design: 'night-garland' }, { design: 'constellation' }, { design: 'station' }];
const shapeOf = d => (d.width / d.height > 1.6 ? '横長' : d.width / d.height < .95 ? '縦長' : '四角');
let tab = 'design';
let picked = '';
let kind = ALL;
let shape = ALL;
let base = [];
let shownPacks = null;

function chips(node, names, now, choose) {
  node.replaceChildren(...names.map(name => {
    const b = button(name, '', () => { choose(name); renderDesigns(); $('designs').scrollTop = 0; [...node.children].find(x => x.textContent === name)?.focus(); }, '');
    b.setAttribute('aria-pressed', String(name === now));
    return b;
  }));
}

function renderStars() {
  $('designs').querySelectorAll('.star').forEach(b => {
    const on = favorites.has(b.dataset.star);
    b.textContent = on ? '★' : '☆';
    b.setAttribute('aria-pressed', String(on));
    b.setAttribute('aria-label', `${designs.find(d => d.id === b.dataset.star)?.name}をお気に入りにする`);
  });
}
function toggleFavorite(d) {
  try {
    say(favorites.toggle(d.id) ? `「${d.name}」をお気に入りに入れました` : `「${d.name}」をお気に入りから外しました`);
  } catch (_) { say('お気に入りを保存できませんでした。ブラウザの設定で保存が止められているかもしれません'); }
  showFavorites();
}
/** お気に入りを見ている時は並べ直し、ほかの時は☆だけ変える */
function showFavorites() {
  const top = $('designs').scrollTop;
  if (kind !== FAV) { renderStars(); return; }
  renderDesigns();
  $('designs').scrollTop = top;
}
addEventListener('storage', e => { if (e.key === favorites.key) showFavorites(); });   // 別のタブで変えた時

function renderPins() {
  $('pins').replaceChildren(...PINS.flatMap(pin => {
    const d = base.find(x => x.id === pin.design);
    if (pin.design ? !d : !base.some(x => x.group === pin.group)) return [];   // なくなったデザインは出さない
    const b = button('', '', () => {
      if (d) { preview(d.id); $('designs').querySelector(`[data-id="${d.id}"]`)?.scrollIntoView({ block: 'center' }); return; }
      kind = pin.group;
      shape = ALL;
      renderDesigns();
      $('designs').scrollTop = 0;
    }, 'pin');
    if (d) { b.dataset.id = d.id; b.ondblclick = () => $('use').click(); } else b.dataset.group = pin.group;
    const text = document.createElement('span');
    text.append(d?.name || pin.group);
    if (!d) text.append(Object.assign(document.createElement('small'), { textContent: `${base.filter(x => x.group === pin.group).length}種` }));
    b.append(Object.assign(new Image(), { src: `view/thumbs/${d?.id || pin.thumb}.webp`, alt: '' }), text);
    return [b];
  }));
}

function renderDesigns() {
  shownPacks = JSON.stringify(state.packs);
  designs = [...state.packs.map(p => ({ ...p, group: '取り込んだもの' })), ...base];
  const kinds = [ALL, FAV, ...new Set(designs.map(d => d.group))];
  if (!kinds.includes(kind)) kind = ALL;
  if (!$('pins').childElementCount) renderPins();
  chips($('kinds'), kinds, kind, v => { kind = v; });
  chips($('shapes'), [ALL, '縦長', '四角', '横長'], shape, v => { shape = v; });
  const list = designs.filter(d => (kind === ALL || (kind === FAV ? favorites.has(d.id) : d.group === kind)) && (shape === ALL || shapeOf(d) === shape));
  $('designs').replaceChildren(...(list.length ? list.map(d => {
    const b = button('', '', () => preview(d.id), 'design');
    b.dataset.id = d.id;
    const pic = Object.assign(document.createElement('span'), { className: 'pic' });
    if (!d.id.startsWith('my:')) pic.append(Object.assign(new Image(), { src: `view/thumbs/${d.id}.webp`, alt: '', loading: 'lazy', onerror() { this.remove(); } }));
    b.append(pic, d.name);
    b.ondblclick = () => $('use').click();
    const star = button('', '', () => toggleFavorite(d), 'star');
    star.dataset.star = d.id;
    const cell = Object.assign(document.createElement('div'), { className: `cell${shapeOf(d) === '横長' ? ' is-wide' : ''}` });
    cell.append(b, star);
    return cell;
  }) : [Object.assign(document.createElement('p'), { textContent: kind === FAV && !designs.some(d => favorites.has(d.id)) ? 'まだお気に入りがありません。デザインの右上の☆を押すと、ここに並びます' : '当てはまるデザインがありません' })]));
  renderStars();
  renderDesign();
}

/** 見本は、本物の表示に見本の曲を入れたもの。今の設定をそのまま渡す */
let frame = null;
function openPreview() {
  const url = new URL(site.viewUrl);
  url.search = new URLSearchParams({ key: url.searchParams.get('key') || '', demo: 'parent' });
  frame = Object.assign(document.createElement('iframe'), { src: url.href, title: '見本', tabIndex: -1 });
  $('stage').replaceChildren(frame);
}
function sendPreview(change) {
  const { items, cur, visible, design, ...look } = state;
  const other = picked !== design && { color: '', alpha: null };   // 替えた時と同じく、色と濃さはおすすめにする
  frame?.contentWindow?.postMessage({ look: { ...look, ...other, ...change, design: picked } }, location.origin);
}
addEventListener('message', e => { if (e.source === frame?.contentWindow && e.data === 'ready') sendPreview(); });

function preview(id) {
  if (!designs.some(x => x.id === id)) return;
  picked = id;
  renderDesign();
  fitStage();
}
function fitStage() {
  const d = designs.find(x => x.id === picked);
  if (!d?.width || !frame) return;
  const k = Math.min(1, ($('stage').clientWidth - 16) / d.width, ($('stage').clientHeight - 16) / d.height);
  frame.style.cssText = `width:${Math.floor(d.width * k)}px;height:${Math.floor(d.height * k)}px`;
}
new ResizeObserver(fitStage).observe($('stage'));   // 見本の枠は、画面の幅やボタンの有無で変わる

const tabs = [...$('tabs').children];
function openTab(name) {
  tab = name;
  tabs.forEach(b => { const on = b.dataset.tab === name; b.setAttribute('aria-selected', String(on)); b.tabIndex = on ? 0 : -1; });
  document.querySelectorAll('[data-page]').forEach(p => { p.hidden = p.dataset.page !== name; });
  $('settings').classList.toggle('is-picking', name === 'design');
  say('');
  preview(state.design);
  if (name === 'design') $('designs').querySelector('.in-use')?.scrollIntoView({ block: 'center' });
}
tabs.forEach((b, i) => {
  b.onclick = () => openTab(b.dataset.tab);
  b.onkeydown = e => {
    const by = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
    if (!by) return;
    const next = tabs[(i + by + tabs.length) % tabs.length];
    openTab(next.dataset.tab);
    next.focus();
  };
});
function openSettings(name) {
  $('settings').showModal();
  openPreview();
  openTab(name);
}
$('open-settings').onclick = () => openSettings(tab);
$('settings-close').onclick = () => $('settings').close();
$('settings').onclose = () => { frame = null; $('stage').replaceChildren(); };   // 閉じている間は、見本を動かさない
$('use').onclick = () => {
  const d = designs.find(x => x.id === picked);
  if (!d || d.id === state.design) return;
  useDesign(d.id);
  if (obsFit.saved()) obsFit.fitObs(d, `「${d.name}」にしました。`);
  else say(`「${d.name}」にしました。OBSの大きさも ${sizeOf(d)} にしてください`);
};
/* ---- OBSの大きさを合わせる ---- */
const obsFit = initObsFit({ $, getState: () => state, getDesigns: () => designs, getSite: () => site, say, sizeOf });

$('pick-remove').onclick = async () => {
  const id = picked;
  await set({ packs: state.packs.filter(p => p.id !== id), ...(state.design === id && { design: 'widget', color: '', alpha: null }) });
  site.removeFile(fileOf(id));
  preview(state.design);
};

initFiles({ $, getState: () => state, getSite: () => site, set, say, preview, fileOf });

$('alpha').oninput = e => { $('alpha-out').textContent = `${e.target.value}%`; sendPreview({ alpha: Number(e.target.value) }); };   // 動かしている間は見本だけに出す
$('alpha').onchange = e => set({ alpha: Number(e.target.value) });
$('format').onclick = e => { const b = e.target.closest('button'); if (b) set({ format: b.dataset.format }); };
$('template').onchange = e => set({ template: e.target.value.trim() || S.emptyState().template });
options.forEach(o => { o.onchange = () => set({ [o.dataset.opt]: o.checked }); });
initTools({ $, getState: () => state, getSite: () => site, update, say, makeItem });

// キーボード操作（入力中と設定を開いている時は効かせない）
const isTyping = (el) => /^(INPUT|TEXTAREA|SELECT)$/.test(el?.tagName || '') || el?.isContentEditable;
document.addEventListener('keydown', e => {
  if ($('settings').open || !$('login').hidden || e.metaKey || e.ctrlKey || e.altKey) return;
  if (e.key === '/' && !isTyping(document.activeElement)) {
    e.preventDefault();
    $('search').focus();
    return;
  }
  if (isTyping(document.activeElement)) return;
  if (e.key === 'ArrowRight') {
    if (!$('next').disabled) { e.preventDefault(); $('next').click(); }
  } else if (e.key === 'ArrowLeft') {
    if (!$('back').disabled) { e.preventDefault(); $('back').click(); }
  } else if (e.key === 'z' || e.key === 'Z') {
    if (!$('undo').hidden) { e.preventDefault(); $('undo').click(); }
  }
});

$('rotate-key').onclick = async () => {
  if (!site) return;
  if (!confirm('OBSに貼るURLを新しくします。古いURLは使えなくなります。OBSのブラウザソースに新しいURLを貼り直してください。よろしいですか？')) return;
  try {
    const url = await site.rotateKey();
    $('view-url').value = url;
    say('OBSに貼るURLを新しくしました。OBSに貼り直してください');
  } catch (err) {
    say(`URLを新しくできませんでした：${err.message}`);
  }
};

/* ---- サイトとの接続 ---- */
function showInfo({ trouble, seen, expired }) {
  if (site) {
    if (expired && $('login').hidden) { $('settings').close(); $('login-status').textContent = ''; }
    $('login').hidden = !expired;
    $('panel').hidden = expired;
    $('view-url').value = site.viewUrl;      // 別の画面で作り直された時も、新しいURLを見せる
  }
  $('trouble').textContent = trouble;
  $('trouble').hidden = !trouble;
  $('seen').textContent = seen ? 'OBSとつながっています' : 'OBSではまだ開かれていません';
  $('seen').classList.toggle('is-on', seen);
  const chip = $('obs-state');
  if (chip) {
    chip.textContent = expired ? 'ログイン切れ' : trouble ? '再接続中…' : seen ? 'OBS表示中' : 'OBS未接続';
    chip.classList.toggle('is-on', !trouble && seen);
    chip.classList.toggle('is-warn', !!trouble);
    chip.title = trouble || (seen ? 'OBSのブラウザソースに表示されています' : 'OBSのブラウザソースはまだ開かれていません');
  }
}

const LOGIN_TROUBLE = {
  401: '合言葉が違うか、ログインが切れました。もう一度入れてください',
  429: '間違いが続いたため、受け付けを止めています。しばらく待ってから入れてください',
  503: 'サイト側の準備がまだ整っていません。用意した人に伝えてください',
};
const LEGACY_TOKEN_KEY = 'izu-streamer-token';
const LEGACY_LOGIN_KEY = 'izu-streamer-login';
function loginFailed(err) {
  if (err.status === 401) localStorage.removeItem(LOGIN_KEY);
  $('login').hidden = false;
  $('panel').hidden = true;
  $('login-status').textContent = LOGIN_TROUBLE[err.status] || 'サイトにつながりませんでした。もう一度押してください';
}

async function start() {
  $('login-status').textContent = 'つないでいます…';
  try {
    site = await connect({
      onChange(s) {
        state = s;
        render();
        if (JSON.stringify(s.packs) !== shownPacks) renderDesigns();
      },
      onInfo: showInfo,
    });
  } catch (err) {
    loginFailed(err);
    return;
  }
  $('login').hidden = true;
  $('panel').hidden = false;
  $('view-url').value = site.viewUrl;
  render();
  renderDesigns();
  if (!site.info.seen && !state.items.length) openSettings('obs');
}

$('login').onsubmit = async e => {
  e.preventDefault();
  const passphrase = $('token').value.trim();
  if (!passphrase) return;
  $('login-status').textContent = 'つないでいます…';
  let data;
  try { data = await login(passphrase); } catch (err) { loginFailed(err); return; }
  $('token').value = '';
  localStorage.setItem(LOGIN_KEY, data.role || 'obs');
  if (site) await site.relogin(); else await start();   // 途中で切れた時は、画面をそのまま続ける
};

$('logout-others-rotate').onclick = async () => {
  if (!site || !confirm('ほかの端末のログインをすべて切り、OBSに貼るURLも新しくします。OBSのブラウザソースには新しいURLを貼り直してください。よろしいですか？')) return;
  try {
    await site.logoutOthers();
    const url = await site.rotateKey();
    $('view-url').value = url;
    say('ほかの端末をログアウトし、OBSに貼るURLも新しくしました。OBSに貼り直してください');
  } catch (err) {
    say(`まとめて変更できませんでした：${err.message}`);
  }
};
$('logout-others').onclick = async () => {
  if (!site || !confirm('この端末のほかは、すべてログアウトします。ほかの端末で続けて使うには、合言葉の入れ直しが必要です。よろしいですか？')) return;
  try { await site.logoutOthers(); say('ほかの端末をすべてログアウトしました'); } catch (err) { say(`ログアウトできませんでした：${err.message}`); }
};
$('logout').onclick = async () => {
  if (!site || !confirm('この端末をログアウトします。次に使う時は、合言葉が必要です。よろしいですか？')) return;
  try { await site.logout(); } catch (err) { if (err.status !== 401) { say(`ログアウトできませんでした：${err.message}`); return; } }
  localStorage.removeItem(LOGIN_KEY);
  localStorage.removeItem(LEGACY_TOKEN_KEY);
  location.reload();
};

fetch('/data/songs.json').then(r => { if (!r.ok) throw new Error(r.status); return r.json(); }).then(data => {
  songs = Object.values(data.channels || {}).flat().map(s => ({
    title: s.title, artist: s.artist || '', count: Number(s.count) || 0, find: fold(`${s.title} ${s.artist || ''}`),
  }));
  search();
}).catch(() => say('曲リストを読み込めませんでした。手入力での追加はできます'));

base = await fetch('view/designs/list.json').then(r => r.json()).catch(() => []);
const legacy = localStorage.getItem(LEGACY_TOKEN_KEY);
if (legacy) localStorage.removeItem(LEGACY_TOKEN_KEY);
if (localStorage.getItem(LEGACY_LOGIN_KEY) && !localStorage.getItem(LOGIN_KEY)) localStorage.removeItem(LEGACY_LOGIN_KEY);
if (localStorage.getItem(LOGIN_KEY)) {
  start();
} else if (legacy && !legacy.startsWith('v2.')) {
  // 昔の保存データ（合言葉そのもの）を、Cookie のログインに移し替える
  login(legacy).then((data) => { localStorage.setItem(LOGIN_KEY, data.role || 'obs'); return start(); }).catch(() => { $('login').hidden = false; });
} else {
  $('login').hidden = false;
}
