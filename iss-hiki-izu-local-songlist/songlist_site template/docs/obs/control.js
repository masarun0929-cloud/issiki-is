import * as S from './setlist.js';
import { parsePack } from './pack.js';
import { connect, TOKEN_KEY } from './remote.js';
import * as Size from './obs-size.js';

const $ = id => document.getElementById(id);
const fold = v => String(v ?? '').normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase();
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
  sayTimer = setTimeout(() => { $('message').textContent = ''; }, 4000);
}

/** 押した操作はすぐ画面に出て、裏でサイトへ送られる */
const update = op => site.store.update(op);
const set = patch => update(S.ops.set(patch));
const removeSongs = ids => { undo.keep(state, ids); say(''); update(S.ops.remove(ids)); };

function makeItem(song) {
  const title = fold(song.title);
  const artist = fold(song.artist);
  // アーティスト名がない行は、同名の曲が1つだけのときに限ってDBの曲とみなす
  const same = songs.filter(x => fold(x.title) === title && (!artist || fold(x.artist) === artist));
  const known = same.length === 1 ? same[0] : null;
  return {
    id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 9)}`,
    title: song.title,
    artist: song.artist || known?.artist || '',
    count: known ? known.count : null,
    at: null,
  };
}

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
  }) : [Object.assign(document.createElement('li'), { className: 'empty', textContent: '曲を探して追加してください' })]));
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
  const q = fold(raw);
  const hits = q ? songs.filter(s => s.find.includes(q))
    .sort((a, b) => fold(b.title).startsWith(q) - fold(a.title).startsWith(q) || b.count - a.count)
    .slice(0, 6) : [];
  const pick = song => () => {
    update(S.ops.add([makeItem(song)], Date.now()));
    $('search').value = '';
    search();
    $('search').focus();
    say(S.isStarted(state) ? `「${song.title}」を次に歌う曲へ入れました` : `「${song.title}」を追加しました`);
  };
  const inList = s => state.items.some(it => fold(it.title) === fold(s.title) && fold(it.artist) === fold(s.artist));
  const row = s => {
    const b = button(s.title, '', pick(s), '');
    if (inList(s)) b.append(Object.assign(document.createElement('i'), { textContent: '✓ セトリにあります' }));
    return withSmall(b, `${s.artist || 'アーティスト未登録'}・${s.count}回`);
  };
  $('results').replaceChildren(
    ...hits.map(row),
    ...(q ? [button(`「${raw}」をそのまま追加`, '', pick(S.parseImport(raw)[0] || { title: raw, artist: '' }), '')] : []),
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

const sizeOf = d => (d?.width ? `幅 ${d.width}・高さ ${d.height}` : '');
function renderDesign() {
  const now = designs.find(d => d.id === state.design);
  if (now) $('setup-size').textContent = sizeOf(now);
  $('designs').querySelectorAll('.design').forEach(b => {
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

function renderDesigns() {
  shownPacks = JSON.stringify(state.packs);
  designs = [...state.packs.map(p => ({ ...p, group: '取り込んだもの' })), ...base];
  const kinds = [ALL, ...new Set(designs.map(d => d.group))];
  if (!kinds.includes(kind)) kind = ALL;
  chips($('kinds'), kinds, kind, v => { kind = v; });
  chips($('shapes'), [ALL, '縦長', '四角', '横長'], shape, v => { shape = v; });
  const list = designs.filter(d => (kind === ALL || d.group === kind) && (shape === ALL || shapeOf(d) === shape));
  $('designs').replaceChildren(...(list.length ? list.map(d => {
    const b = button('', '', () => preview(d.id), `design${shapeOf(d) === '横長' ? ' is-wide' : ''}`);
    b.dataset.id = d.id;
    const pic = Object.assign(document.createElement('span'), { className: 'pic' });
    if (!d.id.startsWith('my:')) pic.append(Object.assign(new Image(), { src: `view/thumbs/${d.id}.webp`, alt: '', loading: 'lazy', onerror() { this.remove(); } }));
    b.append(pic, d.name);
    b.ondblclick = () => $('use').click();
    return b;
  }) : [Object.assign(document.createElement('p'), { textContent: '当てはまるデザインがありません' })]));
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
  if (Size.saved()) fitObs(d, `「${d.name}」にしました。`);
  else say(`「${d.name}」にしました。OBSの大きさも ${sizeOf(d)} にしてください`);
};
/* ---- OBSの大きさを合わせる ---- */
const renderObs = () => { $('obs-login').hidden = !!Size.saved(); $('obs-on').hidden = !Size.saved(); };
async function fitObs(d, head = '', login = Size.saved()) {
  const tell = text => { say(text); $('obs-status').textContent = text; };
  tell(`${head}OBSの大きさを合わせています…`);
  try {
    const found = await Size.fitSource(login, site.viewUrl, d);
    tell(head + (found ? `OBSの大きさも合わせました（${sizeOf(d)}）` : 'OBSにセトリのソースが見つかりません。上の手順でURLを貼ってください'));
    return true;
  } catch (err) {
    tell(`${head}${err.message}。大きさは ${sizeOf(d)} です`);
    return false;
  }
}
const nowDesign = () => designs.find(d => d.id === state.design) || designs[0];
async function connectObs(password) {
  if (!await fitObs(nowDesign(), '', { port: Number($('obs-port').value) || 4455, password })) return;
  Size.save({ port: Number($('obs-port').value) || 4455, password });
  $('obs-password').value = '';
  renderObs();
}
// OBSの「コピー」で写したパスワードを、そのまま受け取ってつなぐ
$('obs-paste').onclick = async () => {
  const text = await navigator.clipboard?.readText().catch(() => null);
  const password = Size.asPassword(text || '');
  if (password) { connectObs(password); return; }
  $('obs-status').textContent = text == null ? '下の欄にパスワードを貼り付けてください（Ctrl+V）' : 'パスワードがコピーされていないようです。手順2の「コピー」を押してから、もう一度押してください';
  if (text == null) { $('obs-by-hand').open = true; $('obs-password').focus(); }
};
$('obs-password').onpaste = () => setTimeout(() => connectObs($('obs-password').value.trim()));
$('obs-login').onsubmit = e => { e.preventDefault(); connectObs($('obs-password').value.trim()); };
$('obs-fit').onclick = () => fitObs(nowDesign());
$('obs-off').onclick = () => { Size.save(null); $('obs-status').textContent = ''; renderObs(); };
renderObs();

$('pick-remove').onclick = async () => {
  const id = picked;
  await set({ packs: state.packs.filter(p => p.id !== id), ...(state.design === id && { design: 'widget', color: '', alpha: null }) });
  site.removeFile(fileOf(id));
  preview(state.design);
};

$('pack').onchange = async e => {
  const file = e.target.files[0];
  e.target.value = '';
  if (!file) return;
  try {
    if (file.size > 8e6) throw new Error('ファイルが大きすぎます（8MBまで）');
    const html = await file.text();
    const { name, width, height } = parsePack(html);
    // 中身から id を作る。直したファイルは別の id になるので、同じ名前の古い方と入れ替える
    const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(html)));
    const id = `my:${[...hash].slice(0, 8).map(b => b.toString(16).padStart(2, '0')).join('')}`;
    const old = state.packs.filter(p => p.name === name && p.id !== id);
    say('取り込んでいます…');
    await site.saveFile(fileOf(id), html);
    await set({ packs: [...state.packs.filter(p => p.name !== name), { id, name, width, height }], design: id, color: '', alpha: null });
    old.forEach(p => site.removeFile(fileOf(p.id)));
    preview(id);
    say(`「${name}」を取り込みました`);
  } catch (err) { say(`取り込めませんでした：${err.message}`); }
};
$('image').onchange = async e => {
  const file = e.target.files[0];
  e.target.value = '';
  if (!file) return;
  try {
    // 大きな写真のままだと表示が重くなるので、必要な大きさに縮めて保存する
    const src = await createImageBitmap(file);
    const scale = Math.min(1, 960 / Math.max(src.width, src.height));
    const canvas = new OffscreenCanvas(Math.max(1, Math.round(src.width * scale)), Math.max(1, Math.round(src.height * scale)));
    canvas.getContext('2d').drawImage(src, 0, 0, canvas.width, canvas.height);
    const blob = await canvas.convertToBlob({ type: 'image/webp', quality: .85 });
    const text = await new Promise((ok, ng) => { const rd = new FileReader(); rd.onload = () => ok(rd.result); rd.onerror = ng; rd.readAsDataURL(blob); });
    say('画像を送っています…');
    const imageId = Date.now(), old = state.imageId;
    await site.saveFile(`image-${imageId}`, text);
    await set({ imageId });
    if (old) site.removeFile(`image-${old}`);
    say('画像を入れました');
  } catch (_) { say('この画像は使えませんでした'); }
};
$('image-clear').onclick = async () => { const old = state.imageId; await set({ imageId: 0 }); site.removeFile(`image-${old}`); };
$('alpha').oninput = e => { $('alpha-out').textContent = `${e.target.value}%`; sendPreview({ alpha: Number(e.target.value) }); };   // 動かしている間は見本だけに出す
$('alpha').onchange = e => set({ alpha: Number(e.target.value) });
$('format').onclick = e => { const b = e.target.closest('button'); if (b) set({ format: b.dataset.format }); };
$('template').onchange = e => set({ template: e.target.value.trim() || S.emptyState().template });
options.forEach(o => { o.onchange = () => set({ [o.dataset.opt]: o.checked }); });
$('import').onclick = () => {
  const list = S.parseImport($('import-text').value);
  if (!list.length) { say('読み込める曲がありませんでした'); return; }
  update(S.ops.add(list.map(makeItem), Date.now()));
  $('import-text').value = '';
  say(`${list.length}曲を追加しました`);
};
async function copyFrom(field) {
  field.select();
  const ok = await navigator.clipboard?.writeText(field.value).then(() => true, () => false) || document.execCommand('copy');
  say(ok ? 'コピーしました' : 'コピーできませんでした。選択された文字をCtrl+Cでコピーしてください');
  return ok;
}
$('copy-url').onclick = () => copyFrom($('view-url'));
$('copy').onclick = async () => {
  $('log').value = S.formatLog(state, state.stamp ? site.info.started : null);
  $('log').hidden = false;   // 見えていない欄からはコピーできない
  $('log').hidden = await copyFrom($('log'));
};
/* ---- サイトとの接続 ---- */
function showInfo({ trouble, seen }) {
  $('trouble').textContent = trouble;
  $('trouble').hidden = !trouble;
  $('seen').textContent = seen ? 'OBSとつながっています' : 'OBSではまだ開かれていません';
  $('seen').classList.toggle('is-on', seen);
}

async function start(token) {
  $('login-status').textContent = 'つないでいます…';
  try {
    site = await connect({
      token,
      onChange(s) {
        state = s;
        render();
        if (JSON.stringify(s.packs) !== shownPacks) renderDesigns();
      },
      onInfo: showInfo,
    });
  } catch (err) {
    if (err.status === 401) localStorage.removeItem(TOKEN_KEY);
    $('login').hidden = false;
    $('login-status').textContent = err.status === 401 ? '合言葉が違います' : 'サイトにつながりませんでした。もう一度押してください';
    if (err.status !== 401) $('token').value = token;
    return;
  }
  localStorage.setItem(TOKEN_KEY, token);
  $('login').hidden = true;
  $('panel').hidden = false;
  $('view-url').value = site.viewUrl;
  render();
  renderDesigns();
  if (!site.info.seen && !state.items.length) openSettings('obs');
}

$('login').onsubmit = e => { e.preventDefault(); const token = $('token').value.trim(); if (token) start(token); };

fetch('/data/songs.json').then(r => { if (!r.ok) throw new Error(r.status); return r.json(); }).then(data => {
  songs = Object.values(data.channels || {}).flat().map(s => ({
    title: s.title, artist: s.artist || '', count: Number(s.count) || 0, find: fold(`${s.title} ${s.artist || ''}`),
  }));
  search();
}).catch(() => say('曲リストを読み込めませんでした。手入力での追加はできます'));

base = await fetch('view/designs/list.json').then(r => r.json()).catch(() => []);
const saved = localStorage.getItem(TOKEN_KEY);
if (saved) start(saved); else $('login').hidden = false;
