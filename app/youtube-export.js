import { downloadCommentsJson } from './comment-export.js';
import { store } from './store.js';

async function request(endpoint, params, key) {
  const url = new URL(`https://www.googleapis.com/youtube/v3/${endpoint}`);
  for (const [name, value] of Object.entries({ ...params, key })) {
    if (value) url.searchParams.set(name, String(value));
  }
  const response = await fetch(url);
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error?.message || `YouTube API error (${response.status})`);
  return data;
}

export async function exportYouTubeComments(source, onProgress) {
  const key = store.getSettings().youtubeApiKey?.trim();
  if (!key) throw new Error('Add a YouTube Data API key in Settings first.');
  const comments = [];
  const ids = new Set();
  const seenPages = new Set();
  let cursor = '';
  let count = 0;
  const add = (item, reply) => {
    if (!item?.id || ids.has(item.id)) return;
    ids.add(item.id);
    const snippet = item.snippet || {};
    comments.push({ id: item.id, parentId: reply ? (snippet.parentId || null) : null, url: `https://www.youtube.com/watch?v=${encodeURIComponent(source.externalId)}&lc=${encodeURIComponent(item.id)}`, ...snippet });
    count += 1;
    onProgress(count);
  };
  try {
    do {
      if (cursor && seenPages.has(cursor)) throw new Error('YouTube repeated a page token.');
      if (cursor) seenPages.add(cursor);
      const page = await request('commentThreads', { part: 'snippet', videoId: source.externalId, maxResults: 100, textFormat: 'plainText', order: 'time', pageToken: cursor }, key);
      for (const thread of page.items || []) {
        const top = thread.snippet?.topLevelComment;
        if (!top?.id) continue;
        add(top, false);
        if (Number(thread.snippet?.totalReplyCount || 0) > 0) {
          let replyCursor = '';
          const replyPages = new Set();
          do {
            if (replyCursor && replyPages.has(replyCursor)) throw new Error('YouTube repeated a reply page token.');
            if (replyCursor) replyPages.add(replyCursor);
            const replies = await request('comments', { part: 'snippet', parentId: top.id, maxResults: 100, textFormat: 'plainText', pageToken: replyCursor }, key);
            for (const reply of replies.items || []) add(reply, true);
            replyCursor = replies.nextPageToken || '';
          } while (replyCursor);
        }
      }
      cursor = page.nextPageToken || '';
    } while (cursor);
    downloadCommentsJson(source, comments, true, '');
    return count;
  } catch (error) {
    if (count) downloadCommentsJson(source, comments, false, error.message || 'API error');
    throw new Error(`${error.message || 'Could not collect comments.'}${count ? ` Partial JSON downloaded (${count} comments).` : ''}`);
  }
}
