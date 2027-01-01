/** セトリビルダー: 親ビューからの初期化 */
import { ctx } from './state.js';

export function initSetlistPlanner({ getCandidatePool, onItems }) {
  if (getCandidatePool) ctx.getCandidatePool = getCandidatePool;
  if (onItems) ctx.onItems = onItems;
}
