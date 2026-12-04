/* Outil Berges : téléchargement des données (navigateur). Aucun calcul ici (voir moteur-berges.js).
   - IGN Géoplateforme, WFS BD TOPO : surfaces hydrographiques, tronçons de route (pages de 5 000 objets).
   - IGN Géoplateforme, calcul altimétrique (LiDAR HD ign_lidar_hd_mnt_mono_wld, puis RGE ALTI ign_rge_alti_wld
     pour les trous) : 5 requêtes par seconde au plus par adresse IP → GET par lots de 200 points, 250 ms (600 ms après un échec) entre deux requêtes.
   - Hub'Eau Hydrométrie v2 : stations, dernière hauteur (mm) et dernier débit (l/s) temps réel.
   Formes des réponses vérifiées le 04/12/2026 (audit : appels réels) ; essais complets seulement sur téléphone (le conteneur n'atteint pas ces services).
   Globale : DB. Le fetch utilisé est DB.fetch (remplaçable dans les tests). */
(function(){
"use strict";
const DB = window.DB = {fetch:(u, o) => fetch(u, o)};
const WFS = "https://data.geopf.fr/wfs/ows";
const ALTI = "https://data.geopf.fr/altimetrie/1.0/calcul/alti/rest/elevation.json";
const HUBEAU = "https://hubeau.eaufrance.fr/api/v2/hydrometrie";
DB.stop = false;
let ctrl = null;   // AbortController des requêtes en cours (Arrêter coupe tout de suite)
const arret = () => { if (DB.stop) throw new Error("Calcul arrêté."); };
/* pause interruptible par Arrêter (contrôle toutes les 200 ms) */
const pause = ms => new Promise(r => { const fin = Date.now() + ms; const t = () => (DB.stop || Date.now() >= fin) ? r() : setTimeout(t, Math.min(200, fin - Date.now())); t(); });
DB.arreter = () => { DB.stop = true; if (ctrl) try { ctrl.abort(); } catch(e) {} };
DB.demarrer = () => { DB.stop = false; ctrl = typeof AbortController !== "undefined" ? new AbortController() : null; };

async function json(u, o, essais = 3){
 let der;
 for (let k = 0; k < essais; k++) {
  arret();
  try {
   const r = await DB.fetch(u, Object.assign({}, o, ctrl ? {signal:ctrl.signal} : {}));
   if (r.status === 429) { der = new Error("service saturé (429)"); if (k + 1 < essais) await pause(2000 * (k + 1)); continue; }
   if (!r.ok) throw new Error("HTTP " + r.status);
   return await r.json();
  } catch(e) { der = e; if (DB.stop) throw new Error("Calcul arrêté."); if (k + 1 < essais) await pause(800 * (k + 1)); }
 }
 throw new Error((der && der.message) || "échec réseau");
}

/* BD TOPO par WFS : toutes les pages d'une couche sur la bbox [lonMin, latMin, lonMax, latMax] */
DB.wfs = async (couche, bbox, prog) => {
 const out = [], N = 5000, vus = new Set();   // pagination non garantie stable côté serveur (PagingIsTransactionSafe = FALSE) : tri + dédoublonnage
 for (let start = 0; start < 200000; start += N) {
  const u = WFS + "?SERVICE=WFS&VERSION=2.0.0&REQUEST=GetFeature&TYPENAMES=" + encodeURIComponent(couche) +
   "&OUTPUTFORMAT=application%2Fjson&SRSNAME=EPSG:4326&SORTBY=cleabs&COUNT=" + N + "&STARTINDEX=" + start +
   "&BBOX=" + [bbox[1], bbox[0], bbox[3], bbox[2]].join(",") + ",urn:ogc:def:crs:EPSG::4326";
  let j;
  try { j = await json(u); }
  catch(e) { throw new Error("BD TOPO (" + couche + ") : " + e.message + ". Service IGN injoignable ou refusé par le navigateur."); }
  const f = (j && j.features) || [];
  for (const x of f) { const k = x.id || (x.properties && x.properties.cleabs); if (k && vus.has(k)) continue; if (k) vus.add(k); out.push(x); }
  if (prog) prog(out.length, j && j.numberMatched);
  if (f.length < N || (j && j.numberMatched && start + N >= j.numberMatched)) break;
 }
 return out;
};

/* altitudes : pts = [{ll:[lon,lat]}…] → p.z (m, null si sans donnée)
   Requêtes GET simples, par lots de 200 points : un POST JSON déclenche une vérification préalable (CORS) que le service
   refuse depuis un autre site (constaté le 04/12/2026 : « Failed to fetch »). 5 requêtes par seconde au plus. */
DB.LOT_ALTI = 200;
DB.ATTENTES_ALTI = [3000, 10000, 30000, 60000];   // ms entre deux essais d'un même lot. Une saturation du service arrive au navigateur
                                                  // sans statut (« Failed to fetch », réponse d'erreur sans en-tête CORS) : on ralentit franchement.
DB.ESPACEMENT_ALTI = 250;                         // ms entre deux lots ; passe à 600 après un échec (limite publiée : 5 requêtes/s par IP)
/* ressources : LiDAR HD (MNT interpolé, plus fin sur les berges, couverture encore partielle) puis RGE ALTI pour les points sans donnée */
DB.RESSOURCES_ALTI = ["ign_lidar_hd_mnt_mono_wld", "ign_rge_alti_wld"];
const CACHE_ALTI = new Map();   // altitudes déjà reçues dans cette session (clé : lon|lat à 1e-6) → une reprise ne redemande rien
const cle = p => p.ll[0].toFixed(6) + "|" + p.ll[1].toFixed(6);
/* Un lot qui échoue après tous ses essais ne bloque pas l'analyse : ses points restent sans altitude (sites « sans donnée »)
   et sont comptés ; DB.altitudes rend le nombre de points manquants (bouton « Compléter le relief »).
   p.src : ressource qui a donné l'altitude. */
DB.PARALLELE_ALTI = 3;   // lots simultanés ; un créneau de départ toutes les ESPACEMENT_ALTI ms garde le débit sous 5 requêtes/s
DB.altitudes = async (pts, prog) => {
 let espace = DB.ESPACEMENT_ALTI, prochain = 0;
 const creneau = async () => { const t = Math.max(Date.now(), prochain); prochain = t + espace; await pause(t - Date.now()); };
 for (const p of pts) { const k = cle(p); if (CACHE_ALTI.has(k)) { const c = CACHE_ALTI.get(k); p.z = c.z; p.src = c.src; } }
 for (let r = 0; r < DB.RESSOURCES_ALTI.length; r++) {
  const res = DB.RESSOURCES_ALTI[r], aFaire = pts.filter(p => !CACHE_ALTI.has(cle(p)) && !p.nd);
  if (!aFaire.length) break;
  const etape = DB.RESSOURCES_ALTI.length > 1 ? (r ? "RGE ALTI, compléments" : "LiDAR HD") : "";
  const lots = []; for (let i = 0; i < aFaire.length; i += DB.LOT_ALTI) lots.push(aFaire.slice(i, i + DB.LOT_ALTI));
  let suivant = 0, faits = 0, coupes = 0, msg = "";
  const un = async (lot, num) => {
   const u = ALTI + "?resource=" + res + "&delimiter=%7C&zonly=true&indent=false" +
    "&lon=" + lot.map(p => p.ll[0].toFixed(6)).join("%7C") + "&lat=" + lot.map(p => p.ll[1].toFixed(6)).join("%7C");
   let j = null;
   for (let e = 0; e <= DB.ATTENTES_ALTI.length; e++) {
    arret(); await creneau(); arret();
    try { j = await json(u, undefined, 1); break; }
    catch(x) {
     if (DB.stop) throw x;
     espace = Math.max(espace, 600);
     if (e === DB.ATTENTES_ALTI.length) break;
     const t = DB.ATTENTES_ALTI[e];
     msg = "lot " + num + " (" + etape + ") : " + x.message + ", service saturé ou coupure : nouvel essai dans " + Math.round(t / 1000) + " s…";
     if (prog) prog(faits, aFaire.length, msg);
     await pause(t);
    }
   }
   if (!j) { coupes += lot.length; lot.forEach(p => { p.z = null; }); }
   else {
    const el = j.elevations || j.elevation || [];
    lot.forEach((p, k) => { let v = el[k]; if (v && typeof v === "object") v = v.z;
     if (typeof v === "number" && v > -1000) { p.z = v; p.src = res; CACHE_ALTI.set(cle(p), {z:v, src:res}); }
     else { p.z = null; if (r === DB.RESSOURCES_ALTI.length - 1) p.nd = true; } });   // sans donnée dans la dernière ressource : inutile de redemander
   }
   faits += lot.length;
   if (prog) prog(faits, aFaire.length, etape + (coupes ? " – " + coupes + " points coupés" : ""));
  };
  const travailleur = async () => { while (suivant < lots.length) { const n = suivant++; await un(lots[n], n + 1); } };
  await Promise.all(Array.from({length:Math.min(DB.PARALLELE_ALTI, lots.length)}, travailleur));
 }
 return pts.filter(p => p.z == null && !p.nd).length;
};
/* estimation de durée du relief (s) avant lancement : créneau de 250 ms, ≈ 0,8 s par requête, 3 en parallèle */
DB.dureeAlti = n => { const req = Math.ceil(n / DB.LOT_ALTI); return {req, s:Math.round(Math.max(req * DB.ESPACEMENT_ALTI / 1000, req * 0.8 / DB.PARALLELE_ALTI))}; };

/* Hub'Eau : stations en service autour de la zone (marge 10 km), triées par distance au centre */
DB.stations = async (bbox) => {
 const m = 0.13, b = [bbox[0] - m, bbox[1] - m * 0.7, bbox[2] + m, bbox[3] + m * 0.7].map(v => v.toFixed(4)).join(",");
 const j = await json(HUBEAU + "/referentiel/stations?format=json&size=100&en_service=true&bbox=" + b);
 const cx = (bbox[0] + bbox[2]) / 2, cy = (bbox[1] + bbox[3]) / 2, kx = Math.cos(cy * Math.PI / 180);
 return ((j && j.data) || []).filter(s => s.longitude_station != null).map(s => ({
  code:s.code_station, nom:s.libelle_station, cours:s.libelle_cours_eau || "", lon:s.longitude_station, lat:s.latitude_station,
  dist:Math.round(Math.hypot((s.longitude_station - cx) * kx, s.latitude_station - cy) * 111)}))
  .sort((p, q) => p.dist - q.dist);
};
/* dernière observation temps réel : grandeur "H" (→ m) ou "Q" (→ m³/s) */
DB.derniere = async (code, grandeur) => {
 const j = await json(HUBEAU + "/observations_tr?format=json&size=1&sort=desc&code_entite=" + encodeURIComponent(code) + "&grandeur_hydro=" + grandeur);
 const d = j && j.data && j.data[0];
 if (!d || d.resultat_obs == null) return null;
 return {v:d.resultat_obs / 1000, date:d.date_obs};
};
})();
