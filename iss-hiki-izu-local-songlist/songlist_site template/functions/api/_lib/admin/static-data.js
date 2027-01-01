/** 静的JSONの再生成（GitHub Actions を起動する） */
import { todayIso } from './common.js';

export async function triggerStaticDataWorkflow(env) {
  const token = env.GITHUB_ACTIONS_TOKEN || env.GITHUB_TOKEN;
  if (!token) throw new Error('GITHUB_ACTIONS_TOKEN is missing');
  const owner = env.GITHUB_OWNER || 'masarun0929-cloud';
  const repo = env.GITHUB_REPO || 'issiki-is';
  const workflow = env.GITHUB_STATIC_WORKFLOW || 'update-static-data.yml';
  const ref = env.GITHUB_STATIC_REF || 'main';
  const response = await fetch(`https://api.github.com/repos/${owner}/${repo}/actions/workflows/${workflow}/dispatches`, {
    method: 'POST',
    headers: {
      accept: 'application/vnd.github+json',
      authorization: `Bearer ${token}`,
      'content-type': 'application/json',
      'user-agent': 'isshiki-izu-songlist-admin',
      'x-github-api-version': '2022-11-28',
    },
    body: JSON.stringify({
      ref,
      inputs: {
        source: 'cloudflare-admin',
        requested_at: todayIso(),
      },
    }),
  });
  if (!response.ok) {
    const text = await response.text();
    throw new Error(`GitHub Actions dispatch failed: HTTP ${response.status} ${text}`);
  }
  return { ok: true, owner, repo, workflow, ref, requestedAt: todayIso() };
}
