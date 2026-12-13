/* 부산 맛집 아카이브 — Service Worker
   앱 껍데기(shell)는 미리 캐시하고, 페이지·목록은 네트워크 우선으로 받아
   새 버전이 배포되면 다음 실행에서 바로 반영되게 합니다. */
'use strict';

var VERSION = 'busan-picks-v20';
var SHELL_CACHE = VERSION + '-shell';
var RUNTIME_CACHE = VERSION + '-runtime';

var SHELL_FILES = [
  './',
  './index.html',
  './places.json',
  './manifest.webmanifest',
  './icon-192.png?v=20',
  './icon-512.png?v=20',
  './apple-touch-icon.png?v=20'
];

self.addEventListener('install', function (event) {
  event.waitUntil(
    caches.open(SHELL_CACHE).then(function (cache) {
      return Promise.all(SHELL_FILES.map(function (url) {
        return cache.add(new Request(url, { cache: 'reload' })).catch(function () {
          /* 한 파일이 없어도 설치는 계속 진행 */
        });
      }));
    }).then(function () {
      return self.skipWaiting();
    })
  );
});

self.addEventListener('activate', function (event) {
  event.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(keys.map(function (key) {
        if (key !== SHELL_CACHE && key !== RUNTIME_CACHE) return caches.delete(key);
        return null;
      }));
    }).then(function () {
      return self.clients.claim();
    })
  );
});

self.addEventListener('fetch', function (event) {
  var request = event.request;
  if (request.method !== 'GET') return;

  var url;
  try { url = new URL(request.url); } catch (e) { return; }

  /* DB(Supabase) 요청은 절대 캐시하지 않습니다 — 별점·메모·목록은 항상 최신이어야 합니다. */
  if (url.hostname === 'supabase.co' || /\.supabase\.co$/.test(url.hostname)) return;

  /* 다른 출처: Leaflet(CDN)만 런타임 캐시. 지도 타일은 용량이 커서 캐시하지 않습니다. */
  if (url.origin !== self.location.origin) {
    if (url.hostname === 'unpkg.com') {
      event.respondWith(staleWhileRevalidate(request, RUNTIME_CACHE));
    }
    return;
  }

  /* 페이지 이동: 네트워크 우선 → 실패하면 캐시된 앱 껍데기 */
  if (request.mode === 'navigate') {
    event.respondWith(networkFirst(request, './index.html'));
    return;
  }

  /* 목록 파일: 수정한 내용이 바로 보이도록 네트워크 우선 */
  if (url.pathname.slice(-11) === 'places.json') {
    event.respondWith(networkFirst(request, './places.json'));
    return;
  }

  /* 그 밖의 같은 출처 파일: 캐시 먼저, 뒤에서 조용히 갱신 */
  event.respondWith(staleWhileRevalidate(request, SHELL_CACHE));
});

function networkFirst(request, fallbackUrl) {
  return fetch(request).then(function (response) {
    if (response && response.ok) {
      var copy = response.clone();
      caches.open(SHELL_CACHE).then(function (cache) { cache.put(request, copy); });
    }
    return response;
  }).catch(function () {
    return caches.match(request).then(function (hit) {
      if (hit) return hit;
      return caches.match(fallbackUrl);
    });
  });
}

function staleWhileRevalidate(request, cacheName) {
  return caches.open(cacheName).then(function (cache) {
    return cache.match(request).then(function (hit) {
      var network = fetch(request).then(function (response) {
        if (response && (response.ok || response.type === 'opaque')) {
          cache.put(request, response.clone());
        }
        return response;
      }).catch(function () {
        return hit;
      });
      return hit || network;
    });
  });
}
