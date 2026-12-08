/**
 * 廣合木業｜Service Worker（網路優先 Network-First）
 * 只要本機 d:\TEST 有任何修改，手機重整立刻拿到最新版；僅離線時退回快取。
 */
const CACHE_NAME = 'guanghe-ai-receipt-v10';

self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  // 不快取本機管理 API 或帶密鑰的驗證網址
  if (url.pathname.indexOf('/api/') !== -1 || url.searchParams.has('key')) {
    return;
  }

  event.respondWith(
    fetch(req, { cache: 'no-store' })
      .then((res) => {
        if (res && res.status === 200) {
          const copy = res.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(req, copy));
        }
        return res;
      })
      .catch(() => caches.match(req))
  );
});
