(() => {
  if (window.__CC_THREADS_COLLECTOR__) return;
  window.__CC_THREADS_COLLECTOR__ = true;
  let collecting = false;
  const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
  const cardSelector = '[data-pressable-container="true"],article,[role="article"]';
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
function extractThreadsData(payload, rootCode) {
  const codeOf = p => String(p?.code || p?.shortcode || '');
  const isPost = p => /^[A-Za-z0-9_-]+$/.test(codeOf(p)) && /^[A-Za-z0-9._]+$/.test(String(p?.user?.username || p?.owner?.username || ''));
  const roots = [], contexts = [], stack = [payload];
  let scanned = 0;
  while (stack.length && scanned++ < 150000) {
    const n = stack.pop();
    if (!n || typeof n !== 'object') continue;
    if (isPost(n) && codeOf(n) === rootCode) roots.push(n);
    if (!Array.isArray(n) && n.containing_thread && n.reply_threads) {
      const items = n.containing_thread.thread_items;
      if (Array.isArray(items) && items.some(i => codeOf(i?.post || i) === rootCode)) contexts.push(n.reply_threads);
    }
    for (const v of Object.values(n)) if (v && typeof v === 'object') stack.push(v);
  }
  if (!roots.length) return null;
  const replies = new Map(), visited = new Set();
  function visitPost(p, parent) {
    if (!isPost(p) || codeOf(p) === rootCode || visited.has(p)) return;
    visited.add(p);
    const code = codeOf(p);
    if (!replies.has(code)) replies.set(code, {post:p,parent});
    walkReplies(p.text_post_app_info?.direct_replies || p.direct_replies, code);
  }
  function walkReplies(value, parent, depth=0) {
    if (!value || typeof value !== 'object' || depth > 20) return;
    if (Array.isArray(value)) { for (const item of value) walkReplies(item,parent,depth+1); return; }
    if (isPost(value)) { visitPost(value,parent); return; }
    if (isPost(value.post)) { visitPost(value.post,parent); return; }
    if (Array.isArray(value.thread_items)) {
      let previous=parent;
      for (const item of value.thread_items) {
        const p=item?.post || item;
        if (!isPost(p)) continue;
        visitPost(p,previous);
        if(codeOf(p)!==rootCode) previous=codeOf(p);
      }
      return;
    }
    for (const key of ['edges','node','nodes','items','threads','reply_threads','replies','direct_replies']) {
      if(value[key]) walkReplies(value[key],parent,depth+1);
    }
  }
  for(const root of roots) walkReplies(root.text_post_app_info?.direct_replies || root.direct_replies,rootCode);
  for(const context of contexts) walkReplies(context,rootCode);
  const root=roots.find(p=>p.text_post_app_info?.direct_replies || p.direct_replies) || roots[0];
  return {root,replies:[...replies.values()]};
}
  let parsedScripts = new WeakSet();
  function readStructured(postCode) {
    let root = null;
    const replies = new Map();
    for (const script of document.querySelectorAll('script[type="application/json"][data-sjs],script[type="application/json"]')) {
      if (parsedScripts.has(script)) continue;
      const raw=script.textContent || '';
      if (!raw || !raw.includes(postCode)) continue;
      parsedScripts.add(script);
      try {
        const result=extractThreadsData(JSON.parse(raw),postCode);
        if (!result) continue;
        root=result.root;
        for(const entry of result.replies) replies.set(entry.post.code || entry.post.shortcode,entry);
      } catch { /* not a matching data payload */ }
    }
    return {root,replies:[...replies.values()]};
  }
  function structuredPost(p) {
    const u=p.user || p.owner || {};
    const code=String(p.code || p.shortcode || '');
    const username=String(u.username || '');
    const caption=p.caption?.text ?? p.text ?? p.text_post_app_info?.post_preview_caption ?? '';
    const seconds=Number(p.taken_at);
    const date=Number.isFinite(seconds)&&seconds>0&&seconds<8640000000000 ? new Date(seconds*1000).toISOString() : null;
    const count=v=>v!=null&&v!==''&&Number.isFinite(Number(v)) ? Math.max(0,Number(v)) : null;
    return {code,username,text:typeof caption==='string'?caption:'',date,
      name:u.full_name || username,avatar:u.profile_pic_url || '',
      likes:count(p.like_count),replies:count(p.text_post_app_info?.direct_reply_count),
      url:'https://www.threads.com/@'+username+'/post/'+code};
  }

  function own(card, selector) {
    return [...card.querySelectorAll(selector)].filter(n => n.closest(cardSelector) === card);
  }
  function parseCard(card) {
    // A real timestamp/permalink pair is required; quote cards and ambiguous cards are skipped.
    const candidates = own(card, 'a[href]').map(a => ({a, post: postLink(a.getAttribute('href'))})).filter(x => x.post);
    const timed = candidates.filter(x => x.a.querySelector('time'));
    const links = timed.length ? timed : candidates;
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
    const {sourceId,passId,postCode,loadAll} = message;
    const idleLimit = loadAll ? 30 : 10;
    if (postLink(location.href)?.code !== postCode || sourceId !== 'threads:' + postCode) throw new Error('Wrong Threads worker page.');
    const found = new Map();
    const clicked = new WeakSet();
    let root = null, idle = 0, steps = 0, structuredCount = 0, domCount = 0, cardCount = 0;
    parsedScripts = new WeakSet();
    for (; steps < 100 && idle < (root ? idleLimit : 25); steps++) {
      if (postLink(location.href)?.code !== postCode) throw new Error('Threads worker navigated away.');
      const data = readStructured(postCode);
      if (data.root) root = structuredPost(data.root);
      const cards = [...document.querySelectorAll(cardSelector)];
      cardCount = Math.max(cardCount,cards.length);
      const rootIndex = cards.findIndex(c => parseCard(c)?.code === postCode);
      if (!root && rootIndex >= 0) root = parseCard(cards[rootIndex]);
      const fresh = [];
      for(const entry of data.replies) {
        const p=structuredPost(entry.post);
        if(!p.text || found.has(p.code) || p.code===postCode) continue;
        const comment={id:sourceId+':'+p.code,sourceId,platformCommentId:p.code,parentCommentId:entry.parent===postCode?null:entry.parent,
          authorName:p.name,authorUsername:p.username,authorAvatar:p.avatar,text:p.text,publishedAt:p.date,likeCount:p.likes,replyCount:p.replies,originalUrl:p.url};
        found.set(p.code,comment);fresh.push(comment);structuredCount++;
      }
      // Only cards after the verified root in the discussion column. Never collect the root itself.
      // Stop at a recommendation boundary if it is visible; completeness is intentionally unverified.
      if (root) {
        const scope = (rootIndex >= 0 ? cards[rootIndex].closest('main,[role="main"]') : document.querySelector('main,[role="main"]')) || document.body;
        const boundaries = [...scope.querySelectorAll('h1,h2,h3,[role="heading"]')].filter(n => /^(suggested|recommended|related threads|рекомендации|похожие публикации)/i.test(n.textContent.trim()));
        for (const card of cards.slice(rootIndex >= 0 ? rootIndex+1 : 0)) {
          if (rootIndex < 0 || !scope.contains(card) || card.parentElement?.closest(cardSelector)) continue;
          if (boundaries.some(n => n.compareDocumentPosition(card) & Node.DOCUMENT_POSITION_FOLLOWING)) continue;
          const item = parseCard(card);
          if (!item || item.code === postCode || found.has(item.code)) continue;
          const comment = { id: sourceId + ':' + item.code, sourceId, platformCommentId: item.code,
            parentCommentId: null, authorName: item.username, authorUsername: item.username,
            authorAvatar: '', text: item.text, publishedAt: item.date, likeCount: null, replyCount: null, originalUrl: item.url };
          found.set(item.code, comment); fresh.push(comment); domCount++;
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
    const scriptCount=document.querySelectorAll('script[type="application/json"]').length;
    const diagnostic='JSON scripts='+scriptCount+', DOM cards='+cardCount+', JSON replies='+structuredCount+', DOM replies='+domCount;
    if (!root) throw new Error('Threads post not recognized. Open the post in Chrome and verify access. '+diagnostic);
    if (!found.size && root.replies !== 0) throw new Error('No Threads replies recognized. '+diagnostic+'; reported replies='+(root.replies ?? 'unknown'));
    return {rootFound:true, title:root.text.slice(0,150) || 'Threads post '+postCode, author:'@'+root.username,
      comments:[...found.values()],complete:false,expectedCount:root.replies ?? null,diagnostics:{steps,found:found.size,scriptCount,cardCount,structuredCount,domCount,reason:'coverage unverified'}};
  }
  chrome.runtime.onMessage.addListener((message,_sender,respond) => {
    if (message?.type !== 'CC_THREADS_COLLECT') return false;
    if (collecting) { respond({ok:false,error:'Already collecting'}); return false; }
    collecting = true;
    collect(message).then(result=>respond({ok:true,result}), error=>respond({ok:false,error:error?.message || String(error)})).finally(()=>{collecting=false;});
    return true;
  });
})();
