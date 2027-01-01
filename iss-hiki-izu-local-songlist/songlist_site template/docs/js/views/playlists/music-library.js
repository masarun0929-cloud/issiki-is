// 歌みた・オリ曲ライブラリ（入口）。実装は music-library/ 配下にある。
export {
  initMusicLibrary, renderMusicSubtab, loadAndRenderMusic, ensureMusicVideos,
  getMusicVideos, setMusicQuery, resolveMusicVideoId, mvBadge, handleMusicClick, handleMusicSearchInput,
} from './music-library/api.js';
