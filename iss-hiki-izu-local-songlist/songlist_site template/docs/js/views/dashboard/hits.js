/** ダッシュボード: よく歌われた曲・直近の歌枠カード */
import { state } from '../../store.js';
import { $, escapeHtml, fmtDate } from '../../utils.js';
import { periodHits } from '../../domain-compat.js';
import { getToday } from '../../store.js';
import { icon } from '../../icons.js';

/* ── よく歌われた曲（今月/今年 スライド切替） ───────────────────────────── */

export function bindHitsToggle() {
  const toggle = $('#dashboard-hits-toggle');
  const card = toggle?.closest('.dashboard-list-card');
  if (!toggle || !card) return;
  const setPeriod = (period) => {
    card.querySelectorAll('[data-hits-list]').forEach(list => {
      list.hidden = list.dataset.hitsList !== period;
    });
    toggle.querySelectorAll('[data-hits-period]').forEach(b => {
      const active = b.dataset.hitsPeriod === period;
      b.classList.toggle('is-active', active);
      b.setAttribute('aria-selected', String(active));
    });
    toggle.dataset.active = period;
  };
  toggle.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-hits-period]');
    if (!btn) return;
    setPeriod(btn.dataset.hitsPeriod);
  });
  setPeriod('month');
}

export function hitsCardHtml(streams) {
  const monthlyHits = periodHits(streams, 'month', getToday());
  const yearlyHits = periodHits(streams, 'year', getToday());
  return `
    <div class="card dashboard-card dashboard-list-card dashboard-list-hits">
      <div class="card-title">${icon('rank')} よく歌われた曲
        <span class="seg-control" id="dashboard-hits-toggle" data-active="month" role="tablist" aria-label="期間切替">
          <span class="seg-thumb" aria-hidden="true"></span>
          <button class="seg-btn is-active" type="button" role="tab" aria-selected="true" data-hits-period="month">今月</button>
          <button class="seg-btn" type="button" role="tab" aria-selected="false" data-hits-period="year">今年</button>
        </span>
      </div>
      <div class="bar-list" data-hits-list="month">
        ${monthlyHits.length ? monthlyHits.slice(0, 5).map((s, i) => topBarRow(s, i, monthlyHits[0].count)).join('') : '<div class="empty-state">今月の歌唱履歴なし</div>'}
      </div>
      <div class="bar-list" data-hits-list="year" hidden>
        ${yearlyHits.length ? yearlyHits.slice(0, 5).map((s, i) => topBarRow(s, i, yearlyHits[0].count)).join('') : '<div class="empty-state">今年の歌唱履歴なし</div>'}
      </div>
    </div>
  `;
}

export function recentCardHtml(recent) {
  return `
    <div class="card dashboard-card dashboard-recent-card">
      <div class="card-title">${icon('video')} 直近の歌枠 <span class="pill">最新${recent.length}件</span></div>
      ${recent.map(s => `
        <div class="activity-row">
          <span class="a-date">${fmtDate(s.date)}</span>
          <span class="a-title">${s.url ? `<a href="${escapeHtml(s.url)}" target="_blank" rel="noopener">${escapeHtml(s.title || '配信')}</a>` : escapeHtml(s.title)}</span>
          <span class="a-meta">${icon('mic')} ${s.songs.length}曲</span>
        </div>
      `).join('')}
    </div>
  `;
}

export function topBarRow(s, i, max) {
  const pct = Math.round((s.count / max) * 100);
  return `
    <div class="bar-row clickable" data-songkey="${escapeHtml(s.key)}" data-songtitle="${escapeHtml(s.title)}" data-songartist="${escapeHtml(s.artist)}">
      <div class="bar-rank">${i + 1}</div>
      <div class="bar-content">
        <div class="bar-label"><button class="bar-label-title" type="button" data-songkey="${escapeHtml(s.key)}">${escapeHtml(s.title)}</button>${s.artist ? ` <span class="bar-label-sep">/</span> <button class="bar-label-artist artist-search-btn" type="button" data-artist-search="${escapeHtml(s.artist)}" title="このアーティストの曲を絞り込む">${escapeHtml(s.artist)}</button>` : ''}</div>
        <div class="bar-bar" style="width:${pct}%;"></div>
      </div>
      <div class="bar-value">${s.count}</div>
    </div>
  `;
}

/** ジャンル集計（上位5件＋その他に丸め） */
