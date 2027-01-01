/** vote の共通部品（定数・DOM参照・状態・正規化） */
export const API = '/api/year-end-vote';
export const MIN_SONGS = 3;
export const MAX_SONGS = 5;
export const PAGE_SIZE = 60;          // 597曲を一度に描くと重いので小分けにする

export const $ = (id) => document.getElementById(id);

export const el = {
  meta: $('vote-meta'),
  form: $('vote-form'),
  chips: $('vote-chips'),
  chipsEmpty: $('vote-chips-empty'),
  count: $('vote-count'),
  search: $('vote-search'),
  sort: $('vote-sort'),
  list: $('vote-song-list'),
  hits: $('vote-hits'),
  empty: $('vote-empty'),
  more: $('vote-more'),
  name: $('vote-name'),
  message: $('vote-message'),
  messageCounter: $('vote-message-counter'),
  submit: $('vote-submit'),
  status: $('vote-status'),
  thanks: $('vote-thanks'),
  thanksBody: $('vote-thanks-body'),
  thanksRedo: $('vote-thanks-redo'),
  votedNote: $('vote-voted-note'),
  votedBody: $('vote-voted-body'),
  redo: $('vote-redo'),
  phaseBadge: $('vote-phase-badge'),
  livePanel: $('vote-live-panel'),
  liveRank: $('vote-live-rank'),
  liveCount: $('vote-live-count'),
  liveTitle: $('vote-live-title'),
  liveNote: $('vote-live-note'),
  mainPanel: $('vote-main-panel'),
  mainRank: $('vote-main-rank'),
  mainCount: $('vote-main-count'),
  closed: $('vote-closed'),
  note: $('vote-note'),
};

/**
 * 検索用に文字をそろえる。
 * 全角半角・大文字小文字・空白に加えて、カタカナをひらがなに寄せる。
 * 「みかづき」で「ミカヅキ」が出ないと、曲名をかなで探した人が輿どり着けないため。
 * （漢字の読みは songs.json に無いので、そこまでは寄せられない）
 */
export function norm(value) {
  return String(value == null ? '' : value)
    .normalize('NFKC')
    .toLowerCase()
    .replace(/\s+/g, '')
    .replace(/[\u30a1-\u30f6]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0x60));
}

export function escapeHtml(value) {
  return String(value == null ? '' : value)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

export const state = {
  songs: [],        // 全曲（検索用の正規化済み文字列つき）
  filtered: [],
  shown: PAGE_SIZE,
  picked: new Map(),  // key -> { key, title, artist }
  submitting: false,
  phase: 'main',      // 'main'（本投票） | 'live'（枠中） | 'closed'
  liveTimer: 0,
};

/* ---------------- データ読み込み ---------------- */
