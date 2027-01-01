/** OBS表示ビューで共有する状態と定数 */
export const params = new URLSearchParams(location.search);
export const viewKey = params.get('key') || '';          // 操作画面が作るURLに付いている、読み取り専用の鍵
export const fixedDesign = params.get('design') || '';   // 付けたソースだけ、操作画面の設定と違うデザインにできる
export const FALLBACK = 'widget';
export const FADE_MS = 100;     // 前の曲を消す時間。view.css の is-hidden と合わせる
export const HOLD_MS = 2500;    // 流し始める前と、端に着いた後の間
export const REST_MS = 6000;    // 頭に戻ってから、次に流し始めるまで
export const LIST_HOLD_MS = 4000;   // 一覧が流れ始めるまで。1曲目に戻るたびに、また止まる
export const LIST_END_MS = 3000;    // 最後の曲が見えてから、1曲目に戻るまで
export const SWITCH_MS = 300;       // 1曲目に戻る時の、消える時間と現れる時間
export const EDGE = { scroll: 16, across: 28 };   // 端のぼかし（view.css の mask）が、最後の曲に掛からないように空ける幅
export const FADE_PX = 24;      // 枠の無い一覧で、端の行が消えるまでの距離
export const LEAVE_MS = 260;    // 前の曲名が抜ける時間
export const TICK_MS = 100 / 3; // 文字送りは毎秒30コマ。60コマにすると、描き直しの負荷が倍になる
export const JACKETS = ['night', 'sea', 'city', 'rain', 'candy', 'snow', 'stage', 'aurora'];
export const root = document.getElementById('view');
export const sheet = document.getElementById('design-css');

/* ---- デザインの読み込み ---- */

export const ctx = {
  packs: new Map(),
  pack: null,
  texts: new Map(),
  lists: new Map(),
  leaving: [],
  photo: '',
  photoId: 0,
  latest: 0,
  shown: '',
  timer: 0,
  clean: null,
  resizeTimer: 0,
};
