/** event の共通部品（定数・DOM参照・状態・正規化） */
export const API = '/api/campaigns';
export const PAGE_SIZE = 60;          // 600曲を一度に描くと重いので小分けにする
export const LIVE_INTERVAL = 12000;   // 途中経過の更新間隔

export const $ = (id) => document.getElementById(id);

export const el = {
  brand: $('event-brand'),
  title: $('event-title'),
  description: $('event-description'),
  meta: $('event-meta'),
  phaseBadge: $('event-phase-badge'),
  results: $('event-results'),
  form: $('event-form'),
  pickedPanel: $('event-picked-panel'),
  pickedCount: $('event-picked-count'),
  chips: $('event-chips'),
  chipsEmpty: $('event-chips-empty'),
  songsPanel: $('event-songs-panel'),
  search: $('event-search'),
  hits: $('event-hits'),
  list: $('event-list'),
  more: $('event-more'),
  questionsPanel: $('event-questions-panel'),
  questions: $('event-questions'),
  name: $('event-name'),
  note: $('event-note'),
  submit: $('event-submit'),
  closed: $('event-closed'),
  closedBody: $('event-closed-body'),
  thanks: $('event-thanks'),
  thanksBody: $('event-thanks-body'),
  thanksRedo: $('event-thanks-redo'),
  votedNote: $('event-voted-note'),
  votedBody: $('event-voted-body'),
  redo: $('event-redo'),
};

export const state = {
  slug: '',
  campaign: null,
  songs: [],
  filtered: [],
  shown: PAGE_SIZE,
  picked: new Map(),
  liveTimer: null,
};

/**
 * 検索用に文字をそろえる。
 * 全角半角・大文字小文字・空白に加えて、カタカナをひらがなに寄せる
 * （「ミカヅキ」と「みかづき」のどちらでも引けるように）。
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

export function songMin() { return state.campaign?.songMin || 0; }
export function songMax() { return state.campaign?.songMax || 0; }
export function usesSongs() { return songMax() > 0; }
