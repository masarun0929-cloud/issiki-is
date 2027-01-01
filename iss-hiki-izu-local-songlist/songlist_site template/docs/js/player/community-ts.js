import { $, escapeHtml } from '../utils.js';
import { icon } from '../icons.js';
import { _matchSongIdx, _parseTs, _parseTsCommentLine } from './timestamps/parser.js';
import { SITE } from '../config.js';
import { fetchCommunityTimestamps, submitCommunityTimestamp } from './timestamps/repository.js';
import { ctx } from './state.js';
import { _fmtTs } from './helpers.js';

export function _svTsKey(stream) {
  return `${SITE.storagePrefix}-ts-${stream.channel || ''}-${stream.index || ''}`;
}

export function _svLoadTs(stream) {
  try { return JSON.parse(localStorage.getItem(_svTsKey(stream)) || 'null') || {}; }
  catch (_) { return {}; }
}

export function _svSaveTs(stream, ts) {
  try { localStorage.setItem(_svTsKey(stream), JSON.stringify(ts)); }
  catch (_) { /* quota */ }
}


export function _svSongRow(song, i, ts, currentIdx) {
  const isCurrent = i === currentIdx;
  const time = ts[i];                          // 自分のメモ（localStorage）
  // 承認済み。API 応答を待つ間も出せるよう、streams.json の t を初期値に使う
  const ctsItems = ctx.communityTs[i]
    || (song.t != null ? [{ timeSeconds: song.t, note: null }] : []);
  const primary = ctsItems[0] || null;

  let leadBadge;
  if (primary) {
    leadBadge = `<button class="sv-cts-main" data-idx="${i}" data-action="cts-seek" data-cts-seconds="${primary.timeSeconds}" title="この曲の頭（${escapeHtml(_fmtTs(primary.timeSeconds))}）へ移動">${escapeHtml(_fmtTs(primary.timeSeconds))}</button>`;
  } else if (time != null) {
    leadBadge = `<button class="sv-ts-badge" data-idx="${i}" data-action="seek" title="自分のメモ（${escapeHtml(_fmtTs(time))}）へ移動">${escapeHtml(_fmtTs(time))}</button>`;
  } else {
    leadBadge = '<span class="sv-cts-main is-empty" aria-hidden="true">–</span>';
  }

  const memoChip = (primary && time != null)
    ? `<button class="sv-ts-badge is-memo" data-idx="${i}" data-action="seek" title="自分のメモ（${escapeHtml(_fmtTs(time))}）へ移動">${escapeHtml(_fmtTs(time))}</button>`
    : '';
  const delBtn = time != null
    ? `<button class="sv-ts-del" data-idx="${i}" data-action="del-ts" aria-label="自分のメモを削除">${icon('close')}</button>`
    : '';

  // 2件目以降は予備扱い。通常は無いので、あるときだけ2行目を出す
  const extras = ctsItems.slice(1).map(ct =>
    `<button class="sv-cts-badge" data-idx="${i}" data-action="cts-seek" data-cts-seconds="${ct.timeSeconds}" title="別候補: ${escapeHtml(_fmtTs(ct.timeSeconds))}">${escapeHtml(_fmtTs(ct.timeSeconds))}</button>`
  ).join('');
  const extraRow = extras ? `<div class="sv-cts-row">${extras}</div>` : '';

  return `<div class="sv-song${isCurrent ? ' is-current' : ''}" data-idx="${i}">
    <span class="sv-song-num">${i + 1}</span>
    <div class="sv-song-lead">${leadBadge}</div>
    <div class="sv-song-info">
      <span class="sv-song-title" title="${escapeHtml(song.title)}">${escapeHtml(song.title)}</span>
      <span class="sv-song-artist" title="${escapeHtml(song.artist)}">${escapeHtml(song.artist)}</span>
    </div>
    <div class="sv-song-actions">${memoChip}${delBtn}<button class="sv-ts-set" data-idx="${i}" data-action="set-ts" title="現在の再生時刻を自分用にメモする">${icon('time')}</button></div>
    ${extraRow}
  </div>`;
}

/**
 * 特定の配信枠の承認済みコミュニティタイムスタンプを取得し ctx.communityTs に格納する。
 * 取得後に sv-setlist を再描画する。
 *
 * @param {object} stream
 */
export async function _svLoadCommunityTs(stream) {
  ctx.communityTs = {};
  if (!stream?.channel || stream?.index == null) return;
  const cacheKey = `${stream.channel}:${stream.index}`;
  if (ctx.communityTsCache.has(cacheKey)) {
    ctx.communityTs = ctx.communityTsCache.get(cacheKey) || {};
    const el = $('#stream-viewer');
    if (!el || el._currentStream !== stream) return;
    const setlistEl = $('#sv-setlist');
    if (setlistEl) _svRefreshSetlist(setlistEl, stream.songs, _svLoadTs(stream), ctx.curSongIdx);
    _svUpdateBulkBtn(stream);
    return;
  }
  try {
    const items = await fetchCommunityTimestamps(stream.channel, stream.index);
    if (!items) return;
    for (const item of items) {
      if (!ctx.communityTs[item.songIndex]) ctx.communityTs[item.songIndex] = [];
      ctx.communityTs[item.songIndex].push({ timeSeconds: item.timeSeconds, note: item.note ?? null });
    }
    ctx.communityTsCache.set(cacheKey, ctx.communityTs);
  } catch (_) { /* ネットワークエラーは無視 */ }
  // 再描画（stream-viewer が同じ配信のままの場合のみ）
  const el = $('#stream-viewer');
  if (!el || el._currentStream !== stream) return;
  const setlistEl = $('#sv-setlist');
  if (setlistEl) _svRefreshSetlist(setlistEl, stream.songs, _svLoadTs(stream), ctx.curSongIdx);
  _svUpdateBulkBtn(stream);
}

/**
 * コミュニティタイムスタンプを提案するモーダルを表示する。
 *
 * @param {object} stream
 * @param {number} songIdx
 * @param {string} songTitle
 */
export function _svShowProposeModal(stream, songIdx, songTitle) {
  // 既存モーダルがあれば除去
  $('#sv-cts-modal')?.remove();

  const currentTime = ctx.player?.getCurrentTime?.() ?? 0;
  const defaultTime = _fmtTs(Math.floor(currentTime));

  const modal = document.createElement('div');
  modal.id = 'sv-cts-modal';
  modal.className = 'sv-cts-modal-overlay';
  modal.innerHTML = `
    <div class="sv-cts-modal-box" role="dialog" aria-modal="true" aria-label="タイムスタンプを提案">
      <div class="sv-cts-modal-head">
        <span class="sv-cts-modal-title">タイムスタンプを提案</span>
        <button class="sv-cts-modal-close" type="button" aria-label="閉じる">${icon('close')}</button>
      </div>
      <p class="sv-cts-modal-song">${escapeHtml(songTitle)}</p>
      <label class="sv-cts-modal-label">
        タイムスタンプ（MM:SS または H:MM:SS）
        <input class="sv-cts-modal-input" id="sv-cts-ts-input" type="text" value="${escapeHtml(defaultTime)}" placeholder="0:00" autocomplete="off">
      </label>
      <label class="sv-cts-modal-label">
        コメント（任意・200文字以内）
        <input class="sv-cts-modal-input" id="sv-cts-note-input" type="text" maxlength="200" placeholder="">
      </label>
      <p class="sv-cts-modal-hint">提案は管理者の審査後に公開されます。</p>
      <div class="sv-cts-modal-btns">
        <button class="sv-cts-modal-submit" id="sv-cts-submit" type="button">提案する</button>
        <button class="sv-cts-modal-cancel" type="button">キャンセル</button>
      </div>
      <p class="sv-cts-modal-status" id="sv-cts-status" hidden></p>
    </div>
  `;
  document.body.appendChild(modal);

  const close = () => modal.remove();
  modal.querySelector('.sv-cts-modal-close').addEventListener('click', close);
  modal.querySelector('.sv-cts-modal-cancel').addEventListener('click', close);
  modal.addEventListener('click', e => { if (e.target === modal) close(); });

  modal.querySelector('#sv-cts-submit').addEventListener('click', async () => {
    const tsStr = modal.querySelector('#sv-cts-ts-input').value.trim();
    const note  = modal.querySelector('#sv-cts-note-input').value.trim() || null;
    const parsedSec = _parseTs(tsStr);
    const statusEl = modal.querySelector('#sv-cts-status');
    if (parsedSec === null) {
      statusEl.textContent = 'タイムスタンプの形式が正しくありません（例: 1:23 または 1:23:45）';
      statusEl.className = 'sv-cts-modal-status error';
      statusEl.hidden = false;
      return;
    }
    const submitBtn = modal.querySelector('#sv-cts-submit');
    submitBtn.disabled = true;
    submitBtn.textContent = '送信中…';
    try {
      const res = await submitCommunityTimestamp(stream.channel, stream.index, {
        songIndex: songIdx,
        timeSeconds: parsedSec,
        submitterNote: note,
      });
      if (res.ok) {
        statusEl.textContent = '提案を送信しました！審査後に公開されます。';
        statusEl.className = 'sv-cts-modal-status success';
        statusEl.hidden = false;
        submitBtn.hidden = true;
        modal.querySelector('.sv-cts-modal-cancel').textContent = '閉じる';
      } else {
        statusEl.textContent = `送信に失敗しました: ${res.error}`;
        statusEl.className = 'sv-cts-modal-status error';
        statusEl.hidden = false;
        submitBtn.disabled = false;
        submitBtn.textContent = '提案する';
      }
    } catch (err) {
      statusEl.textContent = `送信に失敗しました: ${err.message}`;
      statusEl.className = 'sv-cts-modal-status error';
      statusEl.hidden = false;
      submitBtn.disabled = false;
      submitBtn.textContent = '提案する';
    }
  });

  // フォーカス
  setTimeout(() => modal.querySelector('#sv-cts-ts-input')?.focus(), 50);
  document.addEventListener('keydown', function onEsc(e) {
    if (e.key === 'Escape') { close(); document.removeEventListener('keydown', onEsc); }
  });
}
export function _svUpdateBulkBtn(stream) {
  const btn = $('#sv-cts-bulk-btn');
  if (!btn || !stream?.songs?.length) return;
  const registeredCount = Object.keys(ctx.communityTs).length;
  const allRegistered   = registeredCount >= stream.songs.length;
  btn.textContent = allRegistered ? '修正申請' : 'セトリ登録';
  btn.hidden = false;
}

/** 全曲まとめてタイムスタンプを申請するモーダルを表示する */
export function _svShowBulkProposeModal(stream) {
  $('#sv-bulk-modal')?.remove();

  const localTs = _svLoadTs(stream); // 一括入力で保存済みのタイムスタンプ
  const registeredCount = Object.keys(ctx.communityTs).length;
  const allRegistered   = registeredCount >= stream.songs.length;
  const isRevise = allRegistered;

  const rows = stream.songs.map((song, idx) => {
    const localVal = localTs[idx] != null ? _fmtTs(localTs[idx]) : '';
    const communityVal = ctx.communityTs[idx]?.[0]?.timeSeconds != null
      ? _fmtTs(ctx.communityTs[idx][0].timeSeconds) : '';
    const prefill = localVal || communityVal;
    return `
      <div class="sv-bulk-row" data-idx="${idx}">
        <span class="sv-bulk-num">${idx + 1}</span>
        <span class="sv-bulk-title" title="${escapeHtml(song.title)}">${escapeHtml(song.title)}</span>
        <input class="sv-bulk-ts-input" type="text" value="${escapeHtml(prefill)}"
          placeholder="0:00" autocomplete="off" data-bulk-ts-idx="${idx}">
        <button class="sv-bulk-ts-now" type="button" title="現在時刻を入力" data-bulk-now="${idx}">${icon('time')}</button>
      </div>`;
  }).join('');

  const modal = document.createElement('div');
  modal.id = 'sv-bulk-modal';
  modal.className = 'sv-cts-modal-overlay';
  modal.innerHTML = `
    <div class="sv-cts-modal-box sv-bulk-modal-box" role="dialog" aria-modal="true"
      aria-label="${isRevise ? '修正申請' : 'セトリ登録'}">
      <div class="sv-cts-modal-head">
        <span class="sv-cts-modal-title">${isRevise ? '修正申請' : 'セトリ登録'}</span>
        <button class="sv-cts-modal-close" type="button" aria-label="閉じる">${icon('close')}</button>
      </div>
      <details class="sv-paste-area">
        <summary class="sv-paste-summary">配信コメントから一括入力</summary>
        <textarea class="sv-paste-textarea" placeholder="配信のタイムスタンプコメントを貼り付け&#10;例: 23:16　微かなカオリ / Perfume　27:58"></textarea>
        <div class="sv-paste-btns">
          <button class="sv-paste-apply btn ghost" type="button">解析して入力</button>
          <span class="sv-paste-result" hidden></span>
        </div>
      </details>
      <p class="sv-bulk-hint">タイムスタンプを入力して一括申請できます。空欄の曲はスキップされます。</p>
      <div class="sv-bulk-rows">${rows}</div>
      <label class="sv-cts-modal-label" style="margin-top:10px">
        共通コメント（任意・200文字以内）
        <input class="sv-cts-modal-input" id="sv-bulk-note" type="text" maxlength="200" placeholder="">
      </label>
      <p class="sv-cts-modal-hint">提案は管理者の審査後に公開されます。</p>
      <div class="sv-cts-modal-btns">
        <button class="sv-cts-modal-submit" id="sv-bulk-submit" type="button">一括申請する</button>
        <button class="sv-cts-modal-cancel" type="button">キャンセル</button>
      </div>
      <p class="sv-cts-modal-status" id="sv-bulk-status" hidden></p>
    </div>
  `;
  document.body.appendChild(modal);

  const close = () => modal.remove();
  modal.querySelector('.sv-cts-modal-close').addEventListener('click', close);
  modal.querySelector('.sv-cts-modal-cancel').addEventListener('click', close);
  modal.addEventListener('click', e => { if (e.target === modal) close(); });

  // 配信コメント貼り付け → タイムスタンプ一括入力
  modal.querySelector('.sv-paste-apply').addEventListener('click', () => {
    const text = modal.querySelector('.sv-paste-textarea')?.value || '';
    const lines = text.split('\n').map(l => l.trim()).filter(Boolean);
    let matched = 0;
    for (const line of lines) {
      const parsed = _parseTsCommentLine(line);
      if (!parsed) continue;
      const idx = _matchSongIdx(parsed.title, parsed.artist, stream.songs);
      if (idx >= 0) {
        const input = modal.querySelector(`[data-bulk-ts-idx="${idx}"]`);
        if (input) { input.value = parsed.start; matched++; }
      }
    }
    const result = modal.querySelector('.sv-paste-result');
    if (result) {
      result.textContent = matched > 0
        ? `${lines.length}行を解析 → ${matched}曲に入力しました`
        : '一致する曲が見つかりませんでした';
      result.hidden = false;
    }
  });

  // ⏱ ボタン：現在時刻を入力欄にセット
  modal.querySelector('.sv-bulk-rows').addEventListener('click', e => {
    const btn = e.target.closest('[data-bulk-now]');
    if (!btn) return;
    const idx = parseInt(btn.dataset.bulkNow, 10);
    const time = ctx.player?.getCurrentTime?.();
    if (time != null) {
      const input = modal.querySelector(`[data-bulk-ts-idx="${idx}"]`);
      if (input) input.value = _fmtTs(Math.floor(time));
    }
  });

  modal.querySelector('#sv-bulk-submit').addEventListener('click', async () => {
    const note = modal.querySelector('#sv-bulk-note').value.trim() || null;
    const statusEl = modal.querySelector('#sv-bulk-status');
    const submitBtn = modal.querySelector('#sv-bulk-submit');

    // 入力値を収集
    const entries = [];
    modal.querySelectorAll('[data-bulk-ts-idx]').forEach(input => {
      const idx = parseInt(input.dataset.bulkTsIdx, 10);
      const sec = _parseTs(input.value.trim());
      if (sec !== null) entries.push({ songIndex: idx, timeSeconds: sec });
    });

    if (!entries.length) {
      statusEl.textContent = 'タイムスタンプが1つも入力されていません';
      statusEl.className = 'sv-cts-modal-status error';
      statusEl.hidden = false;
      return;
    }

    submitBtn.disabled = true;
    submitBtn.textContent = `申請中… (0/${entries.length})`;
    statusEl.hidden = true;

    let succeeded = 0;
    let failed = 0;
    await Promise.all(entries.map(async entry => {
      try {
        const res = await submitCommunityTimestamp(stream.channel, stream.index, {
          songIndex: entry.songIndex,
          timeSeconds: entry.timeSeconds,
          submitterNote: note,
        });
        if (res.ok) succeeded++; else failed++;
      } catch (_) { failed++; }
      submitBtn.textContent = `申請中… (${succeeded + failed}/${entries.length})`;
    }));

    if (failed === 0) {
      statusEl.textContent = `${succeeded}曲分のタイムスタンプを申請しました！審査後に公開されます。`;
      statusEl.className = 'sv-cts-modal-status success';
      submitBtn.hidden = true;
      modal.querySelector('.sv-cts-modal-cancel').textContent = '閉じる';
    } else {
      statusEl.textContent = `${succeeded}件成功 / ${failed}件失敗。失敗分を再試行してください。`;
      statusEl.className = 'sv-cts-modal-status error';
      submitBtn.disabled = false;
      submitBtn.textContent = '一括申請する';
    }
    statusEl.hidden = false;
  });

  document.addEventListener('keydown', function onEsc(e) {
    if (e.key === 'Escape') { close(); document.removeEventListener('keydown', onEsc); }
  });
}
export function _svRefreshSetlist(setlistEl, songs, ts, currentIdx) {
  setlistEl.innerHTML = songs.map((s, i) => _svSongRow(s, i, ts, currentIdx)).join('');
}
