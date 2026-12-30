// 配信者メニュー
//
// イズさん本人が使う画面。触れるのは「曲リクエストの返事」と「企画づくり」の2つだけ。
// 歌枠のデータには届かない（合言葉がサーバー側で許可ルートに絞られている）。

import { drawMessageCard, saveMessageCard } from './lib/message-card.js';

const $ = (id) => document.getElementById(id);
const TOKEN_KEY = 'izu-streamer-token';

const REQUEST_STATUS = {
  unregistered: '未確認',
  practicing: '練習中',
  singable: '歌える',
  sung: '歌唱済み',
  rejected: '対象外',
};

const QUESTION_TYPES = {
  text: '短い文（1行）',
  textarea: '長い文（ひとこと・感想）',
  choice: '選択肢からひとつ',
  multi: '選択肢からいくつでも',
};

const state = {
  campaigns: [],
  editing: null,     // 編集中の企画（新規なら slug 空）
  results: null,
  cards: [],
  yevCards: [],      // 年末投票で届いた一言のカード
  yevCardsLoaded: false,
};

function escapeHtml(value) {
  return String(value == null ? '' : value)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

function token() {
  return $('token')?.value || '';
}

/** 管理APIを叩く。合言葉は毎回ヘッダに付ける */
async function api(path, { method = 'GET', body } = {}) {
  const res = await fetch(path, {
    method,
    headers: {
      'content-type': 'application/json',
      'x-admin-token': token(),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    // サーバーの言い回しのままだと分かりにくいので、入口のつまずきだけ言い換える
    if (res.status === 401) throw new Error('合言葉が違うようです。もう一度確認してください。');
    // サーバー側の合言葉が未設定。配信者には直せないので、誰に言えばよいかまで書く
    if (res.status === 503) {
      throw new Error('サイト側の準備がまだ整っていません。この画面を用意した人に伝えてください。');
    }
    throw new Error(data.error || 'うまくいきませんでした');
  }
  return data;
}

// ── 合言葉 ──────────────────────────────────────────────────────────────────

function initToken() {
  const field = $('token');
  const remember = $('token-remember');
  const status = $('token-status');
  const saved = localStorage.getItem(TOKEN_KEY);
  if (saved) {
    field.value = saved;
    status.textContent = '前に入れた合言葉を使います。';
  }
  const persist = () => {
    if (remember.checked && field.value) localStorage.setItem(TOKEN_KEY, field.value);
    else localStorage.removeItem(TOKEN_KEY);
  };
  field.addEventListener('change', persist);
  remember.addEventListener('change', persist);
}

// ── 曲リクエスト ────────────────────────────────────────────────────────────

function renderRequests(items) {
  const list = $('req-list');
  if (!items.length) {
    list.innerHTML = '<p class="admin-note">該当するリクエストはありません。</p>';
    return;
  }
  list.innerHTML = `
    <div class="admin-table-wrap">
      <table class="admin-table">
        <thead><tr><th>曲</th><th>リクエストした人</th><th>票</th><th>どうする？</th><th></th></tr></thead>
        <tbody>
          ${items.map((item) => `
            <tr data-id="${item.id}">
              <td>
                <div class="streamer-song-cell">
                  <span class="streamer-song-title">${escapeHtml(item.title)}</span>
                  <span class="streamer-song-artist">${escapeHtml(item.artist || '')}</span>
                  ${item.url ? `<a class="streamer-song-link" href="${escapeHtml(item.url)}" target="_blank" rel="noopener">参考</a>` : ''}
                </div>
              </td>
              <td>${escapeHtml(item.requesterName || '—')}</td>
              <td>${item.voteCount ?? 0}</td>
              <td>
                <select data-status class="admin-compact-input">
                  ${Object.entries(REQUEST_STATUS).map(([k, label]) => (
                    `<option value="${k}" ${k === (item.status || 'unregistered') ? 'selected' : ''}>${label}</option>`
                  )).join('')}
                </select>
              </td>
              <td><button class="btn ghost" type="button" data-delete>消す</button></td>
            </tr>`).join('')}
        </tbody>
      </table>
    </div>`;
}

async function loadRequests() {
  const status = $('req-status');
  status.textContent = '読み込み中…';
  try {
    const params = new URLSearchParams({
      status: $('req-filter').value || 'all',
      q: $('req-query').value || '',
      limit: '200',
    });
    const data = await api(`/api/admin/song-requests?${params}`);
    const items = data.items || data.requests || [];
    renderRequests(items);
    $('req-count').textContent = `${items.length} 件`;
    status.textContent = '';
  } catch (error) {
    status.textContent = error.message;
  }
}

function initRequests() {
  $('req-load').addEventListener('click', loadRequests);
  $('req-filter').addEventListener('change', loadRequests);
  $('req-query').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      loadRequests();
    }
  });

  $('req-list').addEventListener('change', async (e) => {
    const select = e.target.closest('[data-status]');
    if (!select) return;
    const row = select.closest('tr');
    const status = $('req-status');
    status.textContent = '保存中…';
    try {
      await api(`/api/admin/song-requests/${row.dataset.id}`, {
        method: 'POST',
        body: { status: select.value },   // 票数はリスナーが動かすので触らない
      });
      status.textContent = '保存しました。';
    } catch (error) {
      status.textContent = error.message;
    }
  });

  $('req-list').addEventListener('click', async (e) => {
    const btn = e.target.closest('[data-delete]');
    if (!btn) return;
    const row = btn.closest('tr');
    const title = row.querySelector('.streamer-song-title')?.textContent || 'この曲';
    if (!confirm(`「${title}」のリクエストを消します。元に戻せません。よろしいですか？`)) return;
    const status = $('req-status');
    status.textContent = '削除中…';
    try {
      await api(`/api/admin/song-requests/${row.dataset.id}/delete`, { method: 'POST' });
      status.textContent = '消しました。';
      loadRequests();
    } catch (error) {
      status.textContent = error.message;
    }
  });
}

// ── 企画の一覧 ──────────────────────────────────────────────────────────────

const STATUS_LABEL = { draft: '準備中', open: '公開中', closed: '終了' };

function renderCampaigns() {
  const list = $('camp-list');
  if (!state.campaigns.length) {
    list.innerHTML = '<p class="admin-note">まだ企画がありません。「新しい企画をつくる」から始められます。</p>';
    return;
  }
  list.innerHTML = `
    <div class="admin-table-wrap">
      <table class="admin-table">
        <thead><tr><th>企画</th><th>状態</th><th>いまの期間</th><th>参加</th><th></th></tr></thead>
        <tbody>
          ${state.campaigns.map((c) => `
            <tr data-slug="${escapeHtml(c.slug)}">
              <td>
                <div class="streamer-song-title">${escapeHtml(c.title)}</div>
                <div class="streamer-song-artist">${escapeHtml(c.slug)}</div>
              </td>
              <td><span class="badge ${c.status === 'open' ? 'accent' : ''}">${STATUS_LABEL[c.status] || c.status}</span></td>
              <td>${escapeHtml(c.phaseLabel || '')}</td>
              <td>${c.entries} 人</td>
              <td class="streamer-actions-cell">
                <button class="btn ghost" type="button" data-edit>設定</button>
                <button class="btn ghost" type="button" data-results>集計</button>
                ${c.phase ? `<button class="btn ghost" type="button" data-end="${escapeHtml(c.phase)}">この期間を終了</button>` : ''}
                <a class="btn ghost" href="event.html?c=${encodeURIComponent(c.slug)}" target="_blank" rel="noopener">ページ</a>
              </td>
            </tr>`).join('')}
        </tbody>
      </table>
    </div>`;
}

async function loadCampaigns() {
  const status = $('camp-status');
  status.textContent = '読み込み中…';
  try {
    const data = await api('/api/campaigns/admin/list');
    state.campaigns = data.campaigns || [];
    renderCampaigns();
    status.textContent = '';
  } catch (error) {
    status.textContent = error.message;
  }
}

// ── 企画の編集 ──────────────────────────────────────────────────────────────

function phaseRow(phase = {}, index = 0) {
  return `
    <div class="streamer-card" data-phase>
      <div class="streamer-row">
        <label class="admin-field-full streamer-compact">名前
          <input data-phase-label type="text" maxlength="60" value="${escapeHtml(phase.label || '')}"
                 placeholder="例：本投票">
        </label>
        <label class="admin-field-full streamer-compact">URL用の名前
          <input data-phase-key type="text" maxlength="30" value="${escapeHtml(phase.key || `phase${index + 1}`)}">
        </label>
      </div>
      <div class="streamer-row">
        <label class="admin-field-full streamer-compact">はじまり
          <input data-phase-start type="datetime-local" value="${escapeHtml(toLocalInput(phase.startsAt))}">
        </label>
        <label class="admin-field-full streamer-compact">おわり（空なら手で終了）
          <input data-phase-end type="datetime-local" value="${escapeHtml(toLocalInput(phase.endsAt))}">
        </label>
      </div>
      <label class="admin-inline-check">
        <input data-phase-results type="checkbox" ${phase.showResults ? 'checked' : ''}>
        この期間の結果を特設ページに出す
      </label>
      <button class="btn ghost streamer-remove" type="button" data-remove-phase>この期間を消す</button>
    </div>`;
}

function questionRow(q = {}, index = 0) {
  const type = q.type || 'textarea';
  return `
    <div class="streamer-card" data-question>
      <div class="streamer-row">
        <label class="admin-field-full streamer-compact">質問
          <input data-q-label type="text" maxlength="120" value="${escapeHtml(q.label || '')}"
                 placeholder="例：ひとことメッセージ">
        </label>
        <label class="admin-field-full streamer-compact">答え方
          <select data-q-type>
            ${Object.entries(QUESTION_TYPES).map(([k, label]) => (
              `<option value="${k}" ${k === type ? 'selected' : ''}>${label}</option>`
            )).join('')}
          </select>
        </label>
      </div>
      <label class="admin-field-full">補足（任意）
        <input data-q-help type="text" maxlength="200" value="${escapeHtml(q.help || '')}"
               placeholder="例：200文字まで書けます">
      </label>
      <label class="admin-field-full" data-q-choices-wrap ${type === 'choice' || type === 'multi' ? '' : 'hidden'}>
        選択肢（1行に1つ）
        <textarea data-q-choices rows="3" placeholder="歌枠&#10;雑談&#10;ゲーム">${escapeHtml((q.choices || []).join('\n'))}</textarea>
      </label>
      <div class="streamer-row">
        <label class="admin-field-full streamer-compact">URL用の名前
          <input data-q-key type="text" maxlength="30" value="${escapeHtml(q.key || `q${index + 1}`)}">
        </label>
        <label class="admin-field-full streamer-compact">文字数の上限
          <input data-q-max type="number" min="1" max="2000" value="${q.maxLength || 200}">
        </label>
      </div>
      <label class="admin-inline-check">
        <input data-q-required type="checkbox" ${q.required ? 'checked' : ''}> 必ず答えてもらう
      </label>
      <label class="admin-inline-check">
        <input data-q-results type="checkbox" ${q.showInResults ? 'checked' : ''}> 結果に出す（選択式のみ）
      </label>
      <button class="btn ghost streamer-remove" type="button" data-remove-question>この質問を消す</button>
    </div>`;
}

/** ISO文字列を datetime-local の値にする（ローカル時刻で表示するため） */
function toLocalInput(iso) {
  if (!iso) return '';
  const at = Date.parse(iso);
  if (Number.isNaN(at)) return '';
  const d = new Date(at - new Date().getTimezoneOffset() * 60000);
  return d.toISOString().slice(0, 16);
}

/** datetime-local の値をISO文字列にする */
function fromLocalInput(value) {
  if (!value) return '';
  const at = Date.parse(value);
  return Number.isNaN(at) ? '' : new Date(at).toISOString();
}

function openEditor(campaign) {
  state.editing = campaign;
  $('camp-editor').hidden = false;
  $('camp-editor-title').textContent = campaign.slug ? `設定：${campaign.title}` : '新しい企画';
  $('camp-title').value = campaign.title || '';
  $('camp-description').value = campaign.description || '';
  $('camp-slug').value = campaign.slug || '';
  $('camp-status-select').value = campaign.status || 'draft';
  $('camp-song-min').value = campaign.songMin ?? 0;
  $('camp-song-max').value = campaign.songMax ?? 0;

  const phases = campaign.phases?.length ? campaign.phases : [{ key: 'main', label: '受付', showResults: true }];
  $('camp-phases').innerHTML = phases.map((p, i) => phaseRow(p, i)).join('');
  $('camp-questions').innerHTML = (campaign.questions || []).map((q, i) => questionRow(q, i)).join('');
  updateUrlPreview();
  $('camp-save-status').textContent = '';
  $('camp-editor').scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function updateUrlPreview() {
  const slug = $('camp-slug').value.trim();
  $('camp-url-preview').textContent = slug
    ? `特設ページ: ${location.origin}/event.html?c=${slug}`
    : 'URL名を入れると、特設ページのアドレスが決まります。';
}

/** 画面の入力を API に渡す形に集める */
function collectEditor() {
  const phases = [...$('camp-phases').querySelectorAll('[data-phase]')].map((row) => ({
    key: row.querySelector('[data-phase-key]').value,
    label: row.querySelector('[data-phase-label]').value,
    startsAt: fromLocalInput(row.querySelector('[data-phase-start]').value),
    endsAt: fromLocalInput(row.querySelector('[data-phase-end]').value),
    showResults: row.querySelector('[data-phase-results]').checked,
  }));
  const questions = [...$('camp-questions').querySelectorAll('[data-question]')].map((row) => ({
    key: row.querySelector('[data-q-key]').value,
    label: row.querySelector('[data-q-label]').value,
    help: row.querySelector('[data-q-help]').value,
    type: row.querySelector('[data-q-type]').value,
    required: row.querySelector('[data-q-required]').checked,
    showInResults: row.querySelector('[data-q-results]').checked,
    maxLength: Number(row.querySelector('[data-q-max]').value) || 200,
    choices: row.querySelector('[data-q-choices]').value.split('\n').map((s) => s.trim()).filter(Boolean),
  }));
  return {
    // 新規のつもりなら、同じ URL名 の企画を上書きしないようサーバーに伝える
    expectNew: !!state.editing?.isNew,
    slug: $('camp-slug').value,
    title: $('camp-title').value,
    description: $('camp-description').value,
    status: $('camp-status-select').value,
    songMin: Number($('camp-song-min').value) || 0,
    songMax: Number($('camp-song-max').value) || 0,
    phases,
    questions,
  };
}

function initEditor() {
  $('camp-new').addEventListener('click', () => openEditor({ phases: [], questions: [], isNew: true }));
  $('camp-cancel').addEventListener('click', () => { $('camp-editor').hidden = true; });
  $('camp-slug').addEventListener('input', updateUrlPreview);

  $('camp-add-phase').addEventListener('click', () => {
    const count = $('camp-phases').querySelectorAll('[data-phase]').length;
    $('camp-phases').insertAdjacentHTML('beforeend', phaseRow({}, count));
  });
  $('camp-add-question').addEventListener('click', () => {
    const count = $('camp-questions').querySelectorAll('[data-question]').length;
    $('camp-questions').insertAdjacentHTML('beforeend', questionRow({}, count));
  });

  $('camp-phases').addEventListener('click', (e) => {
    if (e.target.closest('[data-remove-phase]')) e.target.closest('[data-phase]').remove();
  });
  $('camp-questions').addEventListener('click', (e) => {
    if (e.target.closest('[data-remove-question]')) e.target.closest('[data-question]').remove();
  });
  // 選択式のときだけ選択肢の欄を出す
  $('camp-questions').addEventListener('change', (e) => {
    const select = e.target.closest('[data-q-type]');
    if (!select) return;
    const wrap = select.closest('[data-question]').querySelector('[data-q-choices-wrap]');
    wrap.hidden = select.value !== 'choice' && select.value !== 'multi';
  });

  $('camp-save').addEventListener('click', async () => {
    const status = $('camp-save-status');
    status.textContent = '保存中…';
    try {
      const payload = collectEditor();
      const data = await api('/api/campaigns/admin/save', { method: 'POST', body: payload });
      status.textContent = `保存しました。特設ページ: ${location.origin}/event.html?c=${data.slug}`;
      await loadCampaigns();
    } catch (error) {
      status.textContent = error.message;
    }
  });
}

// ── 集計 ────────────────────────────────────────────────────────────────────

function renderResults() {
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

function toCsv() {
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

async function loadResults(slug) {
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

function cardMessages(card) {
  // カードに載せるのは書いてもらった文章だけ。
  // 選択式の答えは集計で見るものなので含めない。
  return (card.answers || [])
    .filter((a) => a.value && (a.type === 'text' || a.type === 'textarea'))
    .map((a) => ({ label: a.label, value: a.value }));
}

function visibleCards() {
  const onlyMessage = $('camp-cards-only-message')?.checked;
  return onlyMessage ? state.cards.filter((c) => cardMessages(c).length) : state.cards;
}

function renderCards() {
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

async function loadCards(slug) {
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
async function endPhase(slug, phaseKey) {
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
async function openForEdit(slug) {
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

function initResults() {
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

// ── 年末ベストソング投票 ───────────────────────────────────

const YEV_PHASE_LABEL = {
  main: '本投票を受付中',
  live: '枠中のライブ投票を受付中',
  closed: 'すべて終了',
};

let yevTimer = null;

function renderYearEndVote(data) {
  const box = $('yev-results');
  const parts = [];
  for (const [key, label, hint] of [
    ['main', '本投票', '12/30 20:00 締切。リスナーさんにはまだ見せていません。'],
    ['live', '枠中のライブ投票', '歌枠が始まってからの分です。こちらも公表は枠が終わってから。'],
  ]) {
    const phase = data[key];
    if (!phase) continue;
    const heading = `<h3 class="yev-sub">${label}${phase.final ? '（確定）' : '（途中経過）'}`
      + `<span class="yev-sub-count">${phase.ballots} 人</span></h3>`;
    if (!phase.ranking?.length) {
      parts.push(`${heading}<p class="admin-note">${hint}<br>まだ投票がありません。</p>`);
      continue;
    }
    const rows = phase.ranking.map((item) => `<tr>
      <td class="yev-rank">${item.rank}</td>
      <td>${escapeHtml(item.title)}</td>
      <td class="yev-artist">${escapeHtml(item.artist || '')}</td>
      <td class="yev-votes">${item.votes}</td>
    </tr>`).join('');
    parts.push(`${heading}
      <p class="admin-note">${hint}（全 ${phase.ranking.length} 曲）</p>
      <div class="yev-table-wrap">
        <table class="yev-table">
          <thead><tr><th>順位</th><th>曲名</th><th>アーティスト</th><th>票数</th></tr></thead>
          <tbody>${rows}</tbody>
        </table>
      </div>`);
  }
  box.innerHTML = parts.join('');
}

async function loadYearEndVote() {
  const status = $('yev-status');
  status.textContent = '読み込み中…';
  try {
    const data = await api('/api/year-end-vote/progress');
    $('yev-phase').textContent = YEV_PHASE_LABEL[data.phase] || data.phase;
    renderYearEndVote(data);
    // 20:00 を過ぎたら、押さなくても一言カードが出るようにする
    if (data.phase !== 'main' && !state.yevCardsLoaded) loadYearEndCards();
    const at = new Date().toLocaleTimeString('ja-JP', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
    status.textContent = `${at} 時点の集計です。`;
  } catch (error) {
    status.textContent = error.message;
  }
}

const YEV_PHASE_NAMES = { main: '本投票', live: '枠中のライブ投票' };

/**
 * 届いた一言を、そのまま貼れるテキストにする。
 * 画像だと中身を検索したり引用したりできないので、同じ内容を文字でも渡す。
 */
function yearEndCardsText(cards) {
  const lines = [`年末ベストソング 一言メッセージ（${cards.length} 件）`, ''];
  for (const card of cards) {
    const phase = YEV_PHASE_NAMES[card.phase] || card.phase || '';
    lines.push(`【${card.voterName || 'ななし'} さん】${phase}`);
    for (const song of card.songs || []) {
      lines.push(song.artist ? `・${song.title} / ${song.artist}` : `・${song.title}`);
    }
    lines.push('一言：');
    // 改行入りの一言は、どこからどこまでが本文か分かるよう字下げする
    for (const row of String(card.message || '').split('\n')) lines.push(`  ${row}`);
    lines.push('');
  }
  return lines.join('\n');
}

/**
 * 一言を書いてくれた人のカードを読み込んで、PNG のまま並べる。
 * 画面では「お楽しみ」として、締切を過ぎるまで中身にも触れない。
 * 締切前はサーバーが 403 を返すので、その理由をそのまま出す。
 */
async function loadYearEndCards() {
  const status = $('yev-cards-status');
  const box = $('yev-cards');
  state.yevCardsLoaded = true;
  status.textContent = 'カードを作っています…';
  try {
    const data = await api('/api/year-end-vote/cards');
    const cards = (data.cards || []).filter((c) => c.message);
    state.yevCards = cards;
    if (!cards.length) {
      box.innerHTML = '';
      $('yev-cards-save-all').hidden = true;
      $('yev-cards-text').hidden = true;
      status.textContent = 'まだ届いていません。';
      return;
    }
    box.innerHTML = '';
    for (const card of cards) {
      const canvas = drawMessageCard(card, {});
      const figure = document.createElement('figure');
      figure.className = 'yec-item';
      const img = new Image();
      img.src = canvas.toDataURL('image/png');
      img.alt = `${card.voterName || 'ななし'}さんのカード`;
      img.loading = 'lazy';
      const caption = document.createElement('figcaption');
      caption.textContent = `${card.voterName || 'ななし'}さん`;
      const save = document.createElement('button');
      save.type = 'button';
      save.className = 'btn ghost';
      save.textContent = '画像として保存';
      save.addEventListener('click', () => saveMessageCard(card, { prefix: `bestsong_${card.phase}` }));
      figure.append(img, caption, save);
      box.append(figure);
    }
    $('yev-cards-save-all').hidden = false;
    $('yev-cards-text').hidden = false;
    status.textContent = `${cards.length} 件届いています。`;
  } catch (error) {
    state.yevCardsLoaded = false;
    box.innerHTML = '';
    $('yev-cards-save-all').hidden = true;
    $('yev-cards-text').hidden = true;
    $('yev-cards-textarea').hidden = true;
    status.textContent = error.message;
  }
}

function initYearEndVote() {
  $('yev-load').addEventListener('click', loadYearEndVote);
  $('yev-cards-load').addEventListener('click', loadYearEndCards);
  $('yev-cards-save-all').addEventListener('click', () => {
    // まとめて保存。ブラウザが止めないよう少しずつ間を空ける
    (state.yevCards || []).forEach((card, i) => {
      setTimeout(() => saveMessageCard(card, { prefix: `bestsong_${card.phase}` }), i * 400);
    });
    $('yev-cards-status').textContent = `${(state.yevCards || []).length} 件を保存しています…`;
  });
  $('yev-cards-text').addEventListener('click', async () => {
    const cards = state.yevCards || [];
    if (!cards.length) return;
    const text = yearEndCardsText(cards);
    // コピーが使えない場面もあるので、下に出して選べるようにもしておく
    const area = $('yev-cards-textarea');
    area.value = text;
    area.hidden = false;
    try {
      await navigator.clipboard.writeText(text);
      $('yev-cards-status').textContent = `${cards.length} 件をテキストでコピーしました。`;
    } catch {
      area.focus();
      area.select();
      $('yev-cards-status').textContent = 'コピーできなかったので、下の枠に出しました。選んでコピーしてください。';
    }
  });

  $('yev-auto').addEventListener('change', (e) => {
    clearInterval(yevTimer);
    if (!e.target.checked) return;
    loadYearEndVote();
    // 枠中に開いたままにしておけるよう、短すぎない間隔で更新する
    yevTimer = setInterval(() => {
      if (!document.hidden) loadYearEndVote();
    }, 20000);
  });
}

// ── 起動 ────────────────────────────────────────────────────────────────────

initToken();
initRequests();
initEditor();
initResults();
initYearEndVote();
$('camp-load').addEventListener('click', loadCampaigns);
