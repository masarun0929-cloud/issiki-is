/** 曲一覧ビューで共有する DOM 参照と状態 */
export const ctx = {
  searchInputEl: null,
  sortSelectEl: null,
  genreSelectEl: null,
  filterButtonsEl: null,
  genreChipsEl: null,
  listEl: null,
  countEl: null,
  moreBtnWrap: null,
  searchHistoryDropdown: null,
  currentFiltered: [],
  copiedSongButtonTimer: null,
  lastCopiedSongButton: null,
  infiniteObserver: null,
  topbarResizeObserver: null,
  boardPane: 'songs',
};
