export function downloadCommentsJson(source, comments, complete, error) {
  const result = {
    source: { id: source.externalId, title: source.title, url: source.url },
    exportedAt: new Date().toISOString(),
    complete,
    error: error || null,
    count: comments.length,
    ...(source.platform === 'threads' ? { reportedTotal: source.commentCount ?? null } : {}),
    comments,
  };
  const blob = new Blob([JSON.stringify(result, null, 2)], { type: 'application/json;charset=utf-8' });
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = `${source.platform}-${source.externalId}-comments${complete ? '' : '-partial'}.json`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(link.href), 60000);
}
