/**
 * Relais Cloudflare pour « Miskatonic's Archives ».
 *
 * Il garde la clé API Google côté serveur : elle n'apparaît plus ni dans le dépôt GitHub, ni dans la page.
 * Le site appelle ce relais, qui interroge Google Drive à sa place.
 *
 * Réglages à créer dans Cloudflare (Workers ▸ votre worker ▸ Settings ▸ Variables and Secrets) :
 *   DRIVE_API_KEY   (type « Secret »)  la clé API Google, restreinte à « Google Drive API »
 *   ROOT_ID         (type « Texte »)   identifiant du dossier Drive racine
 *   ALLOWED_ORIGIN  (type « Texte »)   adresse du site, sans « / » final : https://PSEUDO.github.io
 *
 * Routes :
 *   GET /list?parent=ID[&pageToken=…]   contenu d'un dossier (le dossier racine ou un de ses albums)
 *   GET /media/ID[?album=ID]            début d'un fichier ou fichier entier, avec « Range » (étiquettes mp3, secours)
 */

const DRIVE = 'https://www.googleapis.com/drive/v3/files';
const ID_RE = /^[A-Za-z0-9_-]{1,100}$/;
const FOLDER_MIME = 'application/vnd.google-apps.folder';

function cors(env, extra = {}) {
  return {
    'access-control-allow-origin': env.ALLOWED_ORIGIN,
    'access-control-allow-headers': 'Range',
    'access-control-expose-headers': 'Content-Range, Content-Length, Accept-Ranges, Content-Type',
    vary: 'Origin',
    ...extra,
  };
}
const json = (env, status, body, extra) =>
  new Response(JSON.stringify(body), { status, headers: cors(env, { 'content-type': 'application/json', ...extra }) });

async function driveGet(env, id, fields) {
  const u = new URL(`${DRIVE}/${id}`);
  u.searchParams.set('fields', fields);
  u.searchParams.set('key', env.DRIVE_API_KEY);
  return fetch(u);
}

/** Liste le contenu d'un dossier (toutes les pages), clé côté serveur. */
async function listChildren(env, parent) {
  const out = [];
  let token = '';
  do {
    const u = new URL(DRIVE);
    u.searchParams.set('q', `'${parent}' in parents and trashed=false`);
    u.searchParams.set('fields', 'nextPageToken,files(id,mimeType)');
    u.searchParams.set('pageSize', '1000');
    u.searchParams.set('key', env.DRIVE_API_KEY);
    if (token) u.searchParams.set('pageToken', token);
    const r = await fetch(u);
    if (!r.ok) throw new Error(`drive ${r.status}`);
    const j = await r.json();
    out.push(...(j.files || []));
    token = j.nextPageToken || '';
  } while (token);
  return out;
}

/**
 * Contrôle d'appartenance : le relais ne sert que le dossier racine, ses albums et les fichiers de ces albums.
 * On le vérifie en listant le dossier racine (albums) puis, au besoin, un seul album : au plus 2 appels à Google
 * par vérification, même avec beaucoup d'albums. Les résultats sont gardés en mémoire de l'instance quelques minutes
 * (le cache Cloudflare n'existe pas sur les adresses workers.dev). On n'utilise pas le champ « parents » de Google,
 * qu'il ne renseigne pas toujours pour un accès par clé.
 */
const TTL_S = 300;       // durée de mémoire d'une liste
const COOLDOWN_S = 30;   // une liste inconnue n'est pas relue plus souvent que ça (évite les abus)
let top = null;                 // { root, t, folders:Set, files:Set }
const albums = new Map();       // idAlbum → { t, files:Set }
const age = (m) => (Date.now() - m.t) / 1000;

async function getTop(env, force = false) {
  if (top && top.root === env.ROOT_ID) {
    const a = age(top);
    if (a < TTL_S && (!force || a < COOLDOWN_S)) return top;
  }
  const kids = await listChildren(env, env.ROOT_ID);
  top = {
    root: env.ROOT_ID,
    t: Date.now(),
    folders: new Set(kids.filter((f) => f.mimeType === FOLDER_MIME).map((f) => f.id)),
    files: new Set(kids.filter((f) => f.mimeType !== FOLDER_MIME).map((f) => f.id)),
  };
  albums.clear();
  return top;
}
async function getAlbum(env, id, force = false) {
  const m = albums.get(id);
  if (m) {
    const a = age(m);
    if (a < TTL_S && (!force || a < COOLDOWN_S)) return m;
  }
  const kids = await listChildren(env, id);
  const fresh = { t: Date.now(), files: new Set(kids.map((f) => f.id)) };
  albums.set(id, fresh);
  return fresh;
}

async function folderAllowed(env, id) {
  if (id === env.ROOT_ID) return true;
  let t = await getTop(env);
  if (t.folders.has(id)) return true;
  t = await getTop(env, true);
  return t.folders.has(id);
}

/** parent = dossier qui contient le fichier (indiqué par l'appli). Sans indication : recherche album par album. */
async function fileAllowed(env, id, parent) {
  let t = await getTop(env);
  if (parent) {
    if (parent === env.ROOT_ID) {
      if (t.files.has(id)) return true;
      t = await getTop(env, true);
      return t.files.has(id);
    }
    if (!t.folders.has(parent)) { t = await getTop(env, true); if (!t.folders.has(parent)) return false; }
    let a = await getAlbum(env, parent);
    if (a.files.has(id)) return true;
    a = await getAlbum(env, parent, true);
    return a.files.has(id);
  }
  if (t.files.has(id)) return true;
  let budget = 40;
  for (const f of t.folders) {
    if (budget-- <= 0) break;
    const a = await getAlbum(env, f);
    if (a.files.has(id)) return true;
  }
  return false;
}

export default {
  async fetch(request, env, ctx) {
    if (!env.DRIVE_API_KEY || !env.ROOT_ID || !env.ALLOWED_ORIGIN) {
      return new Response('Relais mal configuré : DRIVE_API_KEY, ROOT_ID et ALLOWED_ORIGIN sont requis.', { status: 500 });
    }
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors(env, { 'access-control-max-age': '86400' }) });
    if (request.method !== 'GET') return json(env, 405, { error: { message: 'méthode non autorisée' } });

    // Un navigateur envoie « Origin » pour les appels du site : on refuse ceux qui viennent d'ailleurs.
    // (Les lecteurs audio/image n'envoient pas « Origin » : ils restent acceptés.)
    const origin = request.headers.get('Origin');
    if (origin && origin !== env.ALLOWED_ORIGIN) return json(env, 403, { error: { message: 'origine non autorisée' } });

    const url = new URL(request.url);

    // ── Liste d'un dossier ──
    if (url.pathname === '/list') {
      const parent = url.searchParams.get('parent') || '';
      if (!ID_RE.test(parent)) return json(env, 400, { error: { message: 'dossier invalide' } });
      let okList;
      try { okList = await folderAllowed(env, parent); } catch { return json(env, 502, { error: { message: 'Google Drive injoignable ou clé refusée' } }); }
      if (!okList) return json(env, 404, { error: { message: 'dossier hors archive' } });

      const u = new URL(DRIVE);
      u.searchParams.set('q', `'${parent}' in parents and trashed=false`);
      u.searchParams.set('fields', 'nextPageToken,files(id,name,mimeType,createdTime,modifiedTime)');
      u.searchParams.set('pageSize', '1000');
      u.searchParams.set('key', env.DRIVE_API_KEY);
      const pt = url.searchParams.get('pageToken');
      if (pt) u.searchParams.set('pageToken', pt);
      const r = await fetch(u);
      return new Response(r.body, { status: r.status, headers: cors(env, { 'content-type': 'application/json', 'cache-control': 'no-store' }) });
    }

    // ── Fichier (Range accepté) ──
    const m = /^\/media\/([^/]+)$/.exec(url.pathname);
    if (m) {
      const id = m[1];
      if (!ID_RE.test(id) || (url.searchParams.get('album') && !ID_RE.test(url.searchParams.get('album')))) return json(env, 400, { error: { message: 'fichier invalide' } });
      let okFile;
      try { okFile = await fileAllowed(env, id, url.searchParams.get('album') || ''); } catch { return json(env, 502, { error: { message: 'Google Drive injoignable ou clé refusée' } }); }
      if (!okFile) return json(env, 404, { error: { message: 'fichier hors archive' } });

      const u = new URL(`${DRIVE}/${id}`);
      u.searchParams.set('alt', 'media');
      u.searchParams.set('key', env.DRIVE_API_KEY);
      const headers = {};
      const range = request.headers.get('Range');
      if (range) headers.Range = range;
      const r = await fetch(u, { headers });
      const h = cors(env);
      for (const k of ['content-type', 'content-length', 'content-range', 'accept-ranges']) {
        const v = r.headers.get(k);
        if (v) h[k] = v;
      }
      if (!h['accept-ranges']) h['accept-ranges'] = 'bytes';
      h['cache-control'] = 'private, max-age=3600';
      return new Response(r.body, { status: r.status, headers: h });
    }

    return json(env, 404, { error: { message: 'introuvable' } });
  },
};
