// 配信者メニュー
//
// イズさん本人が使う画面。触れるのは「曲リクエストの返事」と「企画づくり」の2つだけ。
// 歌枠のデータには届かない（合言葉がサーバー側で許可ルートに絞られている）。
import { $, initToken } from './streamer/common.js';
import { initRequests } from './streamer/requests.js';
import { initEditor, loadCampaigns } from './streamer/campaigns.js';
import { initResults } from './streamer/results.js';
import { initYearEndVote } from './streamer/year-end.js';

initToken();
initRequests();
initEditor();
initResults();
initYearEndVote();
$('camp-load').addEventListener('click', loadCampaigns);
