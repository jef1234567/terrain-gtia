/* Outil Berges : téléchargement des données (navigateur). Aucun calcul ici (voir moteur-berges.js).
   - IGN Géoplateforme, WFS BD TOPO : surfaces hydrographiques, tronçons de route (pages de 5 000 objets).
   - IGN Géoplateforme, calcul altimétrique (RGE ALTI, ressource ign_rge_alti_wld) : 5 requêtes par seconde au plus par adresse IP
     (documentation cartes.gouv.fr) → GET par lots de 200 points, 220 ms entre deux requêtes.
   - Hub'Eau Hydrométrie v2 : stations, dernière hauteur (mm) et dernier débit (l/s) temps réel.
   Rien de tout cela n'a pu être essayé depuis le conteneur de développement (services hors de sa liste d'accès) : à essayer sur PC / téléphone.
   Globale : DB. Le fetch utilisé est DB.fetch (remplaçable dans les tests). */
(function(){
"use strict";
const DB = window.DB = {fetch:(u, o) => fetch(u, o)};
const WFS = "https://data.geopf.fr/wfs/ows";
const ALTI = "https://data.geopf.fr/altimetrie/1.0/calcul/alti/rest/elevation.json";
const HUBEAU = "https://hubeau.eaufrance.fr/api/v2/hydrometrie";
const pause = ms => new Promise(r => setTimeout(r, ms));
DB.stop = false;
const arret = () => { if (DB.stop) throw new Error("Calcul arrêté."); };

async function json(u, o, essais = 3){
 let der;
 for (let k = 0; k < essais; k++) {
  arret();
  try {
   const r = await DB.fetch(u, o);
   if (r.status === 429) { der = new Error("service saturé (429)"); await pause(2000 * (k + 1)); continue; }
   if (!r.ok) throw new Error("HTTP " + r.status);
   return await r.json();
  } catch(e) { der = e; if (DB.stop) throw e; await pause(800 * (k + 1)); }
 }
 throw new Error((der && der.message) || "échec réseau");
}

/* BD TOPO par WFS : toutes les pages d'une couche sur la bbox [lonMin, latMin, lonMax, latMax] */
DB.wfs = async (couche, bbox, prog) => {
 const out = [], N = 5000;
 for (let start = 0; start < 200000; start += N) {
  const u = WFS + "?SERVICE=WFS&VERSION=2.0.0&REQUEST=GetFeature&TYPENAMES=" + encodeURIComponent(couche) +
   "&OUTPUTFORMAT=application%2Fjson&SRSNAME=EPSG:4326&COUNT=" + N + "&STARTINDEX=" + start +
   "&BBOX=" + [bbox[1], bbox[0], bbox[3], bbox[2]].join(",") + ",urn:ogc:def:crs:EPSG::4326";
  let j;
  try { j = await json(u); }
  catch(e) { throw new Error("BD TOPO (" + couche + ") : " + e.message + ". Service IGN injoignable ou refusé par le navigateur."); }
  const f = (j && j.features) || [];
  out.push(...f);
  if (prog) prog(out.length);
  if (f.length < N) break;
 }
 return out;
};

/* altitudes : pts = [{ll:[lon,lat]}…] → p.z (m, null si sans donnée)
   Requêtes GET simples, par lots de 200 points : un POST JSON déclenche une vérification préalable (CORS) que le service
   refuse depuis un autre site (constaté le 04/12/2026 : « Failed to fetch »). 5 requêtes par seconde au plus. */
DB.LOT_ALTI = 200;
DB.ATTENTES_ALTI = [2000, 5000, 10000, 20000];   // ms entre deux essais d'un même lot (coupure réseau, service qui freine)
const CACHE_ALTI = new Map();   // altitudes déjà reçues dans cette session (clé : lon|lat à 1e-6) → une reprise ne redemande rien
const cle = p => p.ll[0].toFixed(6) + "|" + p.ll[1].toFixed(6);
/* Un lot qui échoue après tous ses essais ne bloque plus l'analyse : ses points restent sans altitude (sites « sans donnée »)
   et sont comptés ; DB.altitudes rend le nombre de points manquants (bouton « Compléter le relief »). */
DB.altitudes = async (pts, prog) => {
 const LOT = DB.LOT_ALTI, aFaire = [];
 for (const p of pts) { const k = cle(p); if (CACHE_ALTI.has(k)) p.z = CACHE_ALTI.get(k); else aFaire.push(p); }
 let manquants = 0, fait = pts.length - aFaire.length;
 for (let i = 0; i < aFaire.length; i += LOT) {
  arret();
  const lot = aFaire.slice(i, i + LOT);
  const u = ALTI + "?resource=ign_rge_alti_wld&delimiter=%7C&zonly=true&indent=false" +
   "&lon=" + lot.map(p => p.ll[0].toFixed(6)).join("%7C") + "&lat=" + lot.map(p => p.ll[1].toFixed(6)).join("%7C");
  let j = null;
  for (let e = 0; e <= DB.ATTENTES_ALTI.length; e++) {
   arret();
   try { j = await json(u, undefined, 1); break; }
   catch(x) {
    if (DB.stop) throw x;
    if (e === DB.ATTENTES_ALTI.length) break;
    const t = DB.ATTENTES_ALTI[e];
    if (prog) prog(fait, pts.length, "lot " + (i / LOT + 1) + " : " + x.message + ", nouvel essai dans " + Math.round(t / 1000) + " s…");
    await pause(t);
   }
  }
  if (!j) { lot.forEach(p => { p.z = null; }); manquants += lot.length; }
  else {
   const el = j.elevations || j.elevation || [];
   lot.forEach((p, k) => { let v = el[k]; if (v && typeof v === "object") v = v.z; p.z = (typeof v === "number" && v > -1000) ? v : null; if (p.z != null) CACHE_ALTI.set(cle(p), p.z); });
  }
  fait += lot.length;
  if (prog) prog(fait, pts.length, manquants ? manquants + " points sans relief (lots en échec)" : "");
  await pause(220);
 }
 return manquants;
};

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
