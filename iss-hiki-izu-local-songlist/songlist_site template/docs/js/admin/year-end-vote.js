/** 管理画面: 年末ベストソング投票の集計 */
import { $ } from '../utils.js';
import { escapeHtml, ensureAdminSession, clearAdminSession, adminHeaders } from './common.js';

/* ─── 年末ベストソング投票の集計 ─────────────────────────────────────────── */

// 本投票（締切まで・結果は伏せる）とライブ投票（枠中・結果は公開）を分けて表示する。
// 混ぜないのは、順位が見えている状態の1票と何も見ずに入れた1票を
// 同じ重さで足すと、先に投票した人の票の意味が薄れてしまうため。
export function initYearEndVote() {
  const loadBtn = $('#yev-load');
  const csvBtn = $('#yev-csv');
  const endBtn = $('#yev-end');
  const reopenBtn = $('#yev-reopen');
  const phaseNote = $('#yev-phase');
  const status = $('#yev-status');
  const box = $('#yev-result');
  if (!loadBtn || !status || !box) return;

  let latest = null;

  const PHASE_LABEL = {
    main: '🕒 いまは本投票の受付中です（結果は伏せたまま）',
    live: '🔴 いまはライブ投票を受付中です（途中経過を公開中）',
    closed: '⏹ 受付は終了しています',
  };

  async function api(path, body) {
    await ensureAdminSession();
    const res = await fetch(`/api/year-end-vote/${path}`, {
      method: body ? 'POST' : 'GET',
      headers: adminHeaders(),
      body: body ? JSON.stringify(body) : undefined,
    });
    const data = await res.json();
    if (!res.ok) {
      if (res.status === 401) clearAdminSession();
      throw new Error(data.error || 'Request failed');
    }
    return data;
  }

  function renderPhase(data) {
    phaseNote.textContent = PHASE_LABEL[data.phase] || '';
    const liveEnd = data.settings?.liveEnd;
    if (data.phase === 'live') {
      phaseNote.textContent += '　枠が終わったら「ライブ投票を終了」を押してください。';
    } else if (data.phase === 'closed' && liveEnd) {
      phaseNote.textContent += `（${new Date(liveEnd).toLocaleString('ja-JP')} に終了）`;
    }
    endBtn.hidden = data.phase !== 'live';
    reopenBtn.hidden = !(data.phase === 'closed' && liveEnd);
  }

  async function load() {
    status.textContent = '読み込んでいます…';
    loadBtn.disabled = true;
    try {
      const data = await api('results');
      latest = data;
      renderPhase(data);
      render(data);
      status.textContent = `✅ 本投票 ${data.main.ballots} 人 ／ ライブ投票 ${data.live.ballots} 人`;
      csvBtn.disabled = data.main.ranking.length === 0 && data.live.ranking.length === 0;
    } catch (err) {
      status.textContent = `⚠️ ${err.message}`;
      box.innerHTML = '';
      csvBtn.disabled = true;
    } finally {
      loadBtn.disabled = false;
    }
  }

  function section(title, hint, group) {
    if (!group.ranking.length) {
      return `<h3 class="yev-sub">${title}</h3>
              <p class="admin-note">${hint}<br>まだ投票がありません。</p>`;
    }
    const rows = group.ranking.map((item) => `<tr>
      <td class="yev-rank">${item.rank}</td>
      <td>${escapeHtml(item.title)}</td>
      <td class="yev-artist">${escapeHtml(item.artist)}</td>
      <td class="yev-votes">${item.votes}</td>
    </tr>`).join('');

    const messages = group.messages.length
      ? `<details class="yev-msg-box"><summary>寄せられた一言（${group.messages.length}件）</summary>
         <ul class="yev-messages">${group.messages.map((m) => `<li>
           <span class="yev-msg-name">${escapeHtml(m.voterName || '名無し')}</span>
           <span class="yev-msg-body">${escapeHtml(m.message)}</span>
         </li>`).join('')}</ul></details>`
      : '';

    return `<h3 class="yev-sub">${title}<span class="yev-sub-count">${group.ballots}人</span></h3>
      <p class="admin-note">${hint}</p>
      <div class="yev-table-wrap">
        <table class="yev-table">
          <thead><tr><th>順位</th><th>曲名</th><th>アーティスト</th><th>票数</th></tr></thead>
          <tbody>${rows}</tbody>
        </table>
      </div>${messages}`;
  }

  function render(data) {
    box.innerHTML = section('本投票（確定）', 'リスナー側には見せていません。発表用です。', data.main)
      + section('ライブ投票（枠中）', '特設ページで途中経過を公開しています。', data.live);
  }

  async function copyCsv() {
    if (!latest) return;
    const esc = (v) => `"${String(v == null ? '' : v).replace(/"/g, '""')}"`;
    const lines = [['区分', '順位', '曲名', 'アーティスト', '票数'].map(esc).join(',')];
    for (const [label, group] of [['本投票', latest.main], ['ライブ投票', latest.live]]) {
      for (const item of group.ranking) {
        lines.push([label, item.rank, item.title, item.artist, item.votes].map(esc).join(','));
      }
    }
    try {
      await navigator.clipboard.writeText(lines.join('\r\n'));
      status.textContent = '✅ CSVをクリップボードにコピーしました';
    } catch {
      status.textContent = '⚠️ コピーできませんでした（ブラウザの許可を確認してください）';
    }
  }

  async function setLive(action) {
    const label = action === 'end' ? '終了' : '再開';
    if (action === 'end' && !confirm('ライブ投票を終了します。これ以降は投票を受け付けません。よろしいですか？')) return;
    endBtn.disabled = reopenBtn.disabled = true;
    try {
      await api('settings', { action });
      status.textContent = `✅ ライブ投票を${label}しました`;
      await load();
    } catch (err) {
      status.textContent = `⚠️ ${err.message}`;
    } finally {
      endBtn.disabled = reopenBtn.disabled = false;
    }
  }

  loadBtn.addEventListener('click', load);
  csvBtn.addEventListener('click', copyCsv);
  endBtn.addEventListener('click', () => setLive('end'));
  reopenBtn.addEventListener('click', () => setLive('reopen'));
}
