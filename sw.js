/* sw.js — Le Perroquet · PGNEP : ouverture hors ligne.
   Met en cache la plateforme et la sert quand le réseau est absent.
   Ne touche JAMAIS aux données (Supabase / API / requêtes non-GET ignorées). */
var VERSION = 'pgnep-v3.1-offline-1';
var CACHE = VERSION;
var CORE = ['./', 'index.html', 'manifest.json', 'icon-192.png', 'icon-512.png'];

/* ══ AJOUT — bibliothèques externes (Excel, Word, PDF) gardées après un premier chargement en ligne → export possible hors réseau ══ */
var CACHE_LIB = 'pgnep-libs-1';
self.addEventListener('fetch', function (e) {
  var req = e.request;
  if (req.method !== 'GET') return;
  var url = new URL(req.url);
  if (!/^(cdnjs\.cloudflare\.com|cdn\.jsdelivr\.net|unpkg\.com)$/.test(url.hostname)) return;
  if (!/\.js(\?|$)/.test(url.pathname)) return;
  e.stopImmediatePropagation();
  e.respondWith(caches.open(CACHE_LIB).then(function (c) {
    return c.match(req.url).then(function (m) {
      if (m) return m;
      return fetch(req).then(function (r) { if (r && (r.ok || r.type === 'opaque')) c.put(req.url, r.clone()); return r; });
    });
  }));
});

/* ══ AJOUT — mises à jour fiables (placé avant les écouteurs existants : il répond le premier) ══ */
self.addEventListener('install', function () { self.skipWaiting(); });
self.addEventListener('fetch', function (e) {
  var req = e.request;
  if (req.method !== 'GET') return;
  var url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  /* contrôle de version : toujours le réseau, rien n'est gardé en cache */
  if (url.searchParams.has('pgv')) {
    e.stopImmediatePropagation();
    e.respondWith(fetch(req.url, { cache: 'no-store' }));
    return;
  }
  /* ouverture de la page ou « Mettre à jour » : version du serveur ; copie locale seulement hors ligne */
  var page = req.mode === 'navigate';
  if (!page && !(req.cache === 'reload' && /(\/|index\.html)$/.test(url.pathname))) return;
  e.stopImmediatePropagation();
  var secours = function () {
    return caches.match('index.html').then(function (m) { return m || new Response('Hors ligne', { status: 503 }); });
  };
  e.respondWith(new Promise(function (res) {
    var fini = false;
    var finir = function (r) { if (!fini) { fini = true; res(r); } };
    var t = setTimeout(function () { caches.match('index.html').then(function (m) { if (m) finir(m); }); }, 8000);
    fetch(req.url, { cache: 'no-cache', credentials: 'same-origin' }).then(function (r) {
      clearTimeout(t);
      if (r && r.ok && /(\/|index\.html)$/.test(url.pathname)) { var c = r.clone(); caches.open(CACHE).then(function (ca) { ca.put('index.html', c); }); }
      finir(r);
    }).catch(function () { clearTimeout(t); secours().then(finir); });
  }));
});

self.addEventListener('install', function (e) {
  e.waitUntil(caches.open(CACHE).then(function (c) {
    return Promise.all(CORE.map(function (u) { return c.add(new Request(u, { cache: 'reload' })).catch(function () {}); }));
  }));
});

self.addEventListener('activate', function (e) {
  e.waitUntil(caches.keys().then(function (ks) {
    return Promise.all(ks.filter(function (k) { return k.indexOf('pgnep-') === 0 && k !== CACHE && k !== CACHE_LIB; }).map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});

self.addEventListener('message', function (e) {
  if (e.data === 'SKIP_WAITING' || (e.data && e.data.type === 'SKIP_WAITING')) self.skipWaiting();
});

function isData(url) {
  return /supabase\.co|supabase\.in|firebaseio|firestore\.googleapis|identitytoolkit|securetoken|googleapis\.com\/(identitytoolkit|v1)/.test(url.hostname + url.pathname);
}

self.addEventListener('fetch', function (e) {
  var req = e.request;
  if (req.method !== 'GET') return;
  var url = new URL(req.url);
  if (url.protocol.indexOf('http') !== 0 || isData(url)) return;

  /* Pages : réseau d'abord (nouvelle version si dispo), copie en cache sinon */
  if (req.mode === 'navigate') {
    e.respondWith(
      new Promise(function (res, rej) {
        var t = setTimeout(rej, 4000);
        fetch(req).then(function (r) { clearTimeout(t); res(r); }, function (er) { clearTimeout(t); rej(er); });
      }).then(function (r) {
        if (r && r.ok) { var c = r.clone(); caches.open(CACHE).then(function (ca) { ca.put('index.html', c); }); }
        return r;
      }).catch(function () {
        return caches.match('index.html').then(function (m) { return m || caches.match('./') || new Response('Hors ligne', { status: 503 }); });
      })
    );
    return;
  }

  /* Autres ressources (images, polices, bibliothèques) : cache puis mise à jour en arrière-plan */
  e.respondWith(
    caches.match(req).then(function (hit) {
      var net = fetch(req).then(function (r) {
        if (r && (r.ok || r.type === 'opaque')) { var c = r.clone(); caches.open(CACHE).then(function (ca) { ca.put(req, c); }); }
        return r;
      }).catch(function () { return hit; });
      return hit || net;
    })
  );
});
