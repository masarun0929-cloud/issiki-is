/** 配信者メニュー: 企画の集計とメッセージカード */
import { $, escapeHtml, api, state } from './common.js';
import { openEditor, loadCampaigns } from './campaigns.js';
import { saveMessageCard } from '../lib/message-card.js';

// ── 集計 ────────────────────────────────────────────────────────────────────

export function renderResults() {
  const data = state.results;
  const box = $('camp-results');
  if (!data) {
    box.innerHTML = '';
    return;
  }
  box.innerHTML = data.phases.map((phase) => {
    const ranking = phase.ranking?.length ? `
      <table class="admin-table yev-table">
        <thead><tr><th>順位</th><th>曲</th><th>票</th></tr></thead>
        <tbody>
          ${phase.ranking.map((r) => `<tr>
            <td>${r.rank}</td>
            <td>${escapeHtml(r.title)}<span class="yev-sub-count">${escapeHtml(r.artist)}</span></td>
            <td>${r.votes}</td>
          </tr>`).join('')}
        </tbody>
      </table>` : '';

    const questions = (phase.questions || []).map((q) => {
      if (q.items?.length) {
        return `<div class="streamer-tally">
          <h4>${escapeHtml(q.label)}</h4>
          <ul>${q.items.map((i) => `<li>${escapeHtml(i.value)} — ${i.votes}票</li>`).join('')}</ul>
        </div>`;
      }
      if (q.answers?.length) {
        return `<div class="streamer-tally">
          <h4>${escapeHtml(q.label)}（${q.answers.length}件）</h4>
          ${q.answers.map((a) => `<div class="yev-msg-box">
            <strong>${escapeHtml(a.voterName || 'ななしさん')}</strong>
            <p>${escapeHtml(a.value)}</p>
          </div>`).join('')}
        </div>`;
      }
      return '';
    }).join('');

    return `<section class="streamer-phase">
      <h3>${escapeHtml(phase.label)}<span class="yev-sub-count">${phase.entries} 人が参加</span></h3>
      ${ranking}
      ${questions}
    </section>`;
  }).join('');
}

export function toCsv() {
  const data = state.results;
  if (!data) return '';
  const rows = [['区分', '順位', '曲名', 'アーティスト', '票数']];
  for (const phase of data.phases) {
    for (const r of phase.ranking || []) {
      rows.push([phase.label, r.rank, r.title, r.artist, r.votes]);
    }
  }
  for (const phase of data.phases) {
    for (const q of phase.questions || []) {
      for (const i of q.items || []) rows.push([phase.label, '', q.label, i.value, i.votes]);
    }
  }
  return rows.map((r) => r.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(',')).join('\n');
}

export async function loadResults(slug) {
  const status = $('camp-results-status');
  $('camp-results-panel').hidden = false;
  // 前の企画のカードが残ると、保存した画像に別の企画名が入ってしまう
  if ($('camp-results-panel').dataset.slug !== slug) {
    state.cards = [];
    $('camp-cards').innerHTML = '';
  }
  $('camp-results-panel').dataset.slug = slug;
  status.textContent = '読み込み中…';
  try {
    state.results = await api(`/api/campaigns/admin/results?slug=${encodeURIComponent(slug)}`);
    $('camp-results-title').textContent = `集計：${state.results.title}`;
    renderResults();
    status.textContent = '';
    $('camp-results-panel').scrollIntoView({ behavior: 'smooth', block: 'start' });
  } catch (error) {
    status.textContent = error.message;
  }
}

// ── メッセージカード ────────────────────────────────────────────────────────

export function cardMessages(card) {
  // カードに載せるのは書いてもらった文章だけ。
  // 選択式の答えは集計で見るものなので含めない。
  return (card.answers || [])
    .filter((a) => a.value && (a.type === 'text' || a.type === 'textarea'))
    .map((a) => ({ label: a.label, value: a.value }));
}

export function visibleCards() {
  const onlyMessage = $('camp-cards-only-message')?.checked;
  return onlyMessage ? state.cards.filter((c) => cardMessages(c).length) : state.cards;
}

export function renderCards() {
  const box = $('camp-cards');
  const items = visibleCards();
  if (!items.length) {
    box.innerHTML = '<p class="admin-note">該当するカードがありません。</p>';
    return;
  }
  box.innerHTML = items.map((card) => `
    <figure class="yec-card" data-id="${card.id}">
      <figcaption class="yec-card-head">
        <span class="yec-card-name">${escapeHtml(card.voterName || 'ななしさん')}</span>
        <span class="yec-card-phase">${escapeHtml(card.phase)}</span>
      </figcaption>
      <ul class="yec-card-songs">
        ${card.songs.map((s) => `<li><span class="yec-song-title">${escapeHtml(s.title)}</span>${s.artist ? `<span class="yec-song-artist">${escapeHtml(s.artist)}</span>` : ''}</li>`).join('')}
      </ul>
      ${cardMessages(card).map((m) => `<blockquote class="yec-card-message">${escapeHtml(m.value)}</blockquote>`).join('')}
      <div class="yec-card-actions">
        <button class="btn ghost" type="button" data-save="${card.id}">画像として保存</button>
      </div>
    </figure>`).join('');
}

export async function loadCards(slug) {
  const status = $('camp-results-status');
  status.textContent = '用意しています…';
  try {
    const data = await api(`/api/campaigns/admin/cards?slug=${encodeURIComponent(slug)}`);
    state.cards = data.cards || [];
    renderCards();
    const withMsg = state.cards.filter((c) => cardMessages(c).length).length;
    status.textContent = `${state.cards.length} 人ぶん（ひとことあり ${withMsg} 人）`;
  } catch (error) {
    status.textContent = error.message;
  }
}

/**
 * いまの期間をここで終わらせる。
 * 設定で終了日時を空にしておいたときの、手で終了する手段。
 */
export async function endPhase(slug, phaseKey) {
  const status = $('camp-status');
  if (!window.confirm('この期間の受付を終了します。よろしいですか？')) return;
  status.textContent = '終了しています…';
  try {
    await api('/api/campaigns/admin/phase', { method: 'POST', body: { slug, phase: phaseKey, action: 'end' } });
    status.textContent = 'この期間を終了しました。';
    await loadCampaigns();
  } catch (error) {
    status.textContent = `終了できませんでした：${error.message}`;
  }
}

/**
 * 設定を開く。
 * 中身は管理ルートから取る（公開API は準備中の企画を返さないため）。
 * 読めないまま空のフォームを開くと、そのまま保存して設問を消してしまうので、
 * 取れなかったときは開かずに理由を出す。
 */
export async function openForEdit(slug) {
  const status = $('camp-status');
  status.textContent = '読み込み中…';
  try {
    const campaign = await api(`/api/campaigns/admin/get?slug=${encodeURIComponent(slug)}`);
    status.textContent = '';
    openEditor(campaign);
  } catch (error) {
    status.textContent = `設定を開けませんでした：${error.message}`;
  }
}

export function initResults() {
  $('camp-list').addEventListener('click', (e) => {
    const row = e.target.closest('tr');
    if (!row) return;
    const slug = row.dataset.slug;
    if (e.target.closest('[data-results]')) loadResults(slug);
    if (e.target.closest('[data-edit]')) {
      openForEdit(slug);
    }
    const endBtn = e.target.closest('[data-end]');
    if (endBtn) {
      endPhase(slug, endBtn.dataset.end);
    }
  });

  $('camp-results-reload').addEventListener('click', () => {
    const slug = $('camp-results-panel').dataset.slug;
    if (slug) loadResults(slug);
  });
  $('camp-cards-load').addEventListener('click', () => {
    const slug = $('camp-results-panel').dataset.slug;
    if (slug) loadCards(slug);
  });
  $('camp-cards-only-message').addEventListener('change', renderCards);

  $('camp-csv').addEventListener('click', async () => {
    const csv = toCsv();
    if (!csv) return;
    try {
      await navigator.clipboard.writeText(csv);
      $('camp-results-status').textContent = 'CSVをコピーしました。';
    } catch {
      $('camp-results-status').textContent = 'コピーできませんでした。';
    }
  });

  $('camp-cards').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-save]');
    if (!btn) return;
    const card = state.cards.find((c) => String(c.id) === btn.dataset.save);
    if (!card) return;
    saveMessageCard({ ...card, messages: cardMessages(card) }, {
      heading: state.results?.title || '',
      prefix: 'card',
    });
  });
}
