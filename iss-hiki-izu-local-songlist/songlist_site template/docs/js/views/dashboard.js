import { state } from '../store.js';
import { $, escapeHtml, fmtMonth, youtubeThumb } from '../utils.js';
import { periodHits, buildMonthly, buildHeatmap, heatLevel } from '../domain-compat.js';
import { getToday } from '../store.js';
import { icon } from '../icons.js';
import { openStreamViewer, playMyListInViewer } from '../player/stream-player.js';
import { getWatchHistory, clearWatchHistory, removeWatchEntry } from '../player/watch-history.js';
import { chartCanvas, createChart, ensureChartJs, getColors } from '../charts.js';
import { analyticsSectionHtml, bindAnalytics } from './analytics.js';
import { bindHitsToggle, hitsCardHtml, recentCardHtml, topBarRow } from './dashboard/hits.js';
import { renderResumeSection, bindResumeSection } from './dashboard/resume.js';
import { genreTopRows, renderGenreChart, drawGenreChart, drawMonthlyChart } from './dashboard/charts.js';
import { renderHeatmap } from './dashboard/heatmap.js';

export function renderDashboard() {
  const { songs, streams, artists } = state.data;
  const sorted = [...songs].sort((a, b) => b.count - a.count);
  const top5 = sorted.slice(0, 5);
  const top5Max = top5[0]?.count || 1;
  const recent = streams.slice(0, 5);
  const today = getToday();
  const panel = $('#panel-dashboard');
  const heatmap = buildHeatmap(streams, today);
  const monthly = buildMonthly(streams).slice(-12);
  const genreRows = genreTopRows(songs);

  const top5Html = `
    <div class="card dashboard-card dashboard-top-card">
      <div class="card-title">${icon('rank')} TOP5 楽曲</div>
      <div class="bar-list">
        ${top5.length ? top5.map((s, i) => topBarRow(s, i, top5Max)).join('') : '<div class="empty-state">曲データなし</div>'}
      </div>
    </div>
  `;

  panel.innerHTML = `
    <div class="dashboard-grid" id="dashboard-grid">
      <div class="dashboard-trio-grid">
        ${top5Html}
        ${hitsCardHtml(streams)}
        <div class="card dashboard-card dashboard-genre-card">
          <div class="card-title">${icon('chart')} ジャンル分布 <span class="pill">${songs.length}曲</span></div>
          ${renderGenreChart(genreRows)}
        </div>
      </div>
      <div class="dashboard-overview-grid">
        <div class="card dashboard-card dashboard-monthly-card">
          <div class="card-title">${icon('music')} 月別 歌唱数 <span class="pill">直近12か月</span></div>
          ${monthly.length ? chartCanvas('chart-monthly', { class: 'short' }) : '<div class="empty-state">月別データなし</div>'}
        </div>
        <div class="card dashboard-card dashboard-heatmap-card">
          <div class="card-title">${icon('calendar')} 配信ヒートマップ <span class="pill">直近1年</span></div>
          ${renderHeatmap(heatmap)}
        </div>
      </div>
      ${renderResumeSection()}
      ${recentCardHtml(recent)}
      <div class="dashboard-analytics-section">
        ${analyticsSectionHtml(songs, streams)}
      </div>
    </div>
  `;
  bindResumeSection();
  bindHitsToggle();
  drawGenreChart(genreRows);
  drawMonthlyChart(monthly);
  bindAnalytics(songs, streams, artists);

  // ヒートマップは直近1年を横に並べるため、初期表示で最新（右端）へ
  const heatmapWrap = panel.querySelector('.heatmap-wrap');
  if (heatmapWrap) heatmapWrap.scrollLeft = heatmapWrap.scrollWidth;
}
