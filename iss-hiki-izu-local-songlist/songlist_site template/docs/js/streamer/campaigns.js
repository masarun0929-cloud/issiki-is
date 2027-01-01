/** 配信者メニュー: 企画の一覧と編集 */
import { $, escapeHtml, api, state } from './common.js';

// ── 企画の一覧 ──────────────────────────────────────────────────────────────

export const STATUS_LABEL = { draft: '準備中', open: '公開中', closed: '終了' };

export function renderCampaigns() {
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

export async function loadCampaigns() {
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

export function phaseRow(phase = {}, index = 0) {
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

export function questionRow(q = {}, index = 0) {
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
export function toLocalInput(iso) {
  if (!iso) return '';
  const at = Date.parse(iso);
  if (Number.isNaN(at)) return '';
  const d = new Date(at - new Date().getTimezoneOffset() * 60000);
  return d.toISOString().slice(0, 16);
}

/** datetime-local の値をISO文字列にする */
export function fromLocalInput(value) {
  if (!value) return '';
  const at = Date.parse(value);
  return Number.isNaN(at) ? '' : new Date(at).toISOString();
}

export function openEditor(campaign) {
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

export function updateUrlPreview() {
  const slug = $('camp-slug').value.trim();
  $('camp-url-preview').textContent = slug
    ? `特設ページ: ${location.origin}/event.html?c=${slug}`
    : 'URL名を入れると、特設ページのアドレスが決まります。';
}

/** 画面の入力を API に渡す形に集める */
export function collectEditor() {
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

export function initEditor() {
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
