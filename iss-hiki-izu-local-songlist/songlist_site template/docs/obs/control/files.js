/** 操作画面: 自分のデザイン（HTML）と画像の取り込み */
import { parsePack as parsePackFile } from '../pack.js';

export function initFiles({ $, getState, getSite, set, say, preview, fileOf, parsePack = parsePackFile }) {
  $('pack').onchange = async e => {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    try {
      if (file.size > 8e6) throw new Error('ファイルが大きすぎます（8MBまで）');
      const html = await file.text();
      const { name, width, height } = parsePack(html);
      // 中身から id を作る。直したファイルは別の id になるので、同じ名前の古い方と入れ替える
      const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(html)));
      const id = `my:${[...hash].slice(0, 8).map(b => b.toString(16).padStart(2, '0')).join('')}`;
      const state = getState();
      const site = getSite();
      const old = state.packs.filter(p => p.name === name && p.id !== id);
      say('取り込んでいます…');
      await site.saveFile(fileOf(id), html);
      await set({ packs: [...state.packs.filter(p => p.name !== name), { id, name, width, height }], design: id, color: '', alpha: null });
      old.forEach(p => site.removeFile(fileOf(p.id)));
      preview(id);
      say(`「${name}」を取り込みました`);
    } catch (err) { say(`取り込めませんでした：${err.message}`); }
  };

  $('image').onchange = async e => {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    try {
      // 大きな写真のままだと表示が重くなるので、必要な大きさに縮めて保存する
      const src = await createImageBitmap(file);
      const scale = Math.min(1, 960 / Math.max(src.width, src.height));
      const canvas = new OffscreenCanvas(Math.max(1, Math.round(src.width * scale)), Math.max(1, Math.round(src.height * scale)));
      canvas.getContext('2d').drawImage(src, 0, 0, canvas.width, canvas.height);
      const blob = await canvas.convertToBlob({ type: 'image/webp', quality: .85 });
      const text = await new Promise((ok, ng) => { const rd = new FileReader(); rd.onload = () => ok(rd.result); rd.onerror = ng; rd.readAsDataURL(blob); });
      say('画像を送っています…');
      const state = getState();
      const site = getSite();
      const imageId = Date.now(), old = state.imageId;
      await site.saveFile(`image-${imageId}`, text);
      await set({ imageId });
      if (old) site.removeFile(`image-${old}`);
      say('画像を入れました');
    } catch (_) { say('この画像は使えませんでした'); }
  };

  $('image-clear').onclick = async () => {
    const old = getState().imageId;
    if (!old) return;
    await set({ imageId: 0 });
    getSite().removeFile(`image-${old}`);
  };
}
