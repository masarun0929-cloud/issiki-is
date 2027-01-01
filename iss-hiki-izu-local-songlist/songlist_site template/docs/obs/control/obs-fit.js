/** 操作画面: OBS WebSocket でブラウザソースの大きさを自動で合わせる */
import * as Size from '../obs-size.js';

export function initObsFit({ $, getState, getDesigns, getSite, say, sizeOf }) {
  const renderObs = () => { $('obs-login').hidden = !!Size.saved(); $('obs-on').hidden = !Size.saved(); };

  async function fitObs(d, head = '', login = Size.saved()) {
    const tell = text => { say(text); $('obs-status').textContent = text; };
    tell(`${head}OBSの大きさを合わせています…`);
    try {
      const found = await Size.fitSource(login, getSite().viewUrl, d);
      tell(head + (found ? `OBSの大きさも合わせました（${sizeOf(d)}）` : 'OBSにセトリのソースが見つかりません。上の手順でURLを貼ってください'));
      return true;
    } catch (err) {
      tell(`${head}${err.message}。大きさは ${sizeOf(d)} です`);
      return false;
    }
  }

  const nowDesign = () => getDesigns().find(d => d.id === getState().design) || getDesigns()[0];

  async function connectObs(password) {
    if (!await fitObs(nowDesign(), '', { port: Number($('obs-port').value) || 4455, password })) return;
    Size.save({ port: Number($('obs-port').value) || 4455, password });
    $('obs-password').value = '';
    renderObs();
  }

  // OBSの「コピー」で写したパスワードを、そのまま受け取ってつなぐ
  $('obs-paste').onclick = async () => {
    const text = await navigator.clipboard?.readText().catch(() => null);
    const password = Size.asPassword(text || '');
    if (password) { connectObs(password); return; }
    $('obs-status').textContent = text == null ? '下の欄にパスワードを貼り付けてください（Ctrl+V）' : 'パスワードがコピーされていないようです。手順2の「コピー」を押してから、もう一度押してください';
    if (text == null) { $('obs-by-hand').open = true; $('obs-password').focus(); }
  };
  $('obs-password').onpaste = () => setTimeout(() => connectObs($('obs-password').value.trim()));
  $('obs-login').onsubmit = e => { e.preventDefault(); connectObs($('obs-password').value.trim()); };
  $('obs-fit').onclick = () => fitObs(nowDesign());
  $('obs-off').onclick = () => { Size.save(null); $('obs-status').textContent = ''; renderObs(); };
  renderObs();

  return { fitObs, renderObs, saved: Size.saved };
}
