// Service worker : permet l'installation et l'ouverture hors connexion de l'application
// (pas des histoires elles-mêmes). Réseau d'abord pour recevoir les mises à jour, cache en secours.
//
// IMPORTANT : tous les sites « pseudo.github.io/… » partagent la même origine, donc le même stockage de cache.
// Le nom du cache est donc propre à cette appli, et le nettoyage ne touche que ses propres anciennes versions.
const PREFIX = 'miskatonic-shell-';
const CACHE = PREFIX + 'v4';
const SHELL = [
  './', 'index.html', 'style.css', 'app.js', 'config.js', 'manifest.webmanifest',
  'icons/icon-192.png', 'icons/icon-512.png', 'icons/apple-touch-icon.png', 'icons/logo.webp',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith(PREFIX) && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  const url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== self.location.origin) return; // Drive : jamais intercepté
  // Ne répond que pour les fichiers de CETTE appli (le scope du service worker l'impose déjà).
  e.respondWith(
    fetch(req)
      .then((res) => {
        if (res.ok) {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(req, copy));
        }
        return res;
      })
      .catch(() => caches.match(req).then((hit) => hit || caches.match('index.html'))),
  );
});
