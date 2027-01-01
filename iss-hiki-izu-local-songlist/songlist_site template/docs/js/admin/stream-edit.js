/** 管理画面: 歌枠の編集・削除 */
import { $ } from '../utils.js';
import { CHANNELS, DEFAULT_CHANNEL } from '../config.js';
import { escapeHtml, adminApi } from './common.js';

/* ─── 歌枠の編集・削除 ────────────────────────────────────────────────────── */

let _editStreamId = null;
let _editStreamMeta = null;   // 一覧から選んだ歌枠の情報
let _editSongLines = [];      // セトリ1行 = 「曲名 / アーティスト | キー | ジャンル」

/** 歌枠をプルダウンに並べる（タイムスタンプ反映と同じ選び方に揃える） */
export function _renderStreamOptions(streams) {
  const select = $('#edit-stream-select');
  if (!select) return;
  if (!streams.length) {
    select.innerHTML = '<option value="">歌枠がありません</option>';
    return;
  }
  select.innerHTML = ['<option value="">選択してください</option>']
    .concat(streams.map((s) => {
      const mark = s.timestampCount > 0 ? `✓${s.timestampCount}` : '未';
      return `<option value="${s.id}">[${mark}] #${s.sourceIndex} ${escapeHtml(s.streamedOn)} ${escapeHtml(String(s.title || `第${s.sourceIndex}枠`).slice(0, 40))}（${s.songCount}曲）</option>`;
    }))
    .join('');
}

/** セトリを行単位で描画する。並び替え・削除・追加はこの配列を書き換えて再描画する */
export function _renderSetlistRows() {
  const wrap = $('#edit-setlist-wrap');
  if (!wrap) return;
  if (!_editSongLines.length) {
    wrap.innerHTML = '<p class="admin-note">曲がありません。「曲を追加」から追加してください。</p>';
    return;
  }
  wrap.innerHTML = `
    <div class="admin-table-wrap">
      <table class="admin-table setlist-edit-table">
        <thead><tr><th style="width:3em">#</th><th>曲名 / アーティスト</th><th style="width:9em">並び替え</th><th style="width:4em"></th></tr></thead>
        <tbody>
          ${_editSongLines.map((line, i) => `
            <tr>
              <td>${i + 1}</td>
              <td><input class="text-input" data-song-line="${i}" type="text" value="${escapeHtml(line)}" style="width:100%"></td>
              <td>
                <button class="btn ghost" data-song-up="${i}" type="button" ${i === 0 ? 'disabled' : ''} title="上へ" style="padding:2px 8px">↑</button>
                <button class="btn ghost" data-song-down="${i}" type="button" ${i === _editSongLines.length - 1 ? 'disabled' : ''} title="下へ" style="padding:2px 8px">↓</button>
              </td>
              <td><button class="btn ghost" data-song-del="${i}" type="button" title="この曲を削除" style="padding:2px 8px">×</button></td>
            </tr>`).join('')}
        </tbody>
      </table>
    </div>`;

  wrap.querySelectorAll('[data-song-line]').forEach((input) => {
    input.addEventListener('input', () => { _editSongLines[Number(input.dataset.songLine)] = input.value; });
  });
  wrap.querySelectorAll('[data-song-up]').forEach((btn) => {
    btn.addEventListener('click', () => _moveSong(Number(btn.dataset.songUp), -1));
  });
  wrap.querySelectorAll('[data-song-down]').forEach((btn) => {
    btn.addEventListener('click', () => _moveSong(Number(btn.dataset.songDown), 1));
  });
  wrap.querySelectorAll('[data-song-del]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const i = Number(btn.dataset.songDel);
      _editSongLines.splice(i, 1);
      _renderSetlistRows();
      $('#setlist-status').textContent = '削除しました（「セトリを保存」で確定します）';
    });
  });
}

export function _moveSong(index, delta) {
  const next = index + delta;
  if (next < 0 || next >= _editSongLines.length) return;
  const [row] = _editSongLines.splice(index, 1);
  _editSongLines.splice(next, 0, row);
  _renderSetlistRows();
  $('#setlist-status').textContent = '並び替えました（「セトリを保存」で確定します）';
}

export async function _loadStreamForEdit(streamId) {
  $('#stream-edit-status').textContent = '読み込み中…';
  try {
    const data = await adminApi(`streams/${streamId}/songs`);
    const s = data.stream;
    _editStreamId = streamId;
    _editStreamMeta = s;
    _editSongLines = String(data.songsText || '').split(/\r?\n/).filter((line) => line.trim());

    $('#edit-streamed-on').value = s.streamedOn || '';
    $('#edit-source-index').value = s.sourceIndex != null ? s.sourceIndex : '';
    $('#edit-stream-title').value = s.title || '';
    $('#edit-stream-url').value = s.url || '';
    $('#stream-edit-heading').textContent = `#${s.sourceIndex} ${s.streamedOn} ${s.title || ''}`;
    $('#stream-edit-form').style.display = '';
    $('#stream-edit-badge').textContent = `編集中: #${s.sourceIndex}`;
    $('#stream-info-status').textContent = '';
    $('#setlist-status').textContent = '';
    $('#stream-edit-status').textContent = '';
    _renderSetlistRows();
    $('#stream-edit-form').scrollIntoView({ behavior: 'smooth', block: 'start' });
  } catch (err) {
    $('#stream-edit-status').textContent = `エラー: ${err.message || err}`;
  }
}

export async function _reloadStreamList() {
  const channelCode = $('#edit-channel').value;
  $('#stream-edit-status').textContent = '読み込み中…';
  try {
    const data = await adminApi(`streams?channel=${encodeURIComponent(channelCode)}&limit=300`);
    _renderStreamOptions(data.streams || []);
    $('#stream-edit-status').textContent = `${(data.streams || []).length}件`;
  } catch (err) {
    $('#stream-edit-status').textContent = `エラー: ${err.message || err}`;
  }
}

export function initStreamEdit() {
  const editChannel = $('#edit-channel');
  if (!editChannel) return;
  const channels = Object.values(CHANNELS);
  editChannel.innerHTML = channels
    .map((ch) => `<option value="${escapeHtml(ch.id)}">${escapeHtml(ch.label)}</option>`)
    .join('');
  editChannel.value = CHANNELS[DEFAULT_CHANNEL] ? DEFAULT_CHANNEL : channels[0]?.id || '';

  const resetForm = () => {
    _editStreamId = null;
    _editStreamMeta = null;
    _editSongLines = [];
    $('#stream-edit-form').style.display = 'none';
    $('#stream-edit-badge').textContent = '選択中なし';
    // 削除後などに選択が残ったままにならないようプルダウンも戻す
    const select = $('#edit-stream-select');
    if (select) select.value = '';
  };

  editChannel.addEventListener('change', () => { resetForm(); _reloadStreamList(); });
  $('#load-streams-btn')?.addEventListener('click', () => { resetForm(); _reloadStreamList(); });

  // プルダウンで選んだらそのまま編集フォームを開く
  $('#edit-stream-select')?.addEventListener('change', (e) => {
    const id = Number(e.target.value);
    if (!id) { resetForm(); return; }
    _loadStreamForEdit(id);
  });

  // 起動時に一覧を読み込んでおく（ボタンを押さなくても選べるように）
  _reloadStreamList();

  // 歌枠情報（配信日・タイトル・URL・枠番号）
  $('#save-stream-info-btn')?.addEventListener('click', async () => {
    if (!_editStreamId) return;
    if (!confirm('歌枠情報を更新します。よろしいですか？')) return;
    $('#stream-info-status').textContent = '保存中…';
    try {
      const res = await adminApi(`streams/${_editStreamId}`, {
        title: $('#edit-stream-title').value,
        url: $('#edit-stream-url').value,
        streamedOn: $('#edit-streamed-on').value,
        sourceIndex: $('#edit-source-index').value || null,
      });
      const moved = res.movedTimestamps ? '（開始時刻の紐付けも移動しました）' : '';
      $('#stream-info-status').textContent = `保存しました${moved}。公開サイトへ反映するには「静的データ生成」を実行してください。`;
      await _reloadStreamList();
    } catch (err) {
      $('#stream-info-status').textContent = `エラー: ${err.message || err}`;
    }
  });

  // セトリの行操作
  $('#add-song-row-btn')?.addEventListener('click', () => {
    if (!_editStreamId) return;
    _editSongLines.push('');
    _renderSetlistRows();
    const inputs = document.querySelectorAll('[data-song-line]');
    inputs[inputs.length - 1]?.focus();
  });

  $('#preview-edit-stream-btn')?.addEventListener('click', async () => {
    if (!_editStreamId) return;
    $('#setlist-status').textContent = '確認中…';
    try {
      const data = await adminApi('preview-stream', { songsText: _editSongLines.join('\n') });
      $('#edit-preview-box').innerHTML = `
        <div class="admin-table-wrap">
          <table class="admin-table">
            <thead><tr><th>#</th><th>曲名</th><th>アーティスト</th><th>キー</th><th>ジャンル</th><th>照合</th></tr></thead>
            <tbody>
              ${data.songs.map((row, i) => `
                <tr>
                  <td>${i + 1}</td>
                  <td>${escapeHtml(row.title)}</td>
                  <td>${escapeHtml(row.artist || '')}</td>
                  <td>${escapeHtml(row.displayKey || '')}</td>
                  <td>${escapeHtml(row.genre || '')}</td>
                  <td>${escapeHtml(row.match)}</td>
                </tr>`).join('')}
            </tbody>
          </table>
        </div>`;
      $('#setlist-status').textContent = `${data.songs.length}曲を確認しました。`;
    } catch (err) {
      $('#setlist-status').textContent = `エラー: ${err.message || err}`;
    }
  });

  $('#save-setlist-btn')?.addEventListener('click', async () => {
    if (!_editStreamId) return;
    const lines = _editSongLines.map((line) => line.trim()).filter(Boolean);
    if (!lines.length) { $('#setlist-status').textContent = '曲がありません'; return; }
    if (!confirm(`このセトリ（${lines.length}曲）に置き換えます。\nこの歌枠の曲ごとの開始時刻は曲順が変わるため一度破棄されます。よろしいですか？`)) return;
    $('#setlist-status').textContent = '保存中…';
    try {
      const data = await adminApi(`streams/${_editStreamId}/setlist`, { songsText: lines.join('\n') });
      const dropped = data.droppedTimestamps ? `　開始時刻 ${data.droppedTimestamps}件を破棄しました（必要なら再度貼り付けてください）。` : '';
      $('#setlist-status').textContent = `${data.songCount}曲で保存しました。${dropped}公開サイトへ反映するには「静的データ生成」を実行してください。`;
      _editSongLines = lines;
      _renderSetlistRows();
      await _reloadStreamList();
    } catch (err) {
      $('#setlist-status').textContent = `エラー: ${err.message || err}`;
    }
  });

  // 歌枠そのものの削除
  $('#delete-stream-btn')?.addEventListener('click', async () => {
    if (!_editStreamId || !_editStreamMeta) return;
    const label = `#${_editStreamMeta.sourceIndex} ${_editStreamMeta.streamedOn} ${_editStreamMeta.title || ''}`;
    if (!confirm(`この歌枠を削除します。元に戻せません。\n\n${label}\n\n歌唱回数の集計と、この枠の開始時刻も一緒に取り消されます。よろしいですか？`)) return;
    if (!confirm('本当に削除しますか？')) return;
    $('#stream-info-status').textContent = '削除中…';
    try {
      const res = await adminApi(`streams/${_editStreamId}/delete`, {});
      resetForm();
      $('#stream-edit-status').textContent = `削除しました（${res.removedSongs}曲）。公開サイトへ反映するには「静的データ生成」を実行してください。`;
      await _reloadStreamList();
    } catch (err) {
      $('#stream-info-status').textContent = `エラー: ${err.message || err}`;
    }
  });
}
