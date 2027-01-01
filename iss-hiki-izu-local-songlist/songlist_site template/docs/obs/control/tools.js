/** 操作画面: 曲のまとめ追加・コピー */
import * as S from '../setlist.js';

export function initTools({ $, getState, getSite, update, say, makeItem }) {
  $('import').onclick = () => {
    const list = S.parseImport($('import-text').value);
    if (!list.length) { say('読み込める曲がありませんでした'); return; }
    update(S.ops.add(list.map(makeItem), Date.now()));
    $('import-text').value = '';
    say(`${list.length}曲を追加しました`);
  };

  async function copyFrom(field) {
    field.select();
    const ok = await navigator.clipboard?.writeText(field.value).then(() => true, () => false) || document.execCommand('copy');
    say(ok ? 'コピーしました' : 'コピーできませんでした。選択された文字をCtrl+Cでコピーしてください');
    return ok;
  }
  $('copy-url').onclick = () => copyFrom($('view-url'));
  $('copy').onclick = async () => {
    $('log').value = S.formatLog(getState(), getState().stamp ? getSite().info.started : null);
    $('log').hidden = false;   // 見えていない欄からはコピーできない
    $('log').hidden = await copyFrom($('log'));
  };
}
