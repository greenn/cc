import { helperRequest, checkHelper } from '../helper-client.js';

export function parseThreadsPost(value) {
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' || url.username || url.password || url.port ||
        !['threads.com','www.threads.com','threads.net','www.threads.net'].includes(url.hostname)) return null;
    const match = url.pathname.match(/^\/@([A-Za-z0-9._]+)\/post\/([A-Za-z0-9_-]+)\/?$/);
    if (!match) return null;
    return { username: match[1], postCode: match[2], url: 'https://www.threads.com/@' + match[1] + '/post/' + match[2] };
  } catch { return null; }
}

export const threadsAdapter = {
  id: 'threads',
  label: 'Threads',
  canHandle: value => Boolean(parseThreadsPost(value)),
  async getPost(value) {
    const target = parseThreadsPost(value);
    if (!target) throw new Error('Unsupported Threads post URL.');
    const now = new Date().toISOString();
    return { id: 'threads:' + target.postCode, platform: 'threads', externalId: target.postCode,
      url: target.url, title: 'Threads post ' + target.postCode, author: '@' + target.username,
      thumbnail: '', publishedAt: null, commentCount: null, loadedCount: 0, nextCursor: null,
      hasMore: false, integrationStatus: 'helper-pending', lastVisibleCommentId: null,
      lastOpenedAt: null, addedAt: now, updatedAt: now };
  },
  async getComments(source, _cursor, _limit, _settings, { loadAll = false } = {}) {
    let helper;
    try { helper=await checkHelper(); }
    catch { throw new Error('CC Browser Helper not connected. Reload the extension and CC page.'); }
    if (!helper?.capabilities?.includes('threads-json')) throw new Error('Update CC Browser Helper to 0.3.20 or newer. Detected: '+(helper?.version || 'unknown'));
    const result = await helperRequest('threads.collect', {
      url: source.url, sourceId: source.id, postCode: source.externalId, loadAll,
    }, 180000);
    if (!result?.rootFound) throw new Error('Threads post not recognized. Check access and update Browser Helper.');
    return { comments: Array.isArray(result.comments) ? result.comments : [], nextCursor: null,
      hasMore: false, totalResults: result.expectedCount ?? null, title: result.title || '', author: result.author || '',
      incomplete: true, diagnostics: result.diagnostics || null };
  },
};
