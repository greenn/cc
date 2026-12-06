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

export async function* collectYouTubeCommentBatches(source) {
  const key = store.getSettings().youtubeApiKey?.trim();
  if (!key) throw new Error('Add a YouTube Data API key in Settings first.');

  const seenPages = new Set();
  let cursor = '';
  do {
    if (cursor && seenPages.has(cursor)) throw new Error('YouTube repeated a page token.');
    if (cursor) seenPages.add(cursor);
    const page = await request('commentThreads', { part: 'snippet', videoId: source.externalId, maxResults: 100, textFormat: 'plainText', order: 'time', pageToken: cursor }, key);
    const threads = (page.items || []).filter(thread => thread.snippet?.topLevelComment?.id);
    yield threads.map(({ snippet }) => ({
      item: snippet.topLevelComment,
      replyCount: Number(snippet.totalReplyCount || 0),
    }));

    for (const { snippet } of threads) {
      if (!(Number(snippet.totalReplyCount) > 0)) continue;
      let replyCursor = '';
      const replyPages = new Set();
      do {
        if (replyCursor && replyPages.has(replyCursor)) throw new Error('YouTube repeated a reply page token.');
        if (replyCursor) replyPages.add(replyCursor);
        const replies = await request('comments', { part: 'snippet', parentId: snippet.topLevelComment.id, maxResults: 100, textFormat: 'plainText', pageToken: replyCursor }, key);
        yield (replies.items || []).filter(item => item?.id).map(item => ({ item, replyCount: 0 }));
        replyCursor = replies.nextPageToken || '';
      } while (replyCursor);
    }
    cursor = page.nextPageToken || '';
  } while (cursor);
}

export async function exportYouTubeComments(source, onProgress) {
  const comments = [];
  const ids = new Set();
  try {
    for await (const batch of collectYouTubeCommentBatches(source)) {
      for (const { item } of batch) {
        if (ids.has(item.id)) continue;
        ids.add(item.id);
        const snippet = item.snippet || {};
        comments.push({ id: item.id, parentId: snippet.parentId || null, url: `https://www.youtube.com/watch?v=${encodeURIComponent(source.externalId)}&lc=${encodeURIComponent(item.id)}`, ...snippet });
        onProgress(comments.length);
      }
    }
    downloadCommentsJson(source, comments, true, '');
    return comments.length;
  } catch (error) {
    if (comments.length) downloadCommentsJson(source, comments, false, error.message || 'API error');
    throw new Error(`${error.message || 'Could not collect comments.'}${comments.length ? ` Partial JSON downloaded (${comments.length} comments).` : ''}`);
  }
}
