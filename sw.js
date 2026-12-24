/* sw.js — Le Perroquet · PGNEP : ouverture hors ligne et mises à jour fiables (24/12/2026).
   Met en cache la plateforme et la sert quand le réseau est absent ou trop lent.
   Ne touche JAMAIS aux données (Supabase / API / requêtes non-GET ignorées ; localStorage et IndexedDB non concernés).

   CORRECTION : la copie de secours n'était pas toujours remplacée jusqu'au bout. À la première connexion lente,
   l'ANCIENNE page revenait donc à l'écran. Désormais :
   - le téléchargement de la nouvelle page va jusqu'à son terme, même si une copie locale a déjà été affichée ;
   - la copie locale n'est remplacée que par une page complète et de version égale ou plus récente ;
   - « Mettre à jour » attend toujours la page du serveur. */
var CACHE = 'pgnep-v3.1-offline-1';          /* même nom qu'avant : la copie hors ligne existante est conservée */
var CACHE_LIB = 'pgnep-libs-1';
var CORE = ['manifest.json', 'icon-192.png', 'icon-512.png'];
var ATTENTE = 3000;                          /* au-delà, la copie locale s'affiche pendant que le téléchargement continue */

function build(t) { var m = /<meta[^>]*name=["']pgnep-build["'][^>]*content=["']([^"']+)["']/i.exec(t.slice(0, 20000)); return m ? m[1].trim() : ''; }
function cmp(a, b) { var x = a.split('.'), y = b.split('.'); for (var i = 0; i < Math.max(x.length, y.length); i++) { var d = (parseInt(x[i], 10) || 0) - (parseInt(y[i], 10) || 0); if (d) return d; } return 0; }
function copieLocale() { return caches.open(CACHE).then(function (c) { return c.match('index.html'); }); }

/* Enregistre la page seulement si elle est entière et pas plus ancienne que la copie locale. */
function garder(rep) {
  return rep.text().then(function (t) {
    var v = build(t);
    if (!v || !/<\/html>\s*$/i.test(t)) return false;
    return copieLocale().then(function (m) { return m ? m.text() : ''; }).then(function (old) {
      var o = old ? build(old) : '';
      if (o && cmp(v, o) < 0) return false;
      return caches.open(CACHE).then(function (c) { return c.put('index.html', new Response(t, { headers: { 'Content-Type': 'text/html; charset=utf-8' } })); }).then(function () { return true; });
    });
  }).catch(function () { return false; });
}
function estPage(url) { return url.pathname === new URL('./', self.location).pathname || /\/index\.html$/.test(url.pathname); }

self.addEventListener('install', function (e) {
  self.skipWaiting();
  e.waitUntil(Promise.all([
    fetch(new Request('index.html', { cache: 'no-cache' })).then(function (r) { return r.ok ? garder(r) : false; }).catch(function () {}),
    caches.open(CACHE).then(function (c) { return Promise.all(CORE.map(function (u) { return c.add(new Request(u, { cache: 'reload' })).catch(function () {}); })); })
  ]));
});
self.addEventListener('activate', function (e) {
  e.waitUntil(caches.keys().then(function (ks) {
    return Promise.all(ks.filter(function (k) { return k.indexOf('pgnep-') === 0 && k !== CACHE && k !== CACHE_LIB; }).map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});
self.addEventListener('message', function (e) { if (e.data === 'SKIP_WAITING' || (e.data && e.data.type === 'SKIP_WAITING')) self.skipWaiting(); });

function isData(url) { return /supabase\.co|supabase\.in|firebaseio|firestore\.googleapis|identitytoolkit|securetoken|googleapis\.com\/(identitytoolkit|v1)/.test(url.hostname + url.pathname); }

self.addEventListener('fetch', function (e) {
  var req = e.request; if (req.method !== 'GET') return;
  var url = new URL(req.url); if (url.protocol.indexOf('http') !== 0 || isData(url)) return;

  /* bibliothèques externes (Excel, Word, PDF) : gardées après un premier chargement */
  if (/^(cdnjs\.cloudflare\.com|cdn\.jsdelivr\.net|unpkg\.com)$/.test(url.hostname) && /\.js(\?|$)/.test(url.pathname)) {
    e.respondWith(caches.open(CACHE_LIB).then(function (c) { return c.match(req.url).then(function (m) {
      return m || fetch(req).then(function (r) { if (r && (r.ok || r.type === 'opaque')) c.put(req.url, r.clone()); return r; });
    }); }));
    return;
  }

  if (url.origin === self.location.origin) {
    /* contrôle de version : toujours le réseau, rien n'est gardé */
    if (url.searchParams.has('pgv')) { e.respondWith(fetch(req.url, { cache: 'no-store' })); return; }

    var ouvrir = req.mode === 'navigate', maj = req.cache === 'reload' && estPage(url);
    if (ouvrir || maj) {
      var net = fetch(req.url, { cache: 'no-cache', credentials: 'same-origin' });
      /* le téléchargement est mené à son terme, même si la copie locale a déjà été affichée */
      var ecrit = net.then(function (r) { return r.ok && estPage(url) ? garder(r.clone()) : false; }).catch(function () { return false; });
      e.waitUntil(ecrit);
      if (maj) { e.respondWith(ecrit.then(function () { return net; })); return; }
      e.respondWith(new Promise(function (res) {
        var fini = false, finir = function (r) { if (!fini) { fini = true; res(r); } };
        var secours = function (dernier) { copieLocale().then(function (m) { if (m) finir(m); else if (dernier) finir(new Response('Hors ligne', { status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8' } })); }); };
        var t = estPage(url) ? setTimeout(function () { secours(false); }, ATTENTE) : 0;
        net.then(function (r) { clearTimeout(t); finir(r); }, function () { clearTimeout(t); secours(true); });
      }));
      return;
    }
  }

  /* autres ressources (images, polices) : cache puis mise à jour en arrière-plan */
  e.respondWith(caches.match(req).then(function (hit) {
    var net = fetch(req).then(function (r) { if (r && (r.ok || r.type === 'opaque')) { var c = r.clone(); caches.open(CACHE).then(function (ca) { ca.put(req, c); }); } return r; }).catch(function () { return hit || Response.error(); });
    return hit || net;
  }));
});
