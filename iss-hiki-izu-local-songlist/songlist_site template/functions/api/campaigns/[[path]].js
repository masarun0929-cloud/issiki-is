/**
 * 企画（投票・アンケート）API の入口。実処理は _lib/campaigns/ 配下にある。
 */
import { json, fail, cleanSlug, ensureSchema, findCampaign, phasesOf, questionsOf, publicCampaign } from '../_lib/campaigns/common.js';
import { submitEntry, myEntry, publicResults } from '../_lib/campaigns/entries.js';
import { listForAdmin, adminCampaign, saveCampaign, updatePhase, adminResults, adminCards, publicList } from '../_lib/campaigns/admin.js';

export async function onRequest(context) {
  const { request, env, params } = context;
  if (!env.DB) return json({ error: 'D1 binding DB is missing' }, 500);

  const path = Array.isArray(params.path) ? params.path.join('/') : (params.path || '');
  const url = new URL(request.url);

  try {
    if (request.method === 'GET' && !path) return json(await publicList(env));

    // 管理（配信者トークンか管理トークン）
    if (request.method === 'GET' && path === 'admin/list') return json(await listForAdmin(env, request));
    if (request.method === 'GET' && path === 'admin/get') {
      return json(await adminCampaign(env, request, cleanSlug(url.searchParams.get('slug'))));
    }
    if (request.method === 'POST' && path === 'admin/save') return json(await saveCampaign(env, request));
    if (request.method === 'POST' && path === 'admin/phase') return json(await updatePhase(env, request));
    if (request.method === 'GET' && path === 'admin/results') {
      return json(await adminResults(env, request, cleanSlug(url.searchParams.get('slug'))));
    }
    if (request.method === 'GET' && path === 'admin/cards') {
      return json(await adminCards(env, request, cleanSlug(url.searchParams.get('slug'))));
    }

    // 公開
    const parts = path.split('/');
    const slug = cleanSlug(parts[0]);
    if (slug) {
      const rest = parts.slice(1).join('/');
      if (request.method === 'GET' && !rest) {
        await ensureSchema(env);
        const campaign = await findCampaign(env, slug);
        if (campaign.status === 'draft') throw fail('企画が見つかりません', 404);
        const phases = await phasesOf(env, campaign.id);
        const questions = await questionsOf(env, campaign.id);
        return json(publicCampaign(campaign, phases, questions));
      }
      if (request.method === 'POST' && rest === 'entry') return json(await submitEntry(env, request, slug));
      if (request.method === 'GET' && rest === 'mine') return json(await myEntry(env, request, slug));
      if (request.method === 'GET' && rest === 'results') return json(await publicResults(env, slug));
    }

    return json({ error: 'Not found' }, 404);
  } catch (error) {
    return json({ error: error.message || 'Request failed' }, error.status || 500);
  }
}
