'use strict';

/* ════════════════════════════════════════════════════════════
   Miskatonic's Archives : lecteur audio web (PWA)
   Dossier Drive partagé → un sous-dossier = un album.
   ════════════════════════════════════════════════════════════ */

const VERSION = '2.0';
const CFG = window.CONFIG || {};
const API = 'https://www.googleapis.com/drive/v3/files';
const KEY = String(CFG.API_KEY || '').trim();
const FOLDER = String(CFG.FOLDER_ID || '').trim();
// Mode « relais » (recommandé) : la clé Google reste dans un worker Cloudflare, jamais dans le site.
const WORKER = String(CFG.WORKER_URL || '').trim().replace(/\/+$/, '');
const configured = !!FOLDER && (WORKER ? /^https:\/\//.test(WORKER) : (!!KEY && !/^COLLEZ/i.test(KEY)));

// Mêmes adresses que l'application Android.
const audioUrl = (id) => `https://drive.usercontent.google.com/download?id=${id}&export=download`;
const thumbUrl = (id) => `https://drive.google.com/thumbnail?id=${id}&sz=w600`;
// Secours si l'adresse ci-dessus échoue (accepte aussi les requêtes Range : lecture et déplacement).
// `parent` : dossier qui contient le fichier (aide le relais à vérifier l'appartenance avec très peu d'appels à Google).
const apiMediaUrl = (id, parent) => (WORKER
  ? `${WORKER}/media/${id}${parent ? `?album=${encodeURIComponent(parent)}` : ''}`
  : `${API}/${id}?alt=media&key=${KEY}`);
// Dossier parent d'un album : lui-même, sauf pour un mp3 posé directement à la racine (un seul morceau, id du fichier).
const parentOf = (a) => (a && a.tracks && a.tracks.length === 1 && a.tracks[0].id === a.id ? FOLDER : a && a.id);

const SKIP_SECONDS = 15;

/* ───────── Icônes (Material) ───────── */
const svg = (d) => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${d}"/></svg>`;
const ICON = {
  grid: svg('M3 3h8v8H3V3zm10 0h8v8h-8V3zM3 13h8v8H3v-8zm10 0h8v8h-8v-8z'),
  list: svg('M3 14h4v-4H3v4zm0 5h4v-4H3v4zM3 9h4V5H3v4zm5 5h13v-4H8v4zm0 5h13v-4H8v4zM8 5v4h13V5H8z'),
  refresh: svg('M17.65 6.35A7.958 7.958 0 0012 4c-4.42 0-7.99 3.58-7.99 8s3.57 8 7.99 8c3.73 0 6.84-2.55 7.73-6h-2.08A5.99 5.99 0 0112 18c-3.31 0-6-2.69-6-6s2.69-6 6-6c1.66 0 3.14.69 4.22 1.78L13 11h7V4l-2.35 2.35z'),
  search: svg('M15.5 14h-.79l-.28-.27A6.471 6.471 0 0016 9.5 6.5 6.5 0 109.5 16c1.61 0 3.09-.59 4.23-1.57l.27.28v.79l5 4.99L20.49 19l-4.99-5zm-6 0C7.01 14 5 11.99 5 9.5S7.01 5 9.5 5 14 7.01 14 9.5 11.99 14 9.5 14z'),
  clear: svg('M19 6.41L17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z'),
  sort: svg('M3 18h6v-2H3v2zM3 6v2h18V6H3zm0 7h12v-2H3v2z'),
  play: svg('M8 5v14l11-7z'),
  pause: svg('M6 19h4V5H6v14zm8-14v14h4V5h-4z'),
  prev: svg('M6 6h2v12H6zm3.5 6l8.5 6V6z'),
  next: svg('M6 18l8.5-6L6 6v12zM16 6v12h2V6h-2z'),
  back: svg('M20 11H7.83l5.59-5.59L12 4l-8 8 8 8 1.41-1.41L7.83 13H20v-2z'),
  replay: svg('M12 5V1L7 6l5 5V7c3.31 0 6 2.69 6 6s-2.69 6-6 6-6-2.69-6-6H4c0 4.42 3.58 8 8 8s8-3.58 8-8-3.58-8-8-8z'),
  music: svg('M20 2H8c-1.1 0-2 .9-2 2v12c0 1.1.9 2 2 2h12c1.1 0 2-.9 2-2V4c0-1.1-.9-2-2-2zm-2 5h-3v5.5c0 1.38-1.12 2.5-2.5 2.5S10 13.88 10 12.5s1.12-2.5 2.5-2.5c.57 0 1.08.19 1.5.51V5h4v2zM4 6H2v14c0 1.1.9 2 2 2h14v-2H4V6z'),
};

/* ───────── Utilitaires ───────── */
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const norm = (s) => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const natural = (a, b) => String(a).localeCompare(String(b), 'fr', { numeric: true, sensitivity: 'base' });
const plural = (n, w) => `${n} ${w}${n > 1 ? 's' : ''}`;

function fmtTime(sec) {
  sec = Number.isFinite(sec) && sec > 0 ? Math.floor(sec) : 0;
  const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
  const ss = String(s).padStart(2, '0');
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`;
}

// Toutes les clés sont préfixées : plusieurs applis hébergées sur le même « pseudo.github.io » partagent
// le même stockage, et ne doivent jamais se mélanger (bibliothèque, progression, réglages).
const NS = 'miskatonic_';
const store = {
  get(k, d = null) { try { const v = localStorage.getItem(NS + k); return v === null ? d : v; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(NS + k, v); } catch { /* stockage indisponible */ } },
  del(k) { try { localStorage.removeItem(NS + k); } catch { /* idem */ } },
  getJSON(k, d) { try { const v = localStorage.getItem(NS + k); return v ? JSON.parse(v) : d; } catch { return d; } },
  setJSON(k, v) { this.set(k, JSON.stringify(v)); },
};

let toastTimer = 0;
function toast(msg) {
  const el = $('toast');
  el.textContent = msg;
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.hidden = true; }, 4500);
}

/* ═════════════ Lecture des tags ID3 (titre, artiste, album, année) ═════════════ */

const synchsafe = (b, o) => ((b[o] & 0x7f) << 21) | ((b[o + 1] & 0x7f) << 14) | ((b[o + 2] & 0x7f) << 7) | (b[o + 3] & 0x7f);

function decodeText(d) {
  if (!d.length) return '';
  const enc = d[0];
  let body = d.subarray(1);
  let s = '';
  try {
    if (enc === 1 || enc === 2) {
      let le = true;
      if (enc === 1) {
        if (body[0] === 0xfe && body[1] === 0xff) { le = false; body = body.subarray(2); }
        else if (body[0] === 0xff && body[1] === 0xfe) { body = body.subarray(2); }
      } else { le = false; }
      s = new TextDecoder(le ? 'utf-16le' : 'utf-16be').decode(body);
    } else if (enc === 3) {
      s = new TextDecoder('utf-8').decode(body);
    } else {
      s = new TextDecoder('windows-1252').decode(body);
    }
  } catch { s = ''; }
  return s.replace(/^\ufeff/, '').split('\u0000')[0].trim();
}

function parseID3(b) {
  const out = { title: '', artist: '', albumArtist: '', album: '', year: '' };
  if (b.length < 10 || b[0] !== 0x49 || b[1] !== 0x44 || b[2] !== 0x33) return out;
  const ver = b[3];
  const flags = b[5];
  const tagEnd = Math.min(10 + synchsafe(b, 6), b.length);
  let p = 10;
  if (flags & 0x40) { // en-tête étendu
    if (ver === 4) p += synchsafe(b, p);
    else if (ver === 3) p += 4 + (((b[p] << 24) | (b[p + 1] << 16) | (b[p + 2] << 8) | b[p + 3]) >>> 0);
  }
  const idLen = ver === 2 ? 3 : 4;
  const hdrLen = ver === 2 ? 6 : 10;
  const map = ver === 2
    ? { TT2: 'title', TP1: 'artist', TP2: 'albumArtist', TAL: 'album', TYE: 'year' }
    : { TIT2: 'title', TPE1: 'artist', TPE2: 'albumArtist', TALB: 'album', TYER: 'year', TDRC: 'year' };

  while (p + hdrLen <= tagEnd) {
    if (b[p] === 0) break; // remplissage
    const id = String.fromCharCode(...b.subarray(p, p + idLen));
    let size;
    if (ver === 2) size = (b[p + 3] << 16) | (b[p + 4] << 8) | b[p + 5];
    else if (ver === 4) size = synchsafe(b, p + 4);
    else size = ((b[p + 4] << 24) | (b[p + 5] << 16) | (b[p + 6] << 8) | b[p + 7]) >>> 0;
    const start = p + hdrLen;
    const end = start + size;
    if (size <= 0 || end > tagEnd) break; // trame tronquée (souvent une grosse image) : on s'arrête
    const key = map[id];
    if (key && !out[key]) {
      const t = decodeText(b.subarray(start, end));
      if (key === 'year') out.year = (t.match(/\d{4}/) || [''])[0];
      else out[key] = t;
    }
    p = end;
  }
  return out;
}

/** Lit seulement le début du fichier (si le serveur ignorait « Range », on coupe la lecture). */
async function fetchRange(url, n) {
  const res = await fetch(url, { headers: { Range: `bytes=0-${n - 1}` } });
  if (!res.ok) throw new Error(`http ${res.status}`);
  const reader = res.body.getReader();
  const chunks = [];
  let got = 0;
  while (got < n) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    got += value.length;
  }
  try { await reader.cancel(); } catch { /* déjà fermé */ }
  const buf = new Uint8Array(Math.min(got, n));
  let o = 0;
  for (const c of chunks) {
    const take = Math.min(c.length, buf.length - o);
    buf.set(c.subarray(0, take), o);
    o += take;
    if (o >= buf.length) break;
  }
  return buf;
}

/** null = échec de lecture (on réessaiera) ; objet = lecture faite (éventuellement vide). */
async function readTags(id, parent) {
  try {
    const url = apiMediaUrl(id, parent);
    let buf = await fetchRange(url, 256 * 1024);
    if (buf.length >= 10 && buf[0] === 0x49 && buf[1] === 0x44 && buf[2] === 0x33) {
      const size = synchsafe(buf, 6) + 10;
      const cap = 2 * 1024 * 1024;
      if (size > buf.length && buf.length < cap) buf = await fetchRange(url, Math.min(size, cap));
    }
    return parseID3(buf);
  } catch { return null; }
}

/* ═════════════ Accès au dossier Drive ═════════════ */

class NetworkError extends Error {}

async function driveJSON(url) {
  let res;
  try { res = await fetch(url); } catch { throw new NetworkError('connexion impossible'); }
  if (res.ok) return res.json();
  let detail = '';
  try { detail = (await res.json()).error.message; } catch { /* corps non JSON */ }
  const msg = {
    400: `clé API refusée (${detail})`,
    403: `accès refusé (${detail})`,
    404: `dossier introuvable${detail ? ' (' + detail + ')' : ''} : vérifiez qu\'il est partagé « à toute personne disposant du lien »`,
  }[res.status] || `erreur ${res.status} (${detail})`;
  throw new Error(msg);
}

async function listFolder(parentId) {
  const out = [];
  let token = null;
  do {
    const p = WORKER
      ? new URLSearchParams({ parent: parentId })
      : new URLSearchParams({
        q: `'${parentId}' in parents and trashed=false`,
        fields: 'nextPageToken,files(id,name,mimeType,createdTime,modifiedTime)',
        pageSize: '1000',
        key: KEY,
      });
    if (token) p.set('pageToken', token);
    const j = await driveJSON(WORKER ? `${WORKER}/list?${p}` : `${API}?${p}`);
    out.push(...(j.files || []));
    token = j.nextPageToken || null;
  } while (token);
  return out;
}

const isDir = (f) => f.mimeType === 'application/vnd.google-apps.folder';
const isAudio = (f) => !isDir(f) && ((f.mimeType || '').startsWith('audio/') || /\.(mp3|m4a)$/i.test(f.name || ''));
const isImage = (f) => !isDir(f) && ((f.mimeType || '').startsWith('image/') || /\.(jpe?g|png|webp)$/i.test(f.name || ''));
const baseName = (n) => String(n || '').replace(/\.[^.]*$/, '');

async function pool(items, n, fn) {
  const res = new Array(items.length);
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => {
    while (i < items.length) { const k = i++; res[k] = await fn(items[k]); }
  }));
  return res;
}

// Cache des tags : évite de relire les mp3 inchangés à chaque actualisation.
let tagCache = store.getJSON('tags_v1', {});
const tagSeen = new Set();

async function getTags(doc, parent) {
  const key = `${doc.id}@${doc.modifiedTime}`;
  tagSeen.add(key);
  if (tagCache[key]) return tagCache[key];
  const t = await readTags(doc.id, parent);
  if (t) { tagCache[key] = t; return t; }
  return { title: '', artist: '', albumArtist: '', album: '', year: '' };
}

function saveTagCache() {
  const kept = {};
  for (const k of tagSeen) if (tagCache[k]) kept[k] = tagCache[k];
  tagCache = kept;
  store.setJSON('tags_v1', kept);
}

async function scanAlbum(folder) {
  const docs = await listFolder(folder.id);
  const audio = docs.filter(isAudio).sort((a, b) => natural(parseSecretName(baseName(a.name)).name, parseSecretName(baseName(b.name)).name));
  if (!audio.length) return null;

  const images = docs.filter(isImage);
  const cover = images.find((f) => baseName(f.name).toLowerCase() === 'cover') || images[0];

  const tagged = [];
  for (const doc of audio) tagged.push([doc, await getTags(doc, folder.id)]);

  const first = tagged[0][1];
  const artist = first.albumArtist || first.artist || 'Artiste inconnu';
  const year = tagged.map(([, t]) => t.year).find(Boolean) || '';
  const addedTime = [folder.createdTime, ...audio.map((a) => a.createdTime)].filter(Boolean).sort().pop() || '';

  // Titre de l'album = nom du dossier (sans « #motclé »), jamais les étiquettes des mp3.
  const fn = parseSecretName(folder.name);

  return {
    id: folder.id,
    secret: fn.secret,
    title: fn.name,
    artist,
    year,
    coverId: cover ? cover.id : null,
    addedTime,
    tracks: tagged.map(([doc, t]) => {
      const fnm = parseSecretName(baseName(doc.name));
      return {
        id: doc.id,
        title: t.title || fnm.name,
        artist: t.artist || artist,
        secret: fnm.secret,
      };
    }),
  };
}

async function scan() {
  tagSeen.clear();
  const root = await listFolder(FOLDER);
  const folders = root.filter(isDir);
  const rootAudio = root.filter(isAudio);
  const rootImages = root.filter(isImage);

  const folderAlbums = (await pool(folders, 3, scanAlbum)).filter(Boolean);

  // MP3 posés directement à la racine (sans sous-dossier) : une histoire d'un seul morceau.
  const singles = await pool(rootAudio, 3, async (a) => {
    const tags = await getTags(a, FOLDER);
    const sn = parseSecretName(baseName(a.name));
    const name = sn.name;
    const cover = rootImages.find((i) => baseName(i.name).toLowerCase() === baseName(a.name).toLowerCase() || baseName(i.name).toLowerCase() === name.toLowerCase());
    const artist = tags.albumArtist || tags.artist || 'Artiste inconnu';
    const title = tags.title || name;
    return {
      id: a.id, title, artist, year: tags.year || '', secret: sn.secret,
      coverId: cover ? cover.id : null,
      addedTime: a.createdTime || a.modifiedTime || '',
      tracks: [{ id: a.id, title, artist }],
    };
  });

  saveTagCache();
  return [...folderAlbums, ...singles];
}

/* ═════════════ État de la bibliothèque ═════════════ */

let allAlbums = store.getJSON('library_v1', []);
let albums = [];
let scanning = false;
let lastScan = 0;
let errorMsg = '';
let query = '';
let sortOption = ['TITLE', 'ARTIST', 'DATE', 'YEAR'].includes(store.get('sort')) ? store.get('sort') : 'TITLE';
let viewMode = store.get('view') === 'LIST' ? 'LIST' : 'GRID';

/* ───────── Albums secrets ─────────
   Dans le Drive, un dossier dont le nom se termine par « #motclé » est secret (ex. « Le Grimoire #necronomicon »).
   Il n'apparaît qu'après avoir tapé exactement ce mot clé dans la barre de recherche, puis reste visible.
   Le mot clé n'est jamais conservé en clair dans l'appli : seule une empreinte l'est (simple discrétion, pas un coffre-fort). */
const SECRET_SUFFIX = /^(.*?)\s*#\s*([^#]+?)\s*$/;
/** « Titre #motclé » → { name: 'Titre', secret: empreinte } ; sans mot clé (ou « #3 » seul) → { name, secret: undefined }. */
function parseSecretName(raw) {
  const m = SECRET_SUFFIX.exec(String(raw || ''));
  if (!m || /^\d+$/.test(m[2]) || !m[1]) return { name: String(raw || ''), secret: undefined };
  return { name: m[1], secret: secretHash(m[2]) };
}
const secretKey = (w) => norm(w).replace(/\s+/g, ' ').trim();
function secretHash(w) {
  // empreinte cyrb53 (non cryptographique)
  const str = 'miskatonic:' + secretKey(w);
  let h1 = 0xdeadbeef, h2 = 0x41c6ce57;
  for (let i = 0; i < str.length; i++) {
    const c = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 2654435761);
    h2 = Math.imul(h2 ^ c, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
}
let unlocked = new Set(store.getJSON('secrets_v1', []));
const isHidden = (x) => !!x.secret && !unlocked.has(x.secret);
function applyVisibility() {
  albums = allAlbums
    .filter((a) => !isHidden(a))
    .map((a) => (a.tracks.some(isHidden) ? { ...a, tracks: a.tracks.filter((t) => !isHidden(t)) } : a))
    .filter((a) => a.tracks.length);
  // L'album en cours de lecture / affiché est remplacé par sa nouvelle version (pistes révélées), sans couper le son.
  const same = (old) => (old ? albums.find((a) => a.id === old.id) || old : old);
  if (player.album) {
    const cur = track();
    player.album = same(player.album);
    if (cur) { const i = player.album.tracks.findIndex((t) => t.id === cur.id); if (i >= 0) player.index = i; }
  }
  viewAlbum = same(viewAlbum);
}
function tryUnlock(text) {
  const key = secretKey(text);
  if (!key) return false;
  const h = secretHash(key);
  if (unlocked.has(h) || !allAlbums.some((a) => a.secret === h || a.tracks.some((t) => t.secret === h))) return false;
  unlocked.add(h);
  store.setJSON('secrets_v1', [...unlocked]);
  const n = allAlbums.filter((a) => a.secret === h || a.tracks.some((t) => t.secret === h)).length;
  applyVisibility();
  query = '';
  $('search').value = '';
  $('clearBtn').hidden = true;
  toast(n > 1 ? `${n} archives secrètes révélées` : 'Une archive secrète est révélée');
  if (!$('player').hidden) renderPlayerMeta();
  return true;
}

function displayedAlbums() {
  const q = norm(query.trim());
  const filtered = !q ? albums.slice() : albums.filter((a) =>
    norm(a.title).includes(q) || norm(a.artist).includes(q) || a.tracks.some((t) => norm(t.title).includes(q)));
  if (sortOption === 'ARTIST') {
    filtered.sort((a, b) => natural(a.artist, b.artist) || natural(a.title, b.title));
  } else if (sortOption === 'YEAR') {
    // Chronologique (année inscrite dans les mp3) ; sans année en dernier ; à égalité, ordre alphabétique.
    const yr = (a) => (/^\d{4}$/.test(a.year) ? Number(a.year) : Infinity);
    filtered.sort((a, b) => (yr(a) === yr(b) ? natural(a.title, b.title) : yr(a) - yr(b)));
  } else if (sortOption === 'DATE') {
    filtered.sort((a, b) => String(b.addedTime).localeCompare(String(a.addedTime)));
  } else {
    filtered.sort((a, b) => natural(a.title, b.title));
  }
  return filtered;
}

/* ───────── Écran de chargement (logo + lumière tamisée oscillante) ─────────
   Affiché au lancement et lors d'une actualisation manuelle ; jamais pour les
   actualisations automatiques au retour dans l'appli (pour ne pas masquer la lecture). */
const LOADER_MIN_MS = 1500;
let loaderOn = false;
let loaderSince = 0;
let loaderHideTimer = 0;
let loaderCapTimer = 0;

function showLoader(capMs = 0) {
  const el = $('loader');
  clearTimeout(loaderHideTimer);
  clearTimeout(loaderCapTimer);
  if (!loaderOn) {
    loaderOn = true;
    loaderSince = Date.now();
    el.hidden = false;
    void el.offsetWidth; // relance la transition d'apparition
    el.classList.add('on');
  }
  if (capMs) loaderCapTimer = setTimeout(hideLoader, capMs);
}

function hideLoader() {
  if (!loaderOn) return;
  clearTimeout(loaderCapTimer);
  clearTimeout(loaderHideTimer);
  const wait = Math.max(0, LOADER_MIN_MS - (Date.now() - loaderSince)); // laisse voir l'animation
  loaderHideTimer = setTimeout(() => {
    loaderOn = false;
    $('loader').classList.remove('on');
  }, wait);
}

async function refresh(force = false, { overlay = false } = {}) {
  if (!configured || scanning) return;
  if (!force && Date.now() - lastScan < 10000) return;
  scanning = true;
  if (overlay) showLoader();
  renderToolbar();
  try {
    allAlbums = await scan();
    store.setJSON('library_v1', allAlbums);
    applyVisibility();
    errorMsg = '';
    lastScan = Date.now();
  } catch (e) {
    if (e instanceof NetworkError) {
      errorMsg = albums.length
        ? 'Hors connexion ou dossier injoignable : liste enregistrée affichée.'
        : 'Impossible de lire le dossier : connexion impossible';
    } else {
      errorMsg = `Impossible de lire le dossier : ${e.message || 'erreur inconnue'}`;
    }
  } finally {
    scanning = false;
    renderToolbar();
    renderContent();
    hideLoader();
  }
}

/* ═════════════ Affichage de la bibliothèque ═════════════ */

function coverHTML(album, cls = '') {
  return album.coverId
    ? `<img class="cover ${cls}" loading="lazy" decoding="async" alt="" data-cid="${esc(album.coverId)}" data-aid="${esc(parentOf(album) || '')}" src="${esc(thumbUrl(album.coverId))}">`
    : `<div class="cover ph ${cls}"></div>`;
}

// Pochette introuvable : on tente l'adresse API, puis une icône.
document.addEventListener('error', (e) => {
  const img = e.target;
  if (!(img instanceof HTMLImageElement) || !img.dataset.cid) return;
  if (!img.dataset.stage) {
    img.dataset.stage = '1';
    img.src = apiMediaUrl(img.dataset.cid, img.dataset.aid);
  } else {
    const ph = document.createElement('div');
    ph.className = `${img.className} ph`;
    img.replaceWith(ph);
  }
}, true);

function renderToolbar() {
  const vb = $('viewBtn');
  vb.innerHTML = viewMode === 'GRID' ? ICON.list : ICON.grid;
  vb.setAttribute('aria-label', viewMode === 'GRID' ? 'Afficher en liste' : 'Afficher en grille');

  const rb = $('refreshBtn');
  rb.innerHTML = ICON.refresh;
  rb.classList.toggle('spin', scanning);
  rb.disabled = scanning;
  rb.hidden = !configured;
  $('sort').value = sortOption;
  $('clearBtn').hidden = !query;
}

function metaLine(a) {
  return [a.year, plural(a.tracks.length, 'titre')].filter(Boolean).join(' · ');
}

function renderContent() {
  const content = $('content');
  const notice = $('notice');
  notice.hidden = !errorMsg || !albums.length;
  notice.textContent = errorMsg;

  if (!configured) {
    $('count').textContent = '';
    content.innerHTML = '<p class="empty">Archives non configurées.\nRenseignez la clé API et l\'identifiant du dossier Drive dans config.js (voir README.md).</p>';
    return;
  }
  if (!albums.length) {
    $('count').textContent = '';
    content.innerHTML = `<p class="empty">${scanning ? 'Lecture du dossier…' : esc(errorMsg || 'Aucune histoire trouvée dans le dossier Drive.')}</p>`;
    return;
  }

  const list = displayedAlbums();
  $('count').textContent = plural(list.length, 'histoire');
  if (!list.length) {
    content.innerHTML = `<p class="empty">Aucun résultat pour « ${esc(query)} »</p>`;
    return;
  }

  const last = !query ? albums.find((a) => a.id === store.get('last_album')) : null;
  const resume = last
    ? `<button class="resume" type="button" data-resume="${esc(last.id)}">${coverHTML(last)}
         <span class="txt"><span class="lbl">Reprendre la lecture</span><div class="t mq"><span class="mq-in">${esc(last.title)}</span></div></span>${ICON.play}</button>`
    : '';

  const items = viewMode === 'GRID'
    ? `<div class="grid">${list.map((a) => `
        <button class="card" type="button" data-open="${esc(a.id)}">
          ${coverHTML(a)}
          <div class="t">${esc(a.title)}</div>
          <div class="a">${esc(a.artist)}</div>
          <div class="m">${esc(metaLine(a))}</div>
        </button>`).join('')}</div>`
    : `<div class="list">${list.map((a) => `
        <button class="row" type="button" data-open="${esc(a.id)}">
          ${coverHTML(a)}
          <span class="txt"><div class="t">${esc(a.title)}</div><div class="a">${esc(a.artist)}</div><div class="m">${esc(metaLine(a))}</div></span>
        </button>`).join('')}</div>`;

  content.innerHTML = resume + items;
  fitMarquee();
}

/* ═════════════ Lecteur ═════════════ */

const audio = $('audio');
const player = { album: null, index: 0, finished: false };
let viewAlbum = null;   // album affiché sur l'écran de lecture (peut différer de celui qui joue)
let pendingSeek = 0;
let srcStage = 0;
let dragging = false;
let lastPosState = 0;

const track = () => (player.album ? player.album.tracks[player.index] : null);

/* Progression : une position mémorisée par MORCEAU (tp_<id> = « position|durée » en ms), plus un repère
   « dernier morceau écouté » par album (p_<album>) qui sert au bandeau « Reprendre la lecture ». */
const LS_PREFIX = 'miskatonic_';
const DONE_RATIO = 0.97;
const tpCache = new Map();
let legacyP = null;           // anciennes positions « par album » (p_<album> = pos|morceau), reprises au passage
let ready = false;            // vrai quand le morceau chargé a ses métadonnées (la position du lecteur est alors fiable)

function legacyPos(id) {
  if (!legacyP) {
    legacyP = new Map();
    try {
      for (let k = 0; k < localStorage.length; k++) {
        const key = localStorage.key(k);
        if (!key || !key.startsWith(LS_PREFIX + 'p_')) continue;
        const raw = localStorage.getItem(key) || '';
        const sep = raw.indexOf('|');
        const pos = Number(raw.slice(0, sep));
        if (sep > 0 && Number.isFinite(pos) && pos > 0) legacyP.set(raw.slice(sep + 1), pos);
      }
    } catch { /* stockage indisponible */ }
  }
  return legacyP.get(id) || 0;
}
function getTP(id) {
  if (tpCache.has(id)) return tpCache.get(id);
  let v = null;
  const raw = store.get('tp_' + id);
  if (raw) {
    const [p, dd] = raw.split('|').map(Number);
    if (Number.isFinite(p) && p >= 0) v = { pos: p, dur: Number.isFinite(dd) ? dd : 0 };
  } else {
    const lp = legacyPos(id);
    if (lp) v = { pos: lp, dur: 0 };
  }
  tpCache.set(id, v);
  return v;
}
function setTP(id, posMs, durMs) {
  const v = { pos: Math.max(0, Math.floor(posMs)), dur: Math.max(0, Math.floor(durMs)) };
  tpCache.set(id, v);
  store.set('tp_' + id, `${v.pos}|${v.dur}`);
}
const isDone = (v) => !!v && v.dur > 0 && v.pos >= v.dur * DONE_RATIO;
/** Où reprendre ce morceau (secondes) : sa propre position, ou le début s'il est terminé ou à peine commencé. */
function startPosFor(t) {
  const v = t && getTP(t.id);
  return v && !isDone(v) && v.pos > 3000 ? v.pos / 1000 : 0;
}

function saveProgress() {
  const a = player.album, t = track();
  if (!a || !t || player.finished) return;
  if (!ready && !pendingSeek) return;           // le lecteur montre encore l'ancien morceau : on n'écrit rien
  const posMs = Math.floor((ready ? audio.currentTime : pendingSeek) * 1000);
  const old = getTP(t.id);
  const durMs = Number.isFinite(audio.duration) && ready ? Math.floor(audio.duration * 1000) : (old ? old.dur : 0);
  store.set(`p_${a.id}`, `${posMs}|${t.id}`);
  store.set('last_album', a.id);
  if (posMs > 0 || old) setTP(t.id, posMs, durMs);
}
function loadProgress(albumId) {
  const raw = store.get(`p_${albumId}`);
  if (!raw) return null;
  const sep = raw.indexOf('|');
  if (sep < 0) return null;
  const pos = Number(raw.slice(0, sep));
  return Number.isFinite(pos) ? { pos, trackId: raw.slice(sep + 1) } : null;
}

/* Affichage de la progression d'un morceau */
function fmtLen(sec) {
  sec = Math.max(0, Math.round(sec));
  const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60);
  if (h) return `${h} h ${String(m).padStart(2, '0')} min`;
  if (m) return `${m} min`;
  return `${sec} s`;
}
function progressInfo(t, live) {
  const isLive = live && player.album && track() && track().id === t.id && ready && Number.isFinite(audio.duration);
  const v = isLive ? { pos: audio.currentTime * 1000, dur: audio.duration * 1000 } : getTP(t.id);
  if (!v || v.pos <= 0) return null;
  if (isDone(v)) return { pct: 100, text: 'Terminé' };
  if (v.dur > 0) {
    const pct = Math.min(99, Math.round((v.pos / v.dur) * 100));
    return { pct, text: `Écouté ${fmtLen(v.pos / 1000)} · reste ${fmtLen((v.dur - v.pos) / 1000)} · ${pct} %` };
  }
  return { pct: 0, text: `Reprise à ${fmtTime(v.pos / 1000)}` };
}
function progressHTML(t, live) {
  const p = progressInfo(t, live);
  return p ? `<span class="pbar"><i style="width:${p.pct}%"></i></span><span class="ptxt">${esc(p.text)}</span>` : '';
}
const listedAlbum = () => viewAlbum;
function setMarquee(el, text) {
  el.classList.add('mq');
  el.innerHTML = `<span class="mq-in">${esc(text)}</span>`;
}
/** Titres trop longs : défilement horizontal aller-retour (animation CSS), seulement si le texte dépasse. */
function fitMarquee() {
  requestAnimationFrame(() => document.querySelectorAll('.mq').forEach((el) => {
    const inner = el.firstElementChild;
    if (!inner) return;
    el.classList.remove('run');
    if (!el.clientWidth) return;                     // élément caché : mesuré plus tard
    const over = inner.scrollWidth - el.clientWidth;
    if (over > 2) {
      el.style.setProperty('--mq-d', `-${over + 8}px`);
      el.style.setProperty('--mq-t', `${Math.max(6, over / 28 + 4).toFixed(1)}s`);
      el.classList.add('run');
    }
  }));
}
window.addEventListener('resize', fitMarquee);
if (document.fonts && document.fonts.ready) document.fonts.ready.then(fitMarquee);

function renderTrackList() {
  const a = listedAlbum();
  if (!a) { $('tracks').innerHTML = ''; return; }
  const here = player.album && player.album.id === a.id;
  $('tracks').innerHTML = a.tracks.map((x, i) => `
    <li class="${here && i === player.index ? 'cur' : ''}"><button type="button" data-track="${i}">
      <span class="n">${i + 1}</span>
      <span class="tb"><span class="tt mq"><span class="mq-in">${esc(x.title)}</span></span><span class="pg" data-pg="${i}">${progressHTML(x, true)}</span></span></button></li>`).join('');
}
let lastRowUpdate = 0;
function updateTrackRowLive(force = false) {
  const a = listedAlbum();
  if (!a || !player.album || player.album.id !== a.id || player.index < 0) return;
  const now = Date.now();
  if (!force && now - lastRowUpdate < 1000) return;
  lastRowUpdate = now;
  const el = document.querySelector(`[data-pg="${player.index}"]`);
  const t = track();
  if (el && t) el.innerHTML = progressHTML(t, true);
}

function loadTrack(i, startSec = 0, autoplay = true) {
  saveProgress();                               // mémorise le morceau qu'on quitte
  const t = player.album.tracks[i];
  player.index = i;
  player.finished = false;
  ready = false;
  srcStage = 0;
  pendingSeek = startSec;
  store.set(`p_${player.album.id}`, `${Math.floor(startSec * 1000)}|${t.id}`);
  store.set('last_album', player.album.id);
  audio.src = audioUrl(t.id);
  renderPlayerMeta();
  updateMediaSession();
  if (autoplay) audio.play().catch(() => { /* bloqué par le navigateur : l'utilisateur appuiera sur lecture */ });
}

/** Ouvre un album : on affiche ses morceaux, rien ne se lance tant qu'on n'a pas choisi un morceau. */
function openAlbum(album) { showPlayer(album); }

/** Bandeau « Reprendre la lecture » : relance le dernier morceau là où on l'avait laissé. */
function resumeAlbum(album) {
  showPlayer(album);
  const loaded = player.album && player.album.id === album.id && track() && !player.finished;
  if (loaded) { if (audio.paused) audio.play().catch(() => {}); return; }
  const saved = loadProgress(album.id);
  const idx = Math.max(saved ? album.tracks.findIndex((t) => t.id === saved.trackId) : -1, 0);
  saveProgress();                 // mémorise le morceau de l'album qu'on quitte
  ready = false;
  player.album = album;
  store.set('last_album', album.id);
  loadTrack(idx, startPosFor(album.tracks[idx]) || (saved && saved.trackId === album.tracks[idx].id ? saved.pos / 1000 : 0), true);
}

const skip = (sec) => {
  if (!audio.src) return;
  const d = Number.isFinite(audio.duration) ? audio.duration : Infinity;
  audio.currentTime = Math.max(0, Math.min(d, audio.currentTime + sec));
};
const prevTrack = () => { if (player.album && player.index > 0) loadTrack(player.index - 1, startPosFor(player.album.tracks[player.index - 1]), true); };
const nextTrack = () => { if (player.album && player.index < player.album.tracks.length - 1) loadTrack(player.index + 1, startPosFor(player.album.tracks[player.index + 1]), true); };
const togglePlay = () => { if (!audio.src) return; if (audio.paused) audio.play().catch(() => {}); else audio.pause(); };

/* Rendu de l'écran de lecture */
function renderPlayerMeta() {
  const a = viewAlbum;
  if (!a) return;
  const playingHere = !!(player.album && player.album.id === a.id && track());
  const t = playingHere ? track() : null;
  setMarquee($('albumTitle'), a.title);
  $('playerCover').innerHTML = coverHTML(a);
  $('transport').hidden = !playingHere;
  $('pickHint').hidden = playingHere;
  if (t) {
    $('trackTitle').textContent = t.title;
    $('trackMeta').textContent = [t.artist, a.year].filter(Boolean).join(' · ');
  }
  renderTrackList();
  updateProgressUI();
  updatePlayButton();
  renderMini();
  fitMarquee();
}

function updatePlayButton() {
  const playing = !audio.paused;
  const b = $('playBtn');
  b.innerHTML = playing ? ICON.pause : ICON.play;
  b.setAttribute('aria-label', playing ? 'Pause' : 'Lecture');
  const mp = $('miniPlay');
  mp.innerHTML = playing ? ICON.pause : ICON.play;
  mp.setAttribute('aria-label', playing ? 'Pause' : 'Lecture');
}

/* Mini-lecteur : visible sur la bibliothèque dès qu'une histoire est chargée */
let miniCoverKey = '';
function renderMini() {
  const box = $('mini');
  const a = player.album, t = track();
  const show = !!(a && t) && $('library').hidden === false;
  box.hidden = !show;
  document.body.classList.toggle('has-mini', show);
  if (!show) return;
  setMarquee($('miniTitle'), t.title);
  setMarquee($('miniSub'), a.title);
  const key = a.id + '|' + (a.coverId || '');
  if (key !== miniCoverKey) { miniCoverKey = key; $('miniCover').innerHTML = coverHTML(a); }
  updateMiniProgress();
  fitMarquee();
}
function updateMiniProgress() {
  const dur = Number.isFinite(audio.duration) ? audio.duration : 0;
  $('miniBar').style.width = dur ? Math.min(100, (audio.currentTime / dur) * 100) + '%' : '0%';
}


function updateProgressUI() {
  const dur = Number.isFinite(audio.duration) ? audio.duration : 0;
  const seek = $('seek');
  seek.max = String(Math.max(1, Math.floor(dur)));
  if (!dragging) {
    seek.value = String(Math.floor(audio.currentTime || 0));
    $('tCur').textContent = fmtTime(audio.currentTime);
  }
  $('tDur').textContent = fmtTime(dur);
  updateMiniProgress();
  updateTrackRowLive();
}

/* Commandes écran verrouillé / casque / notifications */
function updateMediaSession() {
  if (!('mediaSession' in navigator) || !player.album) return;
  const a = player.album, t = track();
  try {
    navigator.mediaSession.metadata = new MediaMetadata({
      title: t.title,
      artist: t.artist,
      album: a.title,
      artwork: a.coverId ? [{ src: thumbUrl(a.coverId), sizes: '600x600' }] : [],
    });
  } catch { /* non pris en charge */ }
}

function setupMediaSession() {
  if (!('mediaSession' in navigator)) return;
  const set = (action, fn) => { try { navigator.mediaSession.setActionHandler(action, fn); } catch { /* action non prise en charge */ } };
  set('play', () => audio.play().catch(() => {}));
  set('pause', () => audio.pause());
  set('previoustrack', prevTrack);
  set('nexttrack', nextTrack);
  set('seekbackward', () => skip(-SKIP_SECONDS));
  set('seekforward', () => skip(SKIP_SECONDS));
  set('seekto', (d) => { if (d && Number.isFinite(d.seekTime)) audio.currentTime = d.seekTime; });
}

function updatePositionState() {
  if (!('mediaSession' in navigator) || !navigator.mediaSession.setPositionState) return;
  const now = Date.now();
  if (now - lastPosState < 1000) return;
  lastPosState = now;
  if (!Number.isFinite(audio.duration) || audio.duration <= 0) return;
  try {
    navigator.mediaSession.setPositionState({
      duration: audio.duration,
      position: Math.min(audio.currentTime, audio.duration),
      playbackRate: audio.playbackRate || 1,
    });
  } catch { /* valeurs refusées */ }
}

/* Événements du lecteur audio */
audio.addEventListener('loadedmetadata', () => {
  ready = true;
  if (pendingSeek > 0) {
    try { audio.currentTime = Math.max(0, Math.min(pendingSeek, (audio.duration || pendingSeek) - 1)); } catch { /* ignoré */ }
  }
  pendingSeek = 0;
  updateProgressUI();
  lastPosState = 0;
  updatePositionState();
});
audio.addEventListener('durationchange', updateProgressUI);
audio.addEventListener('timeupdate', () => { updateProgressUI(); updatePositionState(); });
audio.addEventListener('play', () => {
  updatePlayButton();
  if ('mediaSession' in navigator) navigator.mediaSession.playbackState = 'playing';
});
audio.addEventListener('pause', () => {
  updatePlayButton();
  if ('mediaSession' in navigator) navigator.mediaSession.playbackState = 'paused';
  saveProgress();
  updateTrackRowLive(true);
});
audio.addEventListener('ended', () => {
  const a = player.album;
  if (!a) return;
  const cur = track();
  if (cur) { const dm = Number.isFinite(audio.duration) ? Math.floor(audio.duration * 1000) : ((getTP(cur.id) || {}).dur || 0); setTP(cur.id, dm, dm); updateTrackRowLive(true); }
  if (player.index < a.tracks.length - 1) {
    loadTrack(player.index + 1, startPosFor(a.tracks[player.index + 1]), true);
  } else {
    // Album terminé : la prochaine écoute repartira du début.
    store.del(`p_${a.id}`);
    player.finished = true;
    updatePlayButton();
  }
});
audio.addEventListener('error', () => {
  const t = track();
  if (!t || !audio.src) return;
  if (srcStage === 0) {
    // Premier essai échoué : on bascule sur l'adresse API, en gardant la position.
    srcStage = 1;
    pendingSeek = pendingSeek || audio.currentTime || 0;
    audio.src = apiMediaUrl(t.id, parentOf(player.album));
    audio.play().catch(() => {});
  } else {
    toast('Lecture impossible. Vérifiez la connexion internet.');
    updatePlayButton();
    explainFailure(t);
  }
});

// Aide au dépannage (mode relais) : demande au relais pourquoi le fichier n'est pas lisible.
async function explainFailure(t) {
  if (!WORKER) return;
  try {
    const r = await fetch(apiMediaUrl(t.id, parentOf(player.album)), { headers: { Range: 'bytes=0-0' } });
    if (r.ok) return;
    let msg = '';
    try { msg = (await r.json()).error.message || ''; } catch { /* corps non JSON */ }
    toast(`Lecture impossible (relais : erreur ${r.status}${msg ? ', ' + msg : ''}).`);
  } catch {
    toast('Lecture impossible : le relais est injoignable (vérifiez WORKER_URL et ALLOWED_ORIGIN).');
  }
}

// Position mémorisée toutes les 2 s : si l'appli est fermée, on reprend à quelques secondes près.
setInterval(() => { if (!audio.paused) saveProgress(); }, 2000);

/* ═════════════ Navigation ═════════════ */

let libraryScroll = 0;

function showPlayer(album) {
  if ($('player').hidden) {
    libraryScroll = window.scrollY;
    history.pushState({ player: true }, '');
  }
  viewAlbum = album;
  $('library').hidden = true;
  $('player').hidden = false;
  window.scrollTo(0, 0);
  renderPlayerMeta();
}

function showLibrary() {
  $('player').hidden = true;
  $('library').hidden = false;
  renderToolbar();
  renderContent();
  renderMini();
  fitMarquee();
  window.scrollTo(0, libraryScroll);
}

window.addEventListener('popstate', () => { if (!$('player').hidden) showLibrary(); });
$('backBtn').addEventListener('click', () => {
  if (history.state && history.state.player) history.back(); else showLibrary();
});

/* ═════════════ Branchements ═════════════ */

$('viewBtn').addEventListener('click', () => {
  viewMode = viewMode === 'GRID' ? 'LIST' : 'GRID';
  store.set('view', viewMode);
  renderToolbar();
  renderContent();
});
$('refreshBtn').addEventListener('click', () => refresh(true, { overlay: true }));
$('search').addEventListener('input', (e) => {
  query = e.target.value;
  $('clearBtn').hidden = !query;
  tryUnlock(query);
  renderContent();
});
$('clearBtn').addEventListener('click', () => {
  query = '';
  $('search').value = '';
  $('clearBtn').hidden = true;
  renderContent();
  $('search').focus();
});
$('sort').addEventListener('change', (e) => {
  sortOption = e.target.value;
  store.set('sort', sortOption);
  renderContent();
});

$('content').addEventListener('click', (e) => {
  const el = e.target.closest('[data-open],[data-resume]');
  if (!el) return;
  const album = albums.find((a) => a.id === (el.dataset.open || el.dataset.resume));
  if (!album) return;
  if (el.dataset.resume) resumeAlbum(album); else openAlbum(album);
});
$('tracks').addEventListener('click', (e) => {
  const el = e.target.closest('[data-track]');
  if (!el || !viewAlbum) return;
  const i = Number(el.dataset.track);
  if (player.album && player.album.id === viewAlbum.id) {
    if (i === player.index && audio.src && !player.finished) { togglePlay(); return; }
  } else {
    saveProgress();                 // mémorise le morceau de l'album qu'on quitte
    ready = false;
    player.album = viewAlbum;
    store.set('last_album', viewAlbum.id);
  }
  loadTrack(i, startPosFor(viewAlbum.tracks[i]), true);
});

$('playBtn').addEventListener('click', togglePlay);
$('miniPlay').addEventListener('click', togglePlay);
$('miniPrev').addEventListener('click', prevTrack);
$('miniNext').addEventListener('click', nextTrack);
$('miniBack').addEventListener('click', () => skip(-SKIP_SECONDS));
$('miniFwd').addEventListener('click', () => skip(SKIP_SECONDS));
$('miniOpen').addEventListener('click', () => { if (player.album) showPlayer(player.album); });
$('prevBtn').addEventListener('click', prevTrack);
$('nextBtn').addEventListener('click', nextTrack);
$('backSkipBtn').addEventListener('click', () => skip(-SKIP_SECONDS));
$('fwdSkipBtn').addEventListener('click', () => skip(SKIP_SECONDS));

const seek = $('seek');
seek.addEventListener('input', () => { dragging = true; $('tCur').textContent = fmtTime(Number(seek.value)); });
seek.addEventListener('change', () => {
  audio.currentTime = Number(seek.value);
  dragging = false;
  updateProgressUI();
});

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') saveProgress();
  else refresh(false);
});
window.addEventListener('pagehide', saveProgress);

/* ═════════════ Démarrage ═════════════ */

function init() {
  applyVisibility();
  $('version').textContent = 'Version ' + VERSION;
  $('searchIcon').innerHTML = ICON.search;
  $('clearBtn').innerHTML = ICON.clear;
  $('sortIcon').innerHTML = ICON.sort;
  $('backBtn').innerHTML = ICON.back;
  $('prevBtn').innerHTML = ICON.prev;
  $('nextBtn').innerHTML = ICON.next;
  $('miniPrev').innerHTML = ICON.prev;
  $('miniNext').innerHTML = ICON.next;
  $('miniBack').innerHTML = `${ICON.replay}<span class="n">${SKIP_SECONDS}</span>`;
  $('miniFwd').innerHTML = `${ICON.replay}<span class="n">${SKIP_SECONDS}</span>`;
  $('backSkipBtn').innerHTML = `${ICON.replay}<span class="n">${SKIP_SECONDS}</span>`;
  $('fwdSkipBtn').innerHTML = `${ICON.replay}<span class="n">${SKIP_SECONDS}</span>`;
  updatePlayButton();
  setupMediaSession();
  renderToolbar();
  renderContent();

  // Le logo est déjà visible (classe « on » dans la page). Avec une liste en cache, on le laisse au plus 2,5 s :
  // la mise à jour continue ensuite en arrière-plan ; sans cache, on attend la fin du premier chargement.
  loaderOn = true;
  loaderSince = Date.now();
  if (!configured) hideLoader();
  else {
    if (albums.length) loaderCapTimer = setTimeout(hideLoader, 2500);
    refresh(true);
  }

  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    navigator.serviceWorker.register('sw.js').catch(() => { /* hors HTTPS : sans impact */ });
  }
}
init();
