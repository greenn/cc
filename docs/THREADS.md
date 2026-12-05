# Threads (experimental)

Install/reload the unpacked `helper/chrome` extension (0.3.19), accept its Threads host permissions, and open the matching CC build (0.8.1). Add a Threads post link and press Refresh. Test with `https://www.threads.com/@nick_axenov/post/DghqkbXiAE2` and a small accessible discussion. Verify root exclusion, exact comment texts and URLs, duplicate-free refresh and preserved notes/read/saved states. Check nested replies, media-only replies, hidden/recommended cards, sign-in requirements and both hostnames. A partial result is expected until live DOM coverage is verified. Do not treat zero parsed comments as proof of no replies. Network/GraphQL mode and official API are not part of this prototype.

## 0.8.2 / Helper 0.3.20

Read embedded JSON first (root-scoped `direct_replies` or `containing_thread/reply_threads`), then supplement with DOM replies after a verified DOM root. No private request replay. The adapter checks helper capabilities before collection. Empty/unknown coverage produces a diagnostic with script/card counts. Synthetic fixtures passed; live signed-in browser validation is still required. Media-only replies are not collected.
