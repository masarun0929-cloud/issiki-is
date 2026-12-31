/**
 * OBS用セトリの状態と、その変え方。DOM にも保存先にも触れない純粋関数だけを置く。
 *
 * state = { visible, design, color, alpha, showNext, showSung, showCount, motion, stamp, format, template, imageId, packs, cur, items: [{ id, title, artist, count, at, was, extra }] }
 *   imageId : 画像を入れ替えるたびに変わる番号。0 は画像なし（画像本体は link.js が別に保存する）
 *   packs : 取り込んだデザインの一覧 [{ id, name, width, height }]
 *   design : view/designs/ のファイル名。取り込んだものは my: で始まる
 *   stamp: 歌い始めの時刻を、コピーに含める
 *   format: 曲の出し方。''（デザインに合わせる） title（曲名のみ） both（曲名 / アーティスト名） free（template の形）
 *   cur : いま歌っている曲の id（曲間・開始前・終了後は null）
 *   at  : 歌い始めた時刻(ms)。まだなら null
 *   was : 歌い終えた曲をもう一度選んだ時の、前の時刻。押し間違いを戻す時に使う
 *   extra: 歌い始めた後に追加した曲
 *   count: 歌唱DB上のこれまでの回数。DBにない曲は null
 */

export const COLORS = [
  ['#18dcd6', 'ターコイズ'], ['#6fb7ff', '水色'], ['#a99bff', 'ラベンダー'], ['#ff8fc4', 'ピンク'],
  ['#ff6b6b', '赤'], ['#ffb35c', 'オレンジ'], ['#ffe575', '黄色'], ['#8fe08a', '緑'], ['#ffffff', '白'],
];

/** color が ''、alpha が null の時は、デザインごとのおすすめを使う */
export const emptyState = () => ({
  visible: true, design: 'widget', color: '', alpha: null,
  showNext: true, showSung: true, showCount: false, motion: false, stamp: false, format: '', template: '曲名（アーティスト名）', imageId: 0, packs: [], cur: null, items: [],
});

/** 保存データが壊れていても、必ず使える形にして返す */
export function cleanState(raw) {
  const base = emptyState();
  if (!raw || typeof raw !== 'object' || !Array.isArray(raw.items)) return base;
  const seen = new Set();
  const items = raw.items
    .filter(it => it && it.id && it.title && !seen.has(String(it.id)) && seen.add(String(it.id)))
    .map(it => ({
      id: String(it.id),
      title: String(it.title),
      artist: String(it.artist || ''),
      count: Number.isFinite(it.count) ? it.count : null,
      at: Number.isFinite(it.at) ? it.at : null,
      was: Number.isFinite(it.was) ? it.was : null,
      extra: it.extra === true,
    }));
  return {
    visible: raw.visible !== false,
    design: /^(my:)?[a-z0-9-]{1,40}$/.test(raw.design) ? raw.design : base.design,
    color: COLORS.some(([c]) => c === raw.color) ? raw.color : base.color,
    alpha: Number.isFinite(raw.alpha) ? Math.min(100, Math.max(0, raw.alpha)) : base.alpha,
    showNext: raw.showNext !== false,
    showSung: raw.showSung !== false,
    showCount: raw.showCount === true,
    motion: raw.motion === true,
    stamp: raw.stamp === true,
    format: ['title', 'both', 'free'].includes(raw.format) ? raw.format : base.format,
    template: typeof raw.template === 'string' ? raw.template.slice(0, 60) : base.template,
    imageId: Number.isFinite(raw.imageId) ? raw.imageId : 0,
    packs: (Array.isArray(raw.packs) ? raw.packs : []).filter(p => /^my:[a-z0-9-]{1,40}$/.test(p?.id))
      .map(p => ({ id: p.id, name: String(p.name || '名前なし'), width: Number(p.width) || 480, height: Number(p.height) || 640 })),
    cur: items.some(it => it.id === raw.cur) ? raw.cur : null,
    items,
  };
}

/** 表示用の曲名とアーティスト名。1行にまとめる形では artist を空にする */
export function songText(s, { title, artist }) {
  if (!s.format) return { title, artist };
  if (s.format === 'title' || (s.format === 'both' && !artist)) return { title, artist: '' };
  if (s.format === 'both') return { title: `${title} / ${artist}`, artist: '' };
  let form = s.template;
  // アーティスト名がない曲では、空のかっこや区切りの記号も一緒に消す
  if (!artist) {
    form = form.replace(/アーティスト名?/g, '\0').replace(/[（(「『【[［]\s*\0\s*[）)」』】\]］]/g, '')
      .replace(/\s*[/／\-–—・:：|｜]?\s*\0\s*[/／\-–—・:：|｜]?\s*/g, ' ').trim();
  }
  const text = form.replace(/曲名|アーティスト名?/g, w => (w === '曲名' ? title : artist)).trim();
  return { title: text || title, artist: '' };
}

export const currentIndex = s => s.items.findIndex(it => it.id === s.cur);

/** 次に歌う曲。いまの曲より後ろで、まだ歌っていない最初の曲 */
export function upcoming(s) {
  return s.items.slice(currentIndex(s) + 1).find(it => it.at == null) || null;
}

/** 最後に歌ってから12時間たっていれば、前の配信のものとみなして歌った曲を外す */
export function dropOld(s, now) {
  const last = Math.max(...s.items.map(it => it.at ?? 0), 0);
  if (!last || now - last < 12 * 3600e3) return s;
  return { ...s, cur: null, items: s.items.filter(it => it.at == null) };
}

const withAt = (s, id, at) => s.items.map(it => (it.id === id ? { ...it, at, was: it.at } : it));

/** 次の曲へ。残りがなければ「歌っていない」状態になる */
export function next(s, now) {
  const to = upcoming(s);
  return to ? { ...s, cur: to.id, items: withAt(s, to.id, now) } : { ...s, cur: null };
}

/** 押し間違いの取り消し。いまの曲の時刻を選ぶ前に戻し（初めて歌う曲なら消し）、直前に歌った曲へ、その時刻のまま戻る */
export function back(s) {
  const items = s.cur ? s.items.map(it => (it.id === s.cur ? { ...it, at: it.was ?? null, was: null } : it)) : s.items;
  const last = items.reduce((a, it) => (it.at != null && (!a || it.at >= a.at) ? it : a), null);
  return { ...s, items, cur: last ? last.id : null };
}

/** 選んだ曲を、いま歌い始めた曲にする */
export function jump(s, id, now) {
  if (id === s.cur || !s.items.some(it => it.id === id)) return s;
  return { ...s, cur: id, items: withAt(s, id, now) };
}

/** 「次に歌う」を出す曲か。まだ歌っていなくて、次の曲でもないもの（飛ばした曲も含む） */
export function canBeNext(s, id) {
  const it = s.items.find(x => x.id === id);
  return !!it && it.at == null && id !== s.cur && upcoming(s)?.id !== id;
}

/** いまの曲のすぐ後ろへ移す。歌い始める前や曲の間なら、次の曲の前へ */
export function soon(s, id) {
  if (!canBeNext(s, id)) return s;
  const i = currentIndex(s);
  return place(s, id, (i < 0 ? upcoming(s) : s.items[i + 1])?.id ?? null);
}

export const isStarted = s => s.items.some(it => it.at != null);

/** 歌った曲を、歌った順に。いまの曲は含めない */
export const sung = s => s.items.filter(it => it.at != null && it.id !== s.cur).sort((a, b) => a.at - b.at);

/**
 * 曲を足す。歌い始める前なら末尾、歌い始めた後なら「次に歌う曲」に割り込ませる。
 * 続けて足した分は、足した順に並ぶ。
 */
export function add(s, items) {
  if (!isStarted(s)) return { ...s, items: [...s.items, ...items] };
  let i = currentIndex(s) + 1;
  if (!s.cur) {
    const up = upcoming(s);
    i = up ? s.items.indexOf(up) : s.items.length;
  }
  while (s.items[i]?.extra && s.items[i].at == null) i++;
  return { ...s, items: [...s.items.slice(0, i), ...items.map(it => ({ ...it, extra: true })), ...s.items.slice(i)] };
}

/**
 * 操作画面が送る操作。通信のやり直しで2回重なっても、1回と同じ結果になる。
 * 「次へ」は押した時に見えていた曲を目指すので、2曲進むことがない。
 */
export const ops = {
  next(seen, now) {
    const to = upcoming(seen);
    return s => (to ? jump(s, to.id, now) : s.cur === null ? s : { ...s, cur: null });
  },
  back: seen => s => (s.cur === seen.cur ? back(s) : s),
  add: (items, now) => s => {
    const fresh = items.filter(it => !s.items.some(x => x.id === it.id));
    return fresh.length ? add(dropOld(s, now), fresh) : s;
  },
  soon: id => s => soon(s, id),
  remove: ids => s => (s.items.some(it => ids.includes(it.id)) ? ids.reduce(remove, s) : s),
  /** before から消した ids の曲を、元の場所と歌った記録のまま戻す。歌っていた曲なら、それも戻す */
  restore: (before, ids) => s => {
    const items = [...s.items];
    before.items.forEach((it, n) => {
      if (!ids.includes(it.id) || items.some(x => x.id === it.id)) return;
      const above = before.items.slice(0, n).findLast(x => items.some(y => y.id === x.id));
      items.splice(above ? items.findIndex(x => x.id === above.id) + 1 : 0, 0, it);
    });
    if (items.length === s.items.length) return s;
    return { ...s, items, cur: s.cur === null && ids.includes(before.cur) ? before.cur : s.cur };
  },
  /** ids の曲だけをこの順に並べる。知らない曲（他の画面が足した曲）の位置は変えない */
  order: ids => s => {
    const known = ids.map(id => s.items.find(it => it.id === id)).filter(Boolean);
    const slots = new Set(known);
    let i = 0;
    const items = s.items.map(it => (slots.has(it) ? known[i++] : it));
    return items.every((it, n) => it === s.items[n]) ? s : { ...s, items };
  },
  /** 設定の変更 */
  set: patch => s => (Object.keys(patch).every(k => s[k] === patch[k]) ? s : { ...s, ...patch }),
};

/** 消した曲の控え。最後に消したものから順に戻せる。しばらくたったら捨てて onExpire を呼ぶ */
export function createUndo(onExpire, ms = 5 * 60e3) {
  const list = [];
  let timer = 0;
  return {
    /** 消す前のセトリと、消す曲 */
    keep(before, ids) {
      const gone = before.items.filter(it => ids.includes(it.id));
      if (!gone.length) return;
      list.push({ before, ids, name: gone.length > 1 ? `${gone.length}曲` : `「${gone[0].title}」` });
      if (list.length > 20) list.shift();
      clearTimeout(timer);
      if (onExpire) timer = setTimeout(() => { list.length = 0; onExpire(); }, ms);
    },
    get name() { return list.at(-1)?.name || ''; },
    take() { const last = list.pop(); return last && ops.restore(last.before, last.ids); },
  };
}

/** 一覧の id の並びが before から after に変わった時の操作。added は増えた曲 */
export function diffOps(before, after, added, now) {
  const gone = before.filter(id => !after.includes(id));
  const kept = before.filter(id => after.includes(id));
  const order = after.filter(id => before.includes(id));
  return [
    ...(gone.length ? [ops.remove(gone)] : []),
    ...(added.length ? [ops.add(added, now)] : []),
    ...(order.some((id, i) => id !== kept[i]) ? [ops.order(order)] : []),
  ];
}

export function remove(s, id) {
  return { ...s, cur: s.cur === id ? null : s.cur, items: s.items.filter(it => it.id !== id) };
}

export function move(s, id, delta) {
  const from = s.items.findIndex(it => it.id === id);
  const to = from + delta;
  if (from < 0 || to < 0 || to >= s.items.length) return s;
  const items = [...s.items];
  items.splice(to, 0, ...items.splice(from, 1));
  return { ...s, items };
}

/** 曲を beforeId の曲の前へ移す。null なら最後へ */
export function place(s, id, beforeId) {
  const it = s.items.find(x => x.id === id);
  if (!it || id === beforeId) return s;
  const items = s.items.filter(x => x !== it);
  const to = items.findIndex(x => x.id === beforeId);
  items.splice(to < 0 ? items.length : to, 0, it);
  return { ...s, items };
}

/** サイトのセトリ共有URL、または「曲名 / アーティスト」の行を曲の配列にする */
export function parseImport(text) {
  const src = String(text || '').trim();
  const shared = src.match(/[?&]setlist=([^&#\s]+)/);
  if (shared) {
    try {
      const b64 = decodeURIComponent(shared[1]).replace(/ /g, '+');
      const list = JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(b64), c => c.charCodeAt(0))));
      return list.filter(it => it && it.title)
        .map(it => ({ title: String(it.title).trim(), artist: String(it.artist || '').trim() }));
    } catch (_) { return []; }
  }
  return src.split(/\r?\n/)
    .map(line => line.replace(/^\s*\d{1,2}(:\d{2}){1,2}\s*/, '').replace(/\s*\d{1,2}(:\d{2}){1,2}\s*$/, '').trim())
    .filter(line => line && !line.startsWith('#') && !/^https?:/.test(line))
    .map(line => {
      const [title, ...rest] = line.split(/\s+[/／]\s+/);
      return { title: title.trim(), artist: rest.join(' / ').trim() };
    })
    .filter(it => it.title);
}

export function formatElapsed(ms) {
  const t = Math.max(0, Math.floor(ms / 1000));
  const pad = n => String(n).padStart(2, '0');
  return `${Math.floor(t / 3600)}:${pad(Math.floor(t / 60) % 60)}:${pad(t % 60)}`;
}

/** 歌い始めた曲を歌った順に。いまの曲も含む */
export const started = s => s.items.filter(it => it.at != null).sort((a, b) => a.at - b.at);

/** 控えた配信開始の時刻が、この曲を歌った配信のものか。前の配信のものが残っていることがある */
export const sameStream = (startedAt, at) => !!startedAt && at >= startedAt && at - startedAt < 12 * 3600e3;

/** 歌った順の記録。配信開始が分からない曲は時刻なしで出す */
export function formatLog(s, startedAt) {
  return started(s).map(it => {
    const name = it.artist ? `${it.title} / ${it.artist}` : it.title;
    return sameStream(startedAt, it.at) ? `${formatElapsed(it.at - startedAt)} ${name}` : name;
  }).join('\n');
}
