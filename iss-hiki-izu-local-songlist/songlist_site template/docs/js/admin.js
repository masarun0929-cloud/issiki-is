import { initTheme } from './theme.js';
import { $ } from './utils.js';
import { initManagement, loadStatus } from './admin/management.js';
import { initTimestamps } from './admin/timestamps.js';
import { initTimestampPaste } from './admin/timestamp-paste.js';
import { initMusicVideos } from './admin/music-videos.js';
import { initStreamEdit } from './admin/stream-edit.js';
import { initYearEndVote } from './admin/year-end-vote.js';
import { initYearEndCards } from './admin/year-end-cards.js';

initTheme();

$('#refresh-status').addEventListener('click', loadStatus);
initManagement();
loadStatus();
initTimestamps();
initTimestampPaste();
initMusicVideos();
initStreamEdit();
initYearEndVote();
initYearEndCards();
