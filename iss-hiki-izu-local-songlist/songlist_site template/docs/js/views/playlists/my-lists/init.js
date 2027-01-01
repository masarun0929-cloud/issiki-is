/** マイリスト: 親ビューからの初期化 */
import { ctx } from './state.js';

export function initMyLists({ rerender }) {
  if (rerender) ctx.rerender = rerender;
}
