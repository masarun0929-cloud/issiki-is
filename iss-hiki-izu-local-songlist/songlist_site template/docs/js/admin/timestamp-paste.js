/** 管理画面: 固定コメントを貼り付けて曲名で照合し、開始時刻を反映する */
import { $ } from '../utils.js';
import { CHANNELS, DEFAULT_CHANNEL } from '../config.js';
import { escapeHtml, adminApi } from './common.js';

/* ─── タイムスタンプ反映（固定コメントを貼り付けて曲名で照合） ─────────────── */

let _tspSetlist = null;   // { stream, songs[] }
let _tspMatched = null;   // matchSetlist の結果

export async function initTimestampPaste() {
  const channelSelect = $('#tsp-channel');
  const streamSelect = $('#tsp-stream');
  if (!channelSelect || !streamSelect) return;

  const channels = Object.values(CHANNELS);
  channelSelect.innerHTML = channels
    .map((channel) => `<option value="${escapeHtml(channel.id)}">${escapeHtml(channel.label)}</option>`)
    .join('');
  channelSelect.value = CHANNELS[DEFAULT_CHANNEL] ? DEFAULT_CHANNEL : channels[0]?.id || '';

  channelSelect.addEventListener('change', loadTimestampStreams);
  streamSelect.addEventListener('change', () => {
    _tspSetlist = null;
    _tspMatched = null;
    $('#tsp-save').disabled = true;
    $('#tsp-preview-box').innerHTML = '';
    $('#tsp-status').textContent = '';
  });
  $('#tsp-match').addEventListener('click', matchPastedTimestamps);
  $('#tsp-save').addEventListener('click', savePastedTimestamps);

  await loadTimestampStreams();
}

export async function loadTimestampStreams() {
  const select = $('#tsp-stream');
  const channelCode = $('#tsp-channel').value;
  select.innerHTML = '<option value="">読み込み中…</option>';
  try {
    const { streams } = await adminApi(`streams?channel=${encodeURIComponent(channelCode)}&limit=200`);
    if (!streams?.length) {
      select.innerHTML = '<option value="">歌枠がありません</option>';
      return;
    }
    select.innerHTML = streams.map((s) => {
      // 反映済みの枠が一目で分かるようにしておく
      const mark = s.timestampCount > 0 ? `✓${s.timestampCount}` : '未';
      return `<option value="${s.sourceIndex}">[${mark}] #${s.sourceIndex} ${escapeHtml(s.streamedOn)} ${escapeHtml(String(s.title).slice(0, 40))}</option>`;
    }).join('');
  } catch (err) {
    select.innerHTML = '<option value="">取得に失敗しました</option>';
    $('#tsp-status').textContent = `⚠️ ${err.message}`;
  }
}

export async function matchPastedTimestamps() {
  const channelCode = $('#tsp-channel').value;
  const streamIndex = Number($('#tsp-stream').value);
  const comment = $('#tsp-comment').value;
  const status = $('#tsp-status');
  const saveBtn = $('#tsp-save');
  saveBtn.disabled = true;

  if (!streamIndex) { status.textContent = '⚠️ 歌枠を選んでください'; return; }
  if (!comment.trim()) { status.textContent = '⚠️ 固定コメントを貼り付けてください'; return; }

  status.textContent = '照合中…';
  try {
    const { matchSetlist, findInversions, formatSeconds } = await import('./timestamp-matcher.js');
    _tspSetlist = await adminApi(`streams/${encodeURIComponent(channelCode)}/${streamIndex}/setlist`);
    _tspMatched = matchSetlist(_tspSetlist.songs, comment);

    const matchedCount = _tspMatched.filter((m) => m.seconds != null).length;
    const inversions = new Set(findInversions(_tspMatched).map((v) => v.index));

    $('#tsp-preview-box').innerHTML = `
      <table class="admin-table">
        <thead><tr><th>#</th><th>曲名</th><th>アーティスト</th><th>現在の開始 / 終了</th><th>開始</th><th>終了</th><th>方法</th></tr></thead>
        <tbody>
          ${_tspSetlist.songs.map((song, i) => {
            const m = _tspMatched[i];
            const warn = inversions.has(i);
            return `
            <tr${warn ? ' style="background:var(--orange-bg);"' : ''}>
              <td>${i + 1}</td>
              <td>${escapeHtml(song.title)}</td>
              <td>${escapeHtml(song.artist || '')}</td>
              <td>${escapeHtml(formatSeconds(song.currentSeconds) || '—')} / ${escapeHtml(formatSeconds(song.currentEndSeconds) || '—')}</td>
              <td><input class="tsp-time-input" data-tsp-index="${i}" data-tsp-field="start" aria-label="${i + 1}曲目の開始" value="${escapeHtml(formatSeconds(m.seconds ?? song.currentSeconds))}" placeholder="m:ss"></td>
              <td><input class="tsp-time-input" data-tsp-index="${i}" data-tsp-field="end" aria-label="${i + 1}曲目の終了" value="${escapeHtml(formatSeconds(m.endSeconds ?? song.currentEndSeconds))}" placeholder="m:ss"></td>
              <td>${warn ? '⚠️ 時刻が前後している' : escapeHtml(m.how || '未割当')}</td>
            </tr>`;
          }).join('')}
        </tbody>
      </table>`;

    const warnText = inversions.size ? `　⚠️ 時刻の逆転 ${inversions.size}件（コメントの誤記か照合ミスの可能性）` : '';
    status.textContent = `照合: ${matchedCount} / ${_tspSetlist.songs.length}曲${warnText}`;
    saveBtn.disabled = matchedCount === 0;
  } catch (err) {
    status.textContent = `⚠️ ${err.message}`;
    $('#tsp-preview-box').innerHTML = '';
  }
}

export async function savePastedTimestamps() {
  if (!_tspSetlist || !_tspMatched) return;
  const status = $('#tsp-status');
  const saveBtn = $('#tsp-save');
  const parseTime = (value) => {
    const text = value.trim().normalize('NFKC');
    if (!text) return null;
    if (!/^\d+:\d{2}(?::\d{2})?$/.test(text)) return NaN;
    const parts = text.split(':').map(Number);
    if (parts.slice(1).some((part) => part >= 60)) return NaN;
    return parts.reduce((total, part) => total * 60 + part, 0);
  };
  const items = [];
  for (let i = 0; i < _tspMatched.length; i++) {
    const field = (name) => document.querySelector(`[data-tsp-index="${i}"][data-tsp-field="${name}"]`);
    const start = parseTime(field('start')?.value || '');
    const end = parseTime(field('end')?.value || '');
    if (Number.isNaN(start) || Number.isNaN(end) || (end != null && (start == null || end < start))) {
      status.textContent = `⚠️ ${i + 1}曲目の開始・終了時刻を確認してください。`;
      return;
    }
    if (start != null) items.push({ songIndex: i, timeSeconds: start, endSeconds: end, note: _tspMatched[i].how || '管理画面' });
  }
  if (!items.length) { status.textContent = '保存する開始時刻がありません。'; return; }

  if (!confirm(`この歌枠の開始・終了時刻を ${items.length}件で置き換えます。よろしいですか？`)) return;

  saveBtn.disabled = true;
  status.textContent = '保存中…';
  try {
    const res = await adminApi('timestamps/bulk', {
      channelCode: _tspSetlist.stream.channelCode,
      streamIndex: _tspSetlist.stream.sourceIndex,
      items,
    });
    status.textContent = `✅ ${res.saved}件を保存しました。公開サイトへ反映するには「静的データ生成」を実行してください。`;
    await loadTimestampStreams();
  } catch (err) {
    status.textContent = `⚠️ ${err.message}`;
    saveBtn.disabled = false;
  }
}
