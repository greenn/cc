(() => {
  if (window.__CC_THREADS_COLLECTOR__) return;
  window.__CC_THREADS_COLLECTOR__ = true;
  let collecting = false;
  const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
  const cardSelector = '[data-pressable-container="true"]';
  const hosts = new Set(['threads.com','www.threads.com','threads.net','www.threads.net']);
  function postLink(value) {
    try {
      if (!value) return null;
      const u = new URL(value, location.href);
      if (u.protocol !== 'https:' || !hosts.has(u.hostname)) return null;
      const m = u.pathname.match(/^\/@([A-Za-z0-9._]+)\/post\/([A-Za-z0-9_-]+)\/?$/);
      return m ? { username: m[1], code: m[2], url: 'https://www.threads.com/@' + m[1] + '/post/' + m[2] } : null;
    } catch { return null; }
  }
  function own(card, selector) {
    return [...card.querySelectorAll(selector)].filter(n => n.closest(cardSelector) === card);
  }
  function parseCard(card) {
    // A real timestamp/permalink pair is required; quote cards and ambiguous cards are skipped.
    const links = own(card, 'a[href]').filter(a => a.querySelector('time')).map(a => ({a, post: postLink(a.getAttribute('href'))})).filter(x => x.post);
    const codes = new Set(links.map(x => x.post.code));
    if (codes.size !== 1) return null;
    const {a, post} = links[0];
    const raw = a.querySelector('time')?.getAttribute('datetime');
    const date = raw && Number.isFinite(Date.parse(raw)) ? new Date(raw).toISOString() : null;
    const texts = own(card, 'span[dir="auto"], div[dir="auto"]').filter(n =>
      !n.closest('a,button,[role="button"],time') &&
      !n.querySelector('span[dir="auto"], div[dir="auto"]'));
    const text = texts.map(n => (n.innerText || n.textContent || '').trim()).filter(Boolean).join('\n').trim();
    if (!text) return null;
    return { ...post, text, date };
  }
  function send(message) {
    return new Promise((resolve,reject) => chrome.runtime.sendMessage(message, response => {
      const error = chrome.runtime.lastError;
      if (error || !response?.ok) reject(new Error(error?.message || response?.error || 'Threads stream failed'));
      else resolve();
    }));
  }
  async function collect(message) {
    const {sourceId,passId,postCode} = message;
    if (postLink(location.href)?.code !== postCode || sourceId !== 'threads:' + postCode) throw new Error('Wrong Threads worker page.');
    const found = new Map();
    const clicked = new WeakSet();
    let root = null, idle = 0, steps = 0;
    for (; steps < 80 && idle < 8; steps++) {
      if (postLink(location.href)?.code !== postCode) throw new Error('Threads worker navigated away.');
      const cards = [...document.querySelectorAll(cardSelector)];
      const rootIndex = cards.findIndex(c => parseCard(c)?.code === postCode);
      if (rootIndex >= 0) root = parseCard(cards[rootIndex]);
      const fresh = [];
      // Only cards after the verified root in the discussion column. Never collect the root itself.
      // Stop at a recommendation boundary if it is visible; completeness is intentionally unverified.
      if (root) {
        const scope = (rootIndex >= 0 ? cards[rootIndex].closest('main,[role="main"]') : document.querySelector('main,[role="main"]')) || document.body;
        const boundaries = [...scope.querySelectorAll('h1,h2,h3,[role="heading"]')].filter(n => /^(suggested|recommended|related threads|рекомендации|похожие публикации)/i.test(n.textContent.trim()));
        for (const card of cards.slice(rootIndex >= 0 ? rootIndex+1 : 0)) {
          if (!scope.contains(card) || card.parentElement?.closest(cardSelector)) continue;
          if (boundaries.some(n => n.compareDocumentPosition(card) & Node.DOCUMENT_POSITION_FOLLOWING)) continue;
          const item = parseCard(card);
          if (!item || item.code === postCode || found.has(item.code)) continue;
          const comment = { id: sourceId + ':' + item.code, sourceId, platformCommentId: item.code,
            parentCommentId: null, authorName: item.username, authorUsername: item.username,
            authorAvatar: '', text: item.text, publishedAt: item.date, likeCount: null, replyCount: null, originalUrl: item.url };
          found.set(item.code, comment); fresh.push(comment);
        }
        for (let i=0;i<fresh.length;i+=25) await send({type:'CC_THREADS_COMMENT_BATCH',sourceId,passId,comments:fresh.slice(i,i+25)});
        // Expand inline view-more controls only, never Reply/Like or links to a different post.
        const button = [...scope.querySelectorAll('button,[role="button"]')].find(n =>
          !clicked.has(n) && !n.closest('a') && !n.hasAttribute('disabled') && n.getAttribute('aria-disabled') !== 'true' &&
          /^(view|show|see|load)\s+(?:all\s+|more\s+|\d+\s+)*repl(?:y|ies)$|^(показать|посмотреть|ещ[ёе])\s+(?:все\s+|\d+\s+)?ответ/i.test((n.innerText || n.getAttribute('aria-label') || '').trim()));
        if (button) { clicked.add(button); button.click(); }
        const scroller = document.scrollingElement;
        if (scroller) scroller.scrollBy(0, Math.max(450, Math.floor(innerHeight * 0.8)));
        const last = cards.at(-1);
        if (last && scope.contains(last)) last.scrollIntoView({block:'end'});
        idle = fresh.length || button ? 0 : idle+1;
      } else {
        idle++;
      }
      await send({type:'CC_THREADS_PROGRESS',sourceId,passId,progress:{passId,phase:'collecting',collected:found.size,step:steps+1}});
      await sleep(900);
    }
    if (!root) throw new Error('Threads root post was not recognized; log in if required or check DOM selectors.');
    return {rootFound:true, title:root.text.slice(0,150), author:'@'+root.username,
      comments:[...found.values()],complete:false,diagnostics:{steps,found:found.size,reason:'DOM coverage unverified'}};
  }
  chrome.runtime.onMessage.addListener((message,_sender,respond) => {
    if (message?.type !== 'CC_THREADS_COLLECT') return false;
    if (collecting) { respond({ok:false,error:'Already collecting'}); return false; }
    collecting = true;
    collect(message).then(result=>respond({ok:true,result}), error=>respond({ok:false,error:error?.message || String(error)})).finally(()=>{collecting=false;});
    return true;
  });
})();
