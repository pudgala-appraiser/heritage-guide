// 감정 현장 다국어 안내 — 오프라인 실행용 서비스 워커
// 온라인: 서버에 새 판이 있는지 매번 확인해서 받는다 (배포 갱신이 곧바로 반영됨).
// 오프라인·통신 실패(받는 도중 끊김 포함)·서버 오류·응답 지연(3초): 기기에 보관해 둔 마지막 판을 쓴다.
//   보관해 둔 것이 없으면(첫 접속) 3초 제한 없이 서버 응답을 기다린다.
// 이 파일을 고쳤을 때만 아래 번호를 올린다. 앱의 판을 올릴 때는 index.html만 바꾸면 된다.
const PREFIX = 'heritage-guide-';
const CACHE = PREFIX + '4';
const SCOPE = self.registration.scope;                 // …/heritage-guide/
const PAGE = SCOPE + 'index.html';                     // './'와 './index.html'은 이 하나로 보관한다
// 필수 — 하나라도 못 받으면 설치하지 않는다 (다음 접속 때 다시 시도)
const CORE = [PAGE];
// 선택 — 못 받아도 앱은 돈다 (글꼴이 없으면 기기 명조, 아이콘·설치 정보는 홈 화면 추가 때만 쓴다)
const EXTRA = ['manifest.webmanifest', 'icon-192.png', 'icon-512.png',
  'fonts/dasot-serif-300.woff2', 'fonts/dasot-serif-500.woff2'].map(p => SCOPE + p);

// 보관할 때 쓰는 주소 — 검색 문자열(?v=5 등)은 떼고, 앱 첫 화면은 PAGE 하나로 모은다
function keyOf(url) {
  const u = new URL(url);
  const clean = u.origin + u.pathname;
  return (clean === SCOPE || clean === PAGE) ? PAGE : clean;
}

// HTTP 캐시에 남은 옛 응답(GitHub Pages는 10분)을 그대로 보관하지 않도록 서버에 재확인한다
const recheck = u => new Request(u, { cache: 'no-cache' });

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE)
      .then(cache => cache.addAll(CORE.map(recheck))
        // 선택 파일이 늦어도 8초까지만 기다린다 — 못 받은 것은 화면이 요청할 때 보관된다
        .then(() => Promise.race([
          Promise.all(EXTRA.map(u => cache.add(recheck(u)).catch(() => {}))),
          new Promise(resolve => setTimeout(resolve, 8000))
        ])))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', event => {
  // 같은 주소(…github.io) 아래의 다른 앱 보관본은 건드리지 않고, 이 앱의 옛 보관본만 지운다
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k.startsWith(PREFIX) && k !== CACHE).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;
  if (!req.url.startsWith(SCOPE)) return;              // 다른 앱의 파일은 그 앱에 맡긴다
  const key = keyOf(req.url);

  event.respondWith((async () => {
    // 보관 기능이 막힌 기기(저장소 거부 등)에서도 온라인 요청은 그대로 나가야 한다
    let cache = null, cached;
    try { cache = await caches.open(CACHE); cached = await cache.match(key); } catch (e) { cache = null; }

    // HTTP 캐시에 남은 옛 응답을 그대로 받지 않도록 서버에 재확인한다
    const fresh = fetch(key, { cache: 'no-cache' }).then(async res => {
      if (!res || !res.ok) return res;
      // 본문을 끝까지 받은 뒤에만 쓴다 — 200으로 시작했다가 중간에 끊기면 여기서 실패로 넘어가 보관본을 쓴다
      await res.clone().arrayBuffer();
      if (cache) await cache.put(key, res.clone()).catch(() => {});
      return res;
    });
    event.waitUntil(fresh.catch(() => {}));            // 늦게 온 새 판도 끝까지 보관한다

    if (!cached) return fresh;                         // 보관본이 없으면 네트워크뿐
    const timeout = new Promise(resolve => setTimeout(() => resolve(null), 3000));
    try {
      const res = await Promise.race([fresh, timeout]);
      if (res && res.ok) return res;
    } catch (e) { /* 오프라인 */ }
    return cached;
  })());
});
