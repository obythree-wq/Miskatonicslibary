// Configuration de l'application web.
//
// FOLDER_ID  : identifiant du dossier Drive partagé « à toute personne disposant du lien »
//              (la partie après /folders/ dans l'adresse du dossier).
//
// Choisissez UN des deux modes :
//
//  A) Mode relais (recommandé, la clé Google n'est pas dans le dépôt public) :
//       WORKER_URL : adresse du worker Cloudflare, ex. "https://archives.votre-compte.workers.dev"
//       (voir cloudflare/GUIDE-CLOUDFLARE.md). Laissez API_KEY vide.
//
//  B) Mode direct (la clé est visible dans le dépôt : déconseillé) :
//       API_KEY    : clé API Google Drive restreinte à l'adresse du site (voir README.md).
//       Laissez WORKER_URL vide.
window.CONFIG = {
  FOLDER_ID: "1z2NncmSkZuqWggvqCzcTH8zdEiINB13N",
  WORKER_URL: "https://miskatonic.obythree.workers.dev",
  API_KEY: "",
};
