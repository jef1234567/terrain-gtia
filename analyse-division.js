"use strict";
/* analyse-division.js – FAITS DE TERRAIN de l'ÉCHELON DIVISION de l'outil Terrain (index.html), calculés sur la zone ouverte G
   (grille nx × ny, maille de 500 m, classes chenillé, roue et logistique) avec les paramètres P.
   Script classique chargé après moteur-terrain.js ; une seule globale : AD. Calcul pur (aucun DOM) : testé en Node (tests/division-terrain.js).

   Décision du propriétaire (01/12/2026) : l'analyse terrain Division ne contient QUE des FAITS, aucune déduction tactique.
   Ni couloirs de brigade ou de division, ni axes d'approche, ni fuseaux, ni itinéraires logistiques (MSR), ni zones clés : ces produits
   ont été retirés de l'outil Terrain. (Les couloirs de mobilité qui guident les axes ENNEMIS sont calculés par l'outil Ennemi lui-même,
   moteur-ennemi.js : ME.couloirsDiv ; rien n'en est affiché dans l'outil Terrain.)

   Faits, tous recalculés à l'ouverture de la zone (rien n'est ajouté au document terrain-gtia, sauf les seuils P.division) :
   - obstacles majeurs : coupures humides (cours d'eau infranchissables sans pont, par classe) avec leurs franchissements et la part de la zone
     isolée si les franchissements encore utilisables sont détruits ; plans d'eau ; massifs ; agglomérations ; lignes de hauteurs ;
   - compartiments de terrain : zones séparées par les coupures humides majeures, les plans d'eau, les massifs et les lignes de hauteurs
     (surface, dimensions, orientation géographique, part de GO par classe ; aucune orientation par rapport à un effort) ;
   - points hauts (ceux du moteur, P.vue) : altitude, PROÉMINENCE topographique du sommet (hauteur au-dessus du col le plus haut qui le relie
     à un terrain plus élevé, mesurée dans la zone), dénivelée sur les environs, part de la zone vue ;
   - faits complémentaires (mission 2, 01/12/2026) : relief (paliers hypsométriques adaptés à l'amplitude, lignes de crête, dénivelée locale
     ou commandement), réseaux (routes par classe, voies ferrées, gares, triages, nœuds routiers et ferroviaires avec leur nombre de branches),
     infrastructures (aérodromes et pistes, ports, barrages, seuils et digues avec la zone basse en aval d'un barrage, APPROXIMATIVE, lignes
     électriques), localités par emprise, littoral et zones humides (trait de côte, mer, marais, lagunes, deltas), cours d'eau par
     franchissabilité de chaque classe avec leurs ponts, gués et barrages, vues à longue portée depuis les points hauts.
     Ils viennent des faits de la zone (relief, couches) et des objets complémentaires du document v4 (G.objets = faits.objets_div) ;
     une zone sans ces objets (fichier v4 plus ancien) donne des listes vides, sans erreur ;
   - fiche de synthèse factuelle (texte copiable).
   TOUS les seuils de P.division sont FICTIFS : seuils de description pour une maille de 500 m, à calibrer (P.division._sources). */
const AD = (() => {

/* ---------- seuils (P.division) ---------- */
const DEF = {
 _sources:{
  seuils:"Seuils de description de l'échelon Division (longueur d'une coupure humide, surfaces des plans d'eau, massifs, agglomérations et compartiments, dénivelé et longueur des lignes de hauteurs, rayon de la dénivelée des points hauts) : valeurs FICTIVES, ordres de grandeur pour une maille de 500 m, à calibrer. Ce ne sont pas des valeurs doctrinales.",
  complements:"Faits complémentaires (relief, réseaux, infrastructures, localités, littoral, vues à longue portée) : nombre de paliers hypsométriques, creux et longueur minimale d'une ligne de crête, rayon de la dénivelée locale, rayon de regroupement des nœuds routiers, classes et surface minimale des localités, distance de la zone basse en aval d'un barrage, portée des vues à longue portée : valeurs FICTIVES (choix de description et d'affichage), à calibrer. Le rayon des nœuds ferroviaires (500 m) est fixé à la lecture des données OpenStreetMap (donnees-osm.js, RAYON_NOEUD_FER_M), FICTIF aussi."
 },
 longueur_min_coupure_km:10,              // FICTIF : longueur minimale d'une coupure humide dans la zone
 surface_min_plan_eau_km2:5,              // FICTIF
 surface_min_massif_km2:25,               // FICTIF
 surface_min_agglomeration_km2:2,         // FICTIF
 denivele_ligne_hauteurs_m:40,            // FICTIF : hauteur minimale au-dessus de l'altitude moyenne des environs
 rayon_ligne_hauteurs_m:3000,             // FICTIF : rayon des environs
 longueur_min_ligne_hauteurs_km:10,       // FICTIF
 surface_min_compartiment_km2:100,        // FICTIF
 rayon_denivelee_m:3000,                  // FICTIF : dénivelée d'un point haut = altitude − point le plus bas dans ce rayon
 // faits complémentaires (mission 2)
 nb_paliers_hypsometrie:10,               // FICTIF (affichage) : nombre de paliers visé ; le pas (5, 10, 20, 25, 50, 100… m) suit l'amplitude de la zone
 creux_min_crete_m:15,                    // FICTIF : une maille de crête dépasse d'au moins ce creux la moyenne des mailles à 1 km de part et d'autre
 longueur_min_crete_km:3,                 // FICTIF
 rayon_commandement_m:2000,               // FICTIF : dénivelée locale = altitude − point le plus bas dans ce rayon (carré)
 rayon_noeud_m:500,                       // FICTIF : nœud routier = carrefour (3 voies ou plus) ; branches = tronçons qui sortent de ce cercle
 surface_min_localite_km2:0.25,           // FICTIF : une maille de 500 m
 classes_localites_km2:[1, 5, 20],        // FICTIF : limites des classes d'emprise des localités (km²), croissantes
 distance_aval_barrage_m:10000,           // FICTIF : étendue maximale de la zone basse en aval d'un barrage (approximation, voir zoneAval)
 portee_vue_longue_m:30000                // FICTIF : portée des vues à longue portée depuis les points hauts (optiques lointaines), réglable
};
// réglages des anciennes versions (déductions tactiques retirées le 01/12/2026) : ignorés sans avertissement à la lecture d'une zone ancienne
const OBSOLETES = ["sens_effort", "nb_fuseaux", "classe_reference", "largeur_couloir_brigade_m", "surface_min_couloir_brigade_km2", "largeur_couloir_division_m",
 "surface_min_couloir_division_km2", "couloir_avec_slowgo", "pas_depart_axes_m", "nb_axes_max", "penalite_hors_couloir_axe", "nb_points_dominants",
 "nb_noeuds_routiers", "ecart_noeuds_routiers_m", "penalite_hors_route_msr"];
// bornes des réglages numériques [min, max, entier] (saisie par le JSON des paramètres) ; hors bornes : valeur par défaut reprise.
// Bornes de cohérence de l'outil (maille de 500 m, zone de 120 × 40 km), pas des valeurs doctrinales.
const BORNES = {rayon_ligne_hauteurs_m:[500, 20000], rayon_denivelee_m:[500, 20000], longueur_min_coupure_km:[0.5, 200], longueur_min_ligne_hauteurs_km:[0.5, 200],
 nb_paliers_hypsometrie:[4, 20, true], creux_min_crete_m:[1, 500], longueur_min_crete_km:[0.5, 100], rayon_commandement_m:[500, 20000], rayon_noeud_m:[50, 5000],
 surface_min_localite_km2:[0.25, 100], distance_aval_barrage_m:[500, 100000], portee_vue_longue_m:[1000, 150000]};
// valeur d'un réglage acceptée ? (clé connue, même type que le défaut, nombre fini dans ses bornes ; sans bornes : strictement positif)
function valide(k, v){
 if (k === "_sources" || !(k in DEF) || typeof v !== typeof DEF[k]) return false;
 if (Array.isArray(DEF[k])) return Array.isArray(v) && v.length === DEF[k].length && v.every((x, i) => typeof x === "number" && isFinite(x) && x > 0 && (!i || x > v[i-1]));
 if (typeof v !== "number") return true;
 if (!isFinite(v)) return false;
 if (!(k in BORNES)) return v > 0;
 const [lo, hi, entier] = BORNES[k];
 return v >= lo && v <= hi && (!entier || Number.isInteger(v));
}
// réglages de p.division écartés par parametres (clé inconnue, mauvais type, hors bornes) : [{cle, valeur, raison}] ; pour avertir l'utilisateur
// (les réglages retirés des anciennes versions, OBSOLETES, sont ignorés sans avertissement)
function ecarts(p){
 const d = p && p.division && typeof p.division === "object" ? p.division : {}, out = [];
 for (const k in d) { if (k === "_sources" || OBSOLETES.includes(k) || valide(k, d[k])) continue;
  const B = BORNES[k];
  out.push({cle:k, valeur:d[k], raison:!(k in DEF) ? "réglage inconnu" : Array.isArray(DEF[k]) ? `liste de ${DEF[k].length} nombres positifs croissants attendue` : typeof d[k] !== typeof DEF[k] ? "type attendu : " + (typeof DEF[k] === "number" ? "nombre" : typeof DEF[k] === "boolean" ? "vrai / faux" : "texte")
   : !B ? "nombre strictement positif attendu" : `attendu entre ${B[0]} et ${B[1]}${B[2] ? ", entier" : ""}`}); }
 return out;
}
// réglages complets : P.division complété par DEF (clés inconnues ou retirées ignorées, types et bornes contrôlés) ; ne modifie pas p
function parametres(p){
 const r = JSON.parse(JSON.stringify(DEF)), d = p && p.division && typeof p.division === "object" ? p.division : {};
 for (const k in d) if (valide(k, d[k])) r[k] = Array.isArray(d[k]) ? d[k].slice() : d[k];
 return r;
}
// pose P.division complet sur le jeu de paramètres p (P par défaut) ; à appeler après chaque changement de P sur une zone Division
function completer(p){ p = p || P; p.division = parametres(p); return p; }

/* ---------- outils de grille ---------- */
const dims = () => { const n = G.n, ny = G.ny || n; return {n, ny, N:n*ny, Nz:nbZone(G), km:G.cell/1000}; };
// rectangle orienté (moteur-terrain.js : G.masque) : maille dans la zone ? Sans orientation, toutes les mailles le sont (calculs inchangés)
const enZone = c => !G.masque || G.masque[c] === 1;
// composantes 4-connexes (les obstacles en diagonale d'une maille séparent) : étiquette par maille (0 = hors masque) et listes
function composantes4(mask){
 const {n, ny, N} = dims(), lab = new Int32Array(N), comps = [];
 for (let s = 0; s < N; s++) { if (!mask[s] || lab[s]) continue;
  const id = comps.length + 1, st = [s], cells = []; lab[s] = id;
  while (st.length) { const c = st.pop(); cells.push(c); const i = c % n, j = (c/n) | 0;
   if (i > 0 && mask[c-1] && !lab[c-1]) { lab[c-1] = id; st.push(c-1); }
   if (i < n-1 && mask[c+1] && !lab[c+1]) { lab[c+1] = id; st.push(c+1); }
   if (j > 0 && mask[c-n] && !lab[c-n]) { lab[c-n] = id; st.push(c-n); }
   if (j < ny-1 && mask[c+n] && !lab[c+n]) { lab[c+n] = id; st.push(c+n); } }
  comps.push(cells); }
 return {lab, comps};
}
// mailles traversées par une polyligne [[lon, lat], …] (échantillonnage au quart de maille) et longueur dans la zone (km)
function maillesLigne(g){
 const out = new Set(); let lg = 0;
 for (let q = 1; q < g.length; q++) { const d = distM(g[q-1], g[q]), st = Math.max(1, Math.ceil(d/(G.cell/4)));
  for (let s = 0; s <= st; s++) { const t = s/st, c = cellAt({lng:g[q-1][0] + (g[q][0] - g[q-1][0])*t, lat:g[q-1][1] + (g[q][1] - g[q-1][1])*t});
   if (c >= 0) { out.add(c); if (s < st) lg += d/st/1000; } } }
 return {cells:[...out], km:lg};
}
// distance (m) d'un point à une polyligne
function distLigne(ll, g){
 const kx = 111320*Math.cos(ll[1]*Math.PI/180), X = p => [p[0]*kx, p[1]*110574], P0 = X(ll); let bd = Infinity;
 for (let q = 1; q < g.length; q++) { const A = X(g[q-1]), B = X(g[q]), dx = B[0] - A[0], dy = B[1] - A[1], l2 = dx*dx + dy*dy;
  const u = l2 ? Math.max(0, Math.min(1, ((P0[0] - A[0])*dx + (P0[1] - A[1])*dy)/l2)) : 0; bd = Math.min(bd, Math.hypot(A[0] + u*dx - P0[0], A[1] + u*dy - P0[1])); }
 return bd;
}
// position lisible : kilomètres depuis le coin sud-ouest de la zone (x vers l'est, y vers le nord)
function posKm(lon, lat){ const b = G.b, {n, ny, km} = dims(); return [(lon - b.w)/(b.e - b.w)*n*km, (lat - b.s)/(b.n - b.s)*ny*km]; }

/* ---------- 1. obstacles majeurs ---------- */
// mer : composante d'eau dont la moitié au moins des mailles est à 0 m ou moins (le relief Terrarium donne la profondeur en mer, en négatif ;
// un lac est au-dessus de 0 m, sauf exception : polder, mer Morte, à vérifier sur la carte)
const estMer = cs => { let b = 0; for (const c of cs) if (G.el[c] <= 0) b++; return b >= cs.length/2; };
// franchissements (ponts sur un cours d'eau important, gués) à moins de max(300 m, 0,6 maille) des tracés g ([[lon, lat], …] par tronçon)
const procheTrace = (ll, g) => g.some(x => distLigne(ll, x) <= Math.max(300, G.cell*0.6));
function franchissementsDe(g){ const r = []; G.feats.forEach((f, i) => { if (((f.type === "pont" && f.maj) || f.type === "gue") && procheTrace([f.lon, f.lat], g)) r.push(i); }); return r; }
const OBS = {coupure:1, coupure_partielle:2, plan_eau:3, massif:4, agglomeration:5, crete:6};
// état d'un ouvrage saisi par l'utilisateur (G.coupe) : 0 intact, 1 détruit ou bloqué, 2 dégradé
const etatOuvrage = f => G.coupe && G.coupe[f] ? G.coupe[f] : 0;
const ETAT_LBL = {1:"détruit ou bloqué", 2:"dégradé"};
function obstacles(R){
 const {n, ny, N, km} = dims(), L = G.L, AR = armes(), mask = new Uint8Array(N), a2 = km*km;
 // coupures humides : cours d'eau regroupés par nom (tronçons OSM), verdict sans pont par classe, pondéré par la longueur
 const grp = new Map();
 (G.rivs || []).forEach((r, ri) => { const key = r.nm || r.id || "ri" + ri; if (!grp.has(key)) grp.set(key, []); grp.get(key).push(ri); });
 const coupures = [];
 for (const [, ris] of grp) {
  const cells = new Set(); let lg = 0; const no = Object.fromEntries(AR.map(k => [k, 0]));
  for (const ri of ris) { const r = G.rivs[ri], m = maillesLigne(r.g); m.cells.forEach(c => cells.add(c)); lg += m.km;
   for (const k of AR) if (!verdictEau(r, k).ok) no[k] += m.km; }
  if (lg < R.longueur_min_coupure_km) continue;
  const bloque = AR.filter(k => no[k] >= lg/2); if (!bloque.length) continue;
  const r0 = G.rivs[ris[0]], V = valeursEau(r0), g = ris.map(ri => G.rivs[ri].g);
  const ponts = franchissementsDe(g);
  // ponts_utilisables : franchissements ni détruits ni bloqués par l'utilisateur (un pont dégradé reste utilisable, plus lentement)
  coupures.push({nom:r0.nm || (r0.k === "c" ? "Canal sans nom" : "Cours d'eau sans nom"), canal:r0.k === "c", km:lg, largeur_m:V.largeur.v, profondeur_m:V.profondeur.v,
   origine:V.largeur.o, bloque, majeure:bloque.length === AR.length, ponts, ponts_utilisables:ponts.filter(f => etatOuvrage(f) !== 1), cells:[...cells], troncons:ris});
 }
 coupures.sort((a, b) => b.majeure - a.majeure || b.km - a.km);
 for (const c of coupures) for (const x of c.cells) if (!mask[x] || mask[x] > (c.majeure ? 1 : 2)) mask[x] = c.majeure ? OBS.coupure : OBS.coupure_partielle;
 // plans d'eau
 // (la mer n'est pas un plan d'eau : composante d'eau dont la moitié au moins des mailles est à 0 m ou moins, estMer)
 const eau = new Uint8Array(N); for (let c = 0; c < N; c++) eau[c] = L.eau[c] >= 0.5 && enZone(c);
 const plans = labelMask(eau).comps.filter(cs => cs.length*a2 >= R.surface_min_plan_eau_km2 && !estMer(cs)).map(cs => { cs.forEach(c => { if (!mask[c]) mask[c] = OBS.plan_eau; });
  const z = zoneInfo(cs); return {area:z.area, len:z.len, wid:z.wid, axe:z.axe, lon:z.lon, lat:z.lat, cells:cs}; });
 // massifs : mailles NO-GO pour la roue (couvert ou pente), d'un seul tenant, hors bâti
 const no = new Uint8Array(N), clR = G.cls.roue;
 for (let c = 0; c < N; c++) no[c] = clR[c] === 1 && L.bati[c] < 0.5;
 const massifs = labelMask(no).comps.filter(cs => cs.length*a2 >= R.surface_min_massif_km2).map(cs => {
  let f = 0, s = 0; for (const c of cs) { f += L.foret[c]; s += G.sl[c]; if (!mask[c]) mask[c] = OBS.massif; }
  const z = zoneInfo(cs), foret = f/cs.length >= 0.5;
  return {nature:foret ? "forestier" : "de relief", area:z.area, len:z.len, wid:z.wid, axe:z.axe, lon:z.lon, lat:z.lat, pente_moy:s/cs.length,
   classes:AR.map(k => [k, cs.filter(c => G.cls[k][c] === 1).length/cs.length]), cells:cs}; });
 // agglomérations : mailles bâties d'un seul tenant
 const bati = new Uint8Array(N); for (let c = 0; c < N; c++) bati[c] = L.bati[c] >= 0.5 && enZone(c);
 const agglos = labelMask(bati).comps.filter(cs => cs.length*a2 >= R.surface_min_agglomeration_km2).map(cs => { cs.forEach(c => { if (!mask[c]) mask[c] = OBS.agglomeration; });
  const z = zoneInfo(cs), routes = new Set(); for (const c of cs) for (const r of G.cellRoads.get(c) || []) routes.add(r);
  return {area:z.area, len:z.len, wid:z.wid, axe:z.axe, lon:z.lon, lat:z.lat, noeuds_routiers:routes.size, cells:cs}; }).sort((a, b) => b.area - a.area);
 // lignes de hauteurs : mailles qui dominent leurs environs (rayon_ligne_hauteurs_m) d'au moins denivele_ligne_hauteurs_m et sont au sommet
 // d'un profil transversal (plus hautes que les mailles à 1 km de part et d'autre dans au moins une direction), d'un seul tenant, allongées
 const el = G.el, rr = Math.max(2, Math.round(R.rayon_ligne_hauteurs_m/G.cell)), I = new Float64Array((n + 1)*(ny + 1)), Zm = G.masque;
 for (let j = 0; j < ny; j++) { let s = 0; for (let i = 0; i < n; i++) { s += Zm && !Zm[j*n + i] ? 0 : el[j*n + i]; I[(j+1)*(n+1) + i+1] = I[j*(n+1) + i+1] + s; } }
 // rectangle orienté : moyenne des environs sur les mailles de la zone seulement (nombre de mailles par somme cumulée du masque)
 const IZ = Zm ? new Float64Array((n + 1)*(ny + 1)) : null;
 if (IZ) for (let j = 0; j < ny; j++) { let s = 0; for (let i = 0; i < n; i++) { s += Zm[j*n + i]; IZ[(j+1)*(n+1) + i+1] = IZ[j*(n+1) + i+1] + s; } }
 const d1 = Math.max(1, Math.round(1000/G.cell)), crete = new Uint8Array(N), prom = new Float32Array(N);
 for (let j = 0; j < ny; j++) for (let i = 0; i < n; i++) { const c = j*n + i;
  const x0 = Math.max(0, i - rr), y0 = Math.max(0, j - rr), x1 = Math.min(n, i + rr + 1), y1 = Math.min(ny, j + rr + 1);
  if (IZ && !Zm[c]) continue;
  const m = (I[y1*(n+1) + x1] - I[y0*(n+1) + x1] - I[y1*(n+1) + x0] + I[y0*(n+1) + x0])/(IZ ? IZ[y1*(n+1) + x1] - IZ[y0*(n+1) + x1] - IZ[y1*(n+1) + x0] + IZ[y0*(n+1) + x0] : (x1 - x0)*(y1 - y0)); prom[c] = el[c] - m;
  if (prom[c] < R.denivele_ligne_hauteurs_m || L.eau[c] >= 0.5) continue;
  for (const [dx, dy] of [[1, 0], [0, 1], [1, 1], [1, -1]]) { const a = i + dx*d1, b = j + dy*d1, a2_ = i - dx*d1, b2 = j - dy*d1;
   if (a < 0 || b < 0 || a >= n || b >= ny || a2_ < 0 || b2 < 0 || a2_ >= n || b2 >= ny) continue;
   if (!enZone(b*n + a) || !enZone(b2*n + a2_)) continue;
   if (el[c] >= el[b*n + a] && el[c] >= el[b2*n + a2_]) { crete[c] = 1; break; } } }
 const cretes = labelMask(crete).comps.map(cs => Object.assign(zoneInfo(cs), {cs})).filter(z => z.len >= R.longueur_min_ligne_hauteurs_km && z.len >= 2.5*z.wid).map(z => {
  let hmax = -Infinity, cmax = -1, pm = 0; for (const c of z.cs) { pm += prom[c]; if (el[c] > hmax) { hmax = el[c]; cmax = c; } if (!mask[c] || mask[c] === OBS.massif) mask[c] = OBS.crete; }
  return {len:z.len, axe:z.axe, lon:z.lon, lat:z.lat, alt_max:hmax, sommet:cmax, commandement_m:pm/z.cs.length, cells:z.cs}; }).sort((a, b) => b.len - a.len);
 return {mask, coupures, plans, massifs, agglos, cretes};
}
// effet de la destruction (ou du blocage) de tous les franchissements d'une coupure : part de la zone isolée, par classe
// (mailles reliées au reste de la zone dans l'état actuel, coupures déjà saisies par l'utilisateur comprises, isolées après : seul l'effet
// propre de cette coupure est compté, pas celui des ouvrages déjà coupés ailleurs)
// (une classe qui passe la coupure à gué n'est pas isolée : 0 sans calcul ; G.coupe n'est modifié que le temps d'un calcul)
function* effetCoupuresEtapes(ob, a0, da){
 const {N, Nz} = dims(), AR = armes(), base = {}, nb = AR.length*(1 + ob.coupures.length); let q = 0;
 const pas = t => [t, a0 + da*(q++)/nb];
 for (const k of AR) { yield pas("Coupures humides : connexité dans l'état actuel, " + ARM_LBL[k].toLowerCase()); base[k] = composantes(k, false); }
 const sauve = G.coupe;
 for (const c of ob.coupures) { c.isole_pct = {};
  for (const k of AR) {
   yield pas(`Coupure « ${c.nom} » : ponts détruits, ${ARM_LBL[k].toLowerCase()}`);
   if (!c.ponts_utilisables.length) { c.isole_pct[k] = null; continue; }
   if (!c.bloque.includes(k)) { c.isole_pct[k] = 0; continue; }
   const cp = new Uint8Array(G.feats.length); if (sauve) cp.set(sauve); c.ponts.forEach(f => cp[f] = 1);
   let b; G.coupe = cp; try { b = composantes(k, false); } finally { G.coupe = sauve; }
   const a = base[k]; let s = 0; for (let x = 0; x < N; x++) if (a.root[x] === a.main && b.root[x] !== b.main) s++; c.isole_pct[k] = s/Nz*100; } }
}

/* ---------- 2. compartiments de terrain ---------- */
// zones séparées par les coupures humides majeures, plans d'eau, massifs et lignes de hauteurs ; décrites sans intention tactique
// (surface, dimensions, orientation géographique du grand axe, part de GO par classe)
function compartiments(ob, R){
 const {N, km} = dims(), barr = new Uint8Array(N), libre = new Uint8Array(N);
 for (let c = 0; c < N; c++) { const m = ob.mask[c]; barr[c] = m === OBS.coupure || m === OBS.plan_eau || m === OBS.massif || m === OBS.crete || G.L.eau[c] >= 0.5; libre[c] = !barr[c] && enZone(c); if (!enZone(c)) barr[c] = 0; }
 const {comps} = composantes4(libre), lab2 = new Uint8Array(N), liste = [];
 comps.map((cs, q) => ({cs, q})).filter(x => x.cs.length*km*km >= R.surface_min_compartiment_km2).sort((a, b) => b.cs.length - a.cs.length).forEach((x, i) => {
  if (i >= 250) return; const z = zoneInfo(x.cs); x.cs.forEach(c => lab2[c] = i + 1);
  liste.push({nom:"T" + (i + 1), area:z.area, len:z.len, wid:z.wid, axe:z.axe, lon:z.lon, lat:z.lat,
   go:Object.fromEntries(armes().map(k => [k, x.cs.filter(c => G.cls[k][c] === 3).length/x.cs.length*100]))}); });
 return {lab:lab2, liste, barriere:barr};
}

/* ---------- 3. points hauts : altitude, proéminence, dénivelée ---------- */
// proéminence topographique de chaque sommet de la grille (balayage des mailles par altitude décroissante, union de composantes 8-connexes) :
// hauteur d'un sommet au-dessus du col le plus haut par lequel il rejoint un terrain plus élevé ; le plus haut sommet d'une composante qui n'en
// rejoint aucune plus haute : hauteur au-dessus du point le plus bas de cette composante. Mesurée DANS LA ZONE (un col hors zone n'est pas vu).
// → {prom: Float32Array (NaN hors sommet), col: Float32Array (altitude du col), sommet(c) → sommet atteint en montant depuis c}
// Point haut (P.vue, moteur) : proéminence du sommet sur lequel il se trouve (à 1 km près), null s'il est sur un versant.
function proeminences(){
 const {n, ny, N} = dims(), el = G.el, ordre = new Uint32Array(N);
 for (let c = 0; c < N; c++) ordre[c] = c;
 ordre.sort((a, b) => el[b] - el[a] || a - b);
 const par = new Int32Array(N).fill(-1), pic = new Int32Array(N), bas = new Float32Array(N), prom = new Float32Array(N).fill(NaN), col = new Float32Array(N).fill(NaN);
 const racine = x => { while (par[x] !== x) { par[x] = par[par[x]]; x = par[x]; } return x; };
 for (let q = 0; q < N; q++) { const c = ordre[q], i = c % n, j = (c/n) | 0, rs = []; if (!enZone(c)) continue;   // hors zone : ignorée (par = -1)
  for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) { if (!di && !dj) continue; const a = i + di, b = j + dj;
   if (a < 0 || b < 0 || a >= n || b >= ny) continue; const v = b*n + a; if (par[v] < 0) continue; const r = racine(v); if (!rs.includes(r)) rs.push(r); }
  if (!rs.length) { par[c] = c; pic[c] = c; bas[c] = el[c]; continue; }
  rs.sort((x, y) => el[pic[y]] - el[pic[x]] || pic[x] - pic[y]);
  const r0 = rs[0]; par[c] = r0; bas[r0] = Math.min(bas[r0], el[c]);
  for (let k = 1; k < rs.length; k++) { const r = rs[k]; prom[pic[r]] = el[pic[r]] - el[c]; col[pic[r]] = el[c]; par[r] = r0; bas[r0] = Math.min(bas[r0], bas[r]); } }
 for (let c = 0; c < N; c++) if (par[c] === c) { prom[pic[c]] = el[pic[c]] - bas[c]; col[pic[c]] = bas[c]; }
 // sommet atteint en montant (plus forte pente montante entre les 8 voisines) ; s'arrête sur un sommet ou un plateau
 const sommet = c => { for (let s = 0; s < N; s++) { if (!isNaN(prom[c])) return c; const i = c % n, j = (c/n) | 0; let b = c;
   for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) { const a = i + di, y = j + dj; if (a < 0 || y < 0 || a >= n || y >= ny) continue; const v = y*n + a; if (enZone(v) && el[v] > el[b]) b = v; }
   if (b === c) return c; c = b; } return c; };
 return {prom, col, sommet};
}
function pointsHauts(R){
 const {n, ny} = dims(), el = G.el, Pr = proeminences(), rr = Math.max(1, Math.round(R.rayon_denivelee_m/G.cell));
 return (G.hp || []).map((h, q) => { const c = h.c, i = c % n, j = (c/n) | 0; let mn = Infinity;
  for (let y = Math.max(0, j - rr); y <= Math.min(ny - 1, j + rr); y++) for (let x = Math.max(0, i - rr); x <= Math.min(n - 1, i + rr); x++)
   if ((x - i)*(x - i) + (y - j)*(y - j) <= rr*rr && enZone(y*n + x)) mn = Math.min(mn, el[y*n + x]);
  // sommet atteint en montant : la proéminence n'est donnée que si le point est sur ce sommet ou tout près (1 km) ; sinon il est sur un
  // versant ou un replat (proéminence null)
  const s = Pr.sommet(c), [lon, lat] = cellLL(c), ds = distM(cellLL(c), cellLL(s)), surSommet = ds <= Math.max(1000, G.cell*1.5);
  const ps = surSommet && !isNaN(Pr.prom[s]) ? Pr.prom[s] : null;
  return {nom:"PH" + (q + 1), c, lon, lat, alt:el[c], sommet:s, alt_sommet:el[s], dist_sommet_m:ds, proeminence_m:ps, col_m:ps == null ? null : isNaN(Pr.col[s]) ? el[s] : Pr.col[s],
   denivelee_m:el[c] - mn, domine_1km_m:h.prom, vue_pct:h.pct}; });
}

/* ---------- 4. faits complémentaires (mission 2, 01/12/2026) ----------
   Tous FACTUELS : mesures sur le relief et les objets OpenStreetMap, sans jugement tactique. Objets : G.objets (faits.objets_div du document
   v4) ; une zone qui ne les a pas (document v4 plus ancien) donne des listes vides. Seuils et rayons FICTIFS (R, _sources.complements). */
const objets = k => G.objets && Array.isArray(G.objets[k]) ? G.objets[k] : [];
const dansCadre = (lon, lat) => { if (G.raccord) return dansZoneLL(G, lon, lat); if (G.cadre) return dansCadreOriente(G.cadre, lon, lat); const b = G.b; return lon >= b.w && lon <= b.e && lat >= b.s && lat <= b.n; };
// polyligne coupée à la zone : rectangle orienté (moteur-terrain.js : couperLignePoly), zone raccordée (couperLigneZone), sinon cadre de l'emprise
const couperZone = g => G.raccord ? couperLigneZone(g, G) : G.cadre ? couperLignePoly(g, anneauZone(G)) : couperAuCadre(g, G.b);
const longueurM = g => { let l = 0; for (let q = 1; q < g.length; q++) l += distM(g[q-1], g[q]); return l; };
const kmDansCadre = g => couperZone(g).reduce((s, l) => s + longueurM(l), 0)/1000;
// surface (km²) d'anneaux [[lon, lat], …] (projection locale, formule du lacet ; les anneaux sont des contours extérieurs)
function surfaceKm2(anneaux){ let s = 0;
 for (const r of anneaux) { if (r.length < 3) continue; const kx = 111320*Math.cos(r[0][1]*Math.PI/180); let a = 0;
  for (let q = 0; q < r.length; q++) { const p = r[q], u = r[(q + 1) % r.length]; a += p[0]*kx*u[1]*110574 - u[0]*kx*p[1]*110574; } s += Math.abs(a)/2; }
 return s/1e6; }
function dansAnneau(ll, r){ let d = false; for (let q = 0, p = r.length - 1; q < r.length; p = q++) { const a = r[q], b = r[p];
 if ((a[1] > ll[1]) !== (b[1] > ll[1]) && ll[0] < (b[0] - a[0])*(ll[1] - a[1])/(b[1] - a[1]) + a[0]) d = !d; } return d; }
const voisins8 = (c, f) => { const {n, ny} = dims(), i = c % n, j = (c/n) | 0;
 for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) { if (!di && !dj) continue; const a = i + di, b = j + dj; if (a >= 0 && b >= 0 && a < n && b < ny) f(b*n + a, di && dj ? Math.SQRT2 : 1); } };

/* 4.1 relief */
// paliers hypsométriques : pas « rond » (1, 2, 5, 10, 20, 25, 50, 100, 200, 250, 500, 1000 m) qui donne au plus R.nb_paliers_hypsometrie paliers
// sur l'amplitude de la zone (mer exclue) ; couleurs du vert (bas) au brun puis au blanc (haut), quel que soit le nombre de paliers
const RAMPE_HYPSO = [[26,150,65], [166,217,106], [255,255,191], [253,174,97], [166,97,26], [245,245,245]];
function couleurHypso(t){ const x = Math.max(0, Math.min(1, t))*(RAMPE_HYPSO.length - 1), q = Math.min(RAMPE_HYPSO.length - 2, Math.floor(x)), f = x - q, a = RAMPE_HYPSO[q], b = RAMPE_HYPSO[q + 1];
 return a.map((v, k) => Math.round(v + (b[k] - v)*f)); }
function hypsometrie(R){
 const el = G.el, N = el.length; let mn = Infinity, mx = -Infinity;
 for (let c = 0; c < N; c++) { if ((G.L.eau[c] >= 0.5 && el[c] <= 0) || !enZone(c)) continue; if (el[c] < mn) mn = el[c]; if (el[c] > mx) mx = el[c]; }
 if (!isFinite(mn)) { mn = 0; mx = 1; }
 const PAS = [1, 2, 5, 10, 20, 25, 50, 100, 200, 250, 500, 1000];
 const nbDe = p => Math.max(1, Math.ceil(mx/p) - Math.floor(mn/p));
 const pas = PAS.find(p => nbDe(p) <= R.nb_paliers_hypsometrie) || 1000, bas = Math.floor(mn/pas)*pas, nb = nbDe(pas);
 return {min:mn, max:mx, pas, bas, haut:bas + nb*pas, paliers:Array.from({length:nb}, (_, q) => ({de:bas + q*pas, a:bas + (q + 1)*pas, couleur:couleurHypso(nb > 1 ? q/(nb - 1) : 0.5)}))};
}
// indice du palier d'une altitude (-1 : mer, ou hors paliers)
function palier(H, c){ if ((G.L.eau[c] >= 0.5 && G.el[c] <= 0) || !enZone(c)) return -1; const q = Math.floor((G.el[c] - H.bas)/H.pas); return q < 0 ? 0 : q >= H.paliers.length ? H.paliers.length - 1 : q; }
// lignes de crête : mailles plus hautes que leurs deux voisines dans une direction (ouest-est, nord-sud ou diagonale) et qui dépassent d'au moins
// R.creux_min_crete_m la moyenne des mailles à 1 km de part et d'autre dans cette direction ; tracées en polylignes (plus long chemin de chaque
// groupe de mailles, puis branches), d'au moins R.longueur_min_crete_km
function lignesCrete(R){
 const {n, ny, N, km} = dims(), el = G.el, d = Math.max(1, Math.round(1000/G.cell)), m = new Uint8Array(N);
 for (let j = 0; j < ny; j++) for (let i = 0; i < n; i++) { const c = j*n + i; if (G.L.eau[c] >= 0.5 || !enZone(c)) continue;
  for (const [dx, dy] of [[1, 0], [0, 1], [1, 1], [1, -1]]) { const a = i + dx*d, b = j + dy*d, a2 = i - dx*d, b2 = j - dy*d;
   if (a < 0 || b < 0 || a >= n || b >= ny || a2 < 0 || b2 < 0 || a2 >= n || b2 >= ny) continue;
   if (!enZone(b*n + a) || !enZone(b2*n + a2) || !enZone((j + dy)*n + i + dx) || !enZone((j - dy)*n + i - dx)) continue;
   if (el[c] >= el[(j + dy)*n + i + dx] && el[c] >= el[(j - dy)*n + i - dx] && el[c] - (el[b*n + a] + el[b2*n + a2])/2 >= R.creux_min_crete_m) { m[c] = 1; break; } } }
 const lignes = [];
 for (const cs of labelMask(m).comps) {
  if (cs.length*km < R.longueur_min_crete_km/2) continue;
  const reste = new Set(cs);
  for (let tour = 0; tour < 8 && reste.size; tour++) {
   const bfs = s => { const dist = new Map([[s, 0]]), par = new Map(), file = [s]; let loin = s;
    for (let q = 0; q < file.length; q++) { const u = file[q]; voisins8(u, (v, w) => { if (reste.has(v) && !dist.has(v)) { dist.set(v, dist.get(u) + w); par.set(v, u); file.push(v); if (dist.get(v) > dist.get(loin)) loin = v; } }); }
    return {loin, dist, par}; };
   const a = bfs(reste.values().next().value).loin, B = bfs(a), lg = B.dist.get(B.loin)*km;
   if (lg < R.longueur_min_crete_km) break;
   const ch = []; for (let u = B.loin; u !== undefined; u = B.par.get(u)) ch.push(u);
   const pts = ch.map(c => cellLL(c)), lisse = pts.map((p, q) => q && q < pts.length - 1 ? [(pts[q-1][0] + 2*p[0] + pts[q+1][0])/4, (pts[q-1][1] + 2*p[1] + pts[q+1][1])/4] : p);
   let hm = -Infinity, s = 0; for (const c of ch) { hm = Math.max(hm, el[c]); s += el[c]; }
   lignes.push({g:lisse, len:lg, alt_max:hm, alt_moy:s/ch.length, lon:pts[ch.length >> 1][0], lat:pts[ch.length >> 1][1]});
   for (const c of ch) { reste.delete(c); voisins8(c, v => reste.delete(v)); }
  }
 }
 return lignes.sort((x, y) => y.len - x.len).slice(0, 80).map((l, q) => Object.assign(l, {nom:"C" + (q + 1)}));
}
// dénivelée locale (commandement) : altitude de la maille moins le point le plus bas du carré de rayon R.rayon_commandement_m (minimum glissant
// séparable, lignes puis colonnes) ; classes d'AFFICHAGE fixes (CLASSES_CMD, en m)
const CLASSES_CMD = [25, 50, 100, 200];
function commandement(R){
 const {n, ny, N} = dims(), el = G.el, r = Math.max(1, Math.round(R.rayon_commandement_m/G.cell)), t = new Float32Array(N), mn = new Float32Array(N), out = new Float32Array(N);
 const ez = G.masque ? Float32Array.from(el, (v, c) => G.masque[c] ? v : Infinity) : el;   // rectangle orienté : mailles hors zone ignorées
 for (let j = 0; j < ny; j++) for (let i = 0; i < n; i++) { let v = Infinity; for (let x = Math.max(0, i - r); x <= Math.min(n - 1, i + r); x++) v = Math.min(v, ez[j*n + x]); t[j*n + i] = v; }
 for (let j = 0; j < ny; j++) for (let i = 0; i < n; i++) { let v = Infinity; for (let y = Math.max(0, j - r); y <= Math.min(ny - 1, j + r); y++) v = Math.min(v, t[y*n + i]); mn[j*n + i] = v; }
 let mx = 0; for (let c = 0; c < N; c++) { out[c] = enZone(c) ? el[c] - mn[c] : 0; if (out[c] > mx) mx = out[c]; }
 return {val:out, max:mx, rayon_m:R.rayon_commandement_m};
}
const classeCmd = v => { let q = 0; while (q < CLASSES_CMD.length && v >= CLASSES_CMD[q]) q++; return q; };

/* 4.2 réseaux */
const CLASSES_ROUTE = [{k:"autoroute", re:/^motorway/, t:"Autoroute"}, {k:"voie_rapide", re:/^trunk/, t:"Voie rapide (trunk)"},
 {k:"principale", re:/^primary/, t:"Route nationale ou principale"}, {k:"secondaire", re:/^secondary/, t:"Route secondaire"}];
const classeRoute = hw => CLASSES_ROUTE.findIndex(x => x.re.test(hw || ""));
function reseaux(R){
 const routes = CLASSES_ROUTE.map(x => ({k:x.k, t:x.t, km:0, nb:0}));
 const adj = new Map(), pos = new Map(), noms = new Map(), cl = new Map();
 const lier = (a, b) => { if (!adj.has(a)) adj.set(a, new Set()); if (!adj.has(b)) adj.set(b, new Set()); adj.get(a).add(b); adj.get(b).add(a); };
 G.ways.forEach(w => { if (w.rail || !w.g || w.g.length < 2) return; const q0 = classeRoute(w.hw); if (q0 < 0) return;
  routes[q0].km += kmDansCadre(w.g); routes[q0].nb++;
  const key = q => w.nd ? "n" + w.nd[q] : w.g[q][0].toFixed(6) + "," + w.g[q][1].toFixed(6), nom = /_link$/.test(w.hw) ? "" : w.nm;
  for (let q = 0; q < w.g.length; q++) { const k = key(q); pos.set(k, w.g[q]); if (nom) { if (!noms.has(k)) noms.set(k, new Set()); noms.get(k).add(nom); }
   cl.set(k, Math.min(cl.has(k) ? cl.get(k) : 9, q0)); if (q) lier(key(q - 1), k); } });
 // nœuds routiers : carrefours de 3 voies ou plus, regroupés dans un cercle de R.rayon_noeud_m ; branches = tronçons qui sortent du cercle
 const cand = [...adj].filter(([k, s]) => s.size >= 3 && dansCadre(...pos.get(k))).sort((a, b) => b[1].size - a[1].size).map(x => x[0]), pris = new Set(), noeuds = [];
 for (const k0 of cand) { if (pris.has(k0)) continue; const c0 = pos.get(k0), dedans = new Set([k0]), pile = [k0];
  while (pile.length) { const u = pile.pop(); for (const v of adj.get(u)) if (!dedans.has(v) && distM(c0, pos.get(v)) <= R.rayon_noeud_m) { dedans.add(v); pile.push(v); } }
  let br = 0; const ns = new Set(); let c = 9;
  for (const u of dedans) { if (adj.get(u).size >= 3) pris.add(u); for (const v of adj.get(u)) if (!dedans.has(v)) br++; (noms.get(u) || []).forEach(x => ns.add(x)); c = Math.min(c, cl.get(u)); }
  if (br >= 3) noeuds.push({lon:c0[0], lat:c0[1], branches:br, voies:[...ns].sort().slice(0, 4), classe:CLASSES_ROUTE[c] ? CLASSES_ROUTE[c].k : ""}); }
 noeuds.sort((a, b) => b.branches - a.branches || CLASSES_ROUTE.findIndex(x => x.k === a.classe) - CLASSES_ROUTE.findIndex(x => x.k === b.classe));
 noeuds.forEach((x, q) => x.nom = "NR" + (q + 1));
 const fer = objets("fer"), km_fer = fer.reduce((s, l) => s + kmDansCadre(l.g), 0);
 const gares = objets("gares").filter(x => dansCadre(x.lon, x.lat)), triages = objets("triages").filter(x => dansCadre(x.lon, x.lat));
 const noeuds_fer = objets("noeuds_fer").filter(x => dansCadre(x.lon, x.lat)).map((x, q) => Object.assign({nom:"NF" + (q + 1)}, x));
 return {routes, noeuds, fer:{km:km_fer, electrifiee_km:fer.filter(l => l.electrifiee).reduce((s, l) => s + kmDansCadre(l.g), 0), gares, triages, noeuds:noeuds_fer}};
}

/* 4.3 infrastructures */
const REVETU = /^(asphalt|concrete|concrete:plates|concrete:lanes|paved|paving_stones|bitumen|tarmac)$/, NON_REVETU = /^(unpaved|gravel|fine_gravel|dirt|ground|earth|sand|compacted|grass_paver)$/;
const surfacePiste = s => REVETU.test(s || "") ? "revêtue" : s === "grass" ? "herbe" : NON_REVETU.test(s || "") ? "non revêtue" : "non renseignée";
// zone basse en aval d'un barrage (APPROXIMATIVE) : mailles reliées au pied du barrage par des mailles plus basses que la cote du plan d'eau,
// hors retenue et hors mer, à moins de R.distance_aval_barrage_m du barrage. Cote = altitude médiane des mailles de la retenue (relief au pas
// de 250 m), à défaut pied du barrage + hauteur OSM. Ce n'est PAS une zone d'inondation calculée : ni volume, ni débit, ni temps d'arrivée.
function zoneAval(o, R, eauLab){
 const {N} = dims(), el = G.el, cells = o.g ? maillesLigne(o.g).cells : [cellAt({lng:o.lon, lat:o.lat})].filter(c => c >= 0);
 if (!cells.length) return null;
 const ret = new Map(); for (const c of cells) { const f = x => { const l = eauLab[x]; if (l) ret.set(l, (ret.get(l) || 0) + 1); }; f(c); voisins8(c, f); }
 const lr = [...ret].sort((a, b) => b[1] - a[1])[0], dansRet = new Uint8Array(N); let cote = null, origine = "";
 if (lr) { const zs = []; for (let c = 0; c < N; c++) if (eauLab[c] === lr[0]) { dansRet[c] = 1; zs.push(el[c]); } zs.sort((a, b) => a - b); cote = zs[zs.length >> 1]; origine = "altitude médiane de la retenue"; }
 if (o.hauteur_m > 0) { let pied = Infinity; for (const c of cells) pied = Math.min(pied, el[c]); const h = pied + o.hauteur_m; if (cote == null) { cote = h; origine = "pied du barrage + hauteur OpenStreetMap"; } }
 if (cote == null) return {cote_m:null, origine:"cote inconnue (ni retenue cartographiée, ni hauteur)", cells:[], area_km2:0, alt_min:null};
 const vu = new Uint8Array(N), file = [], d0 = [o.lon, o.lat], ok = c => !vu[c] && !dansRet[c] && el[c] < cote && !(G.L.eau[c] >= 0.5 && el[c] <= 0) && distM(d0, cellLL(c)) <= R.distance_aval_barrage_m && enZone(c);
 for (const c of cells) { if (!dansRet[c] && ok(c)) { vu[c] = 1; file.push(c); } voisins8(c, v => { if (ok(v)) { vu[v] = 1; file.push(v); } }); }
 for (let q = 0; q < file.length; q++) voisins8(file[q], v => { if (ok(v)) { vu[v] = 1; file.push(v); } });
 let mn = Infinity; for (const c of file) mn = Math.min(mn, el[c]);
 return {cote_m:cote, origine, cells:file, area_km2:file.length*G.cell*G.cell/1e6, alt_min:file.length ? mn : null};
}
function infrastructures(R){
 const pistes = objets("pistes").filter(p => p.g && p.g.length > 1).map(p => Object.assign({}, p, {revetement:surfacePiste(p.surface), milieu:p.g[p.g.length >> 1]})), prise = new Set();
 const aerodromes = objets("aerodromes").filter(a => dansCadre(a.lon, a.lat)).map(a => {
  const ps = pistes.filter((p, q) => { const dedans = a.g ? dansAnneau(p.milieu, a.g) : distM([a.lon, a.lat], p.milieu) <= 2500; if (dedans) prise.add(q); return dedans; });
  return {nm:a.nm, type:a.type, militaire:a.militaire, lon:a.lon, lat:a.lat, g:a.g, pistes:ps, piste_max_m:ps.reduce((m, p) => Math.max(m, p.longueur_m), 0)}; });
 pistes.forEach((p, q) => { if (!prise.has(q) && dansCadre(...p.milieu)) aerodromes.push({nm:"", type:"piste seule", militaire:0, lon:p.milieu[0], lat:p.milieu[1], g:null, pistes:[p], piste_max_m:p.longueur_m}); });
 aerodromes.sort((a, b) => b.piste_max_m - a.piste_max_m).forEach((a, q) => a.nom = "AD" + (q + 1));
 const ports = []; for (const p of objets("ports")) { if (!dansCadre(p.lon, p.lat)) continue; const x = ports.find(y => distM([y.lon, y.lat], [p.lon, p.lat]) <= 2000);
  if (x) { x.nm = x.nm || p.nm; x.g = x.g || p.g; } else ports.push({nm:p.nm, lon:p.lon, lat:p.lat, g:p.g}); }
 ports.forEach((p, q) => p.nom = "PT" + (q + 1));
 const eau = new Uint8Array(G.el.length); for (let c = 0; c < eau.length; c++) eau[c] = G.L.eau[c] >= 0.5 && enZone(c); const eauLab = labelMask(eau).lab;
 const ouvrages = objets("ouvrages_eau").filter(o => dansCadre(o.lon, o.lat)).map((o, q) => Object.assign({}, o, {i:q, longueur_m:o.g ? Math.round(longueurM(o.g)) : null}, o.t === "barrage" ? {aval:zoneAval(o, R, eauLab)} : {}));
 const lignes = objets("lignes_ht").map(l => ({kv:l.kv, nm:l.nm, g:l.g, km:kmDansCadre(l.g)})).filter(l => l.km > 0);
 const parTension = {}; for (const l of lignes) parTension[l.kv] = (parTension[l.kv] || 0) + l.km;
 return {aerodromes, ports, ouvrages, lignes, parTension};
}

/* 4.4 localités : zones bâties d'un seul tenant, classées par emprise, nommées d'après les nœuds place=* (dans la zone bâtie ou à moins de 1 km) */
const RANG_LIEU = {city:0, town:1, village:2};
function localites(R){
 const {N, km} = dims(), b = new Uint8Array(N); for (let c = 0; c < N; c++) b[c] = G.L.bati[c] >= 0.5 && enZone(c);
 const {lab, comps} = labelMask(b), lieux = objets("lieux").filter(x => dansCadre(x.lon, x.lat)), pris = new Set(), K = R.classes_localites_km2;
 const out = comps.map((cs, q) => ({cs, q, area:cs.length*km*km})).filter(x => x.area >= R.surface_min_localite_km2).map(x => {
  const z = zoneInfo(x.cs), proche = o => distM([z.lon, z.lat], [o.l.lon, o.l.lat]) <= z.len*500 + 1500;   // tri grossier avant le calcul maille par maille
  const noms = lieux.map((l, q) => ({l, q, c:cellAt({lng:l.lon, lat:l.lat})})).filter(o => o.c >= 0 && (lab[o.c] === x.q + 1 || (proche(o) && x.cs.some(c => distM(cellLL(c), [o.l.lon, o.l.lat]) <= 1000))));
  noms.sort((a, c) => (RANG_LIEU[a.l.t] ?? 9) - (RANG_LIEU[c.l.t] ?? 9) || (c.l.population || 0) - (a.l.population || 0));
  noms.forEach(o => pris.add(o.q));
  let k = 0; while (k < K.length && x.area >= K[k]) k++;
  return {nom:noms.length ? noms[0].l.nm : "", autres:noms.slice(1, 4).map(o => o.l.nm).filter(Boolean), place:noms.length ? noms[0].l.t : "", population:noms.length ? noms[0].l.population : null,
   area:x.area, classe:k, lon:z.lon, lat:z.lat, cells:x.cs}; }).sort((a, c) => c.area - a.area);
 return {liste:out, sans_emprise:lieux.filter((_, q) => !pris.has(q)), classes:K};
}
const libelleClasseLoc = (k, K) => k === 0 ? `moins de ${K[0]} km²` : k >= K.length ? `${K[K.length - 1]} km² et plus` : `${K[k-1]} à ${K[k]} km²`;

/* 4.5 littoral et zones humides */
const TYPE_MARAIS = {marsh:"marais", reedbed:"roselière", saltmarsh:"pré salé", tidalflat:"vasière", swamp:"marécage boisé", bog:"tourbière", fen:"tourbière basse", wet_meadow:"prairie humide", mangrove:"mangrove", saltern:"marais salant"};
function littoral(){
 const {N, km} = dims(), cote = objets("cote"), cote_km = cote.reduce((s, l) => s + kmDansCadre(l), 0);
 const eau = new Uint8Array(N); for (let c = 0; c < N; c++) eau[c] = G.L.eau[c] >= 0.5 && enZone(c);
 const mer = labelMask(eau).comps.filter(estMer), mer_km2 = mer.reduce((s, cs) => s + cs.length*km*km, 0), merM = new Uint8Array(N); mer.forEach(cs => cs.forEach(c => merM[c] = 1));
 const marais = objets("marais").map(m => { const ll = centreAnn(m.g[0]); return {type:TYPE_MARAIS[m.t] || (m.t ? m.t : "zone humide"), nm:m.nm, g:m.g, area:surfaceKm2(m.g), lon:ll[0], lat:ll[1]}; }).filter(m => dansCadre(m.lon, m.lat));
 const lagunes = objets("lagunes").map(m => { const ll = centreAnn(m.g[0]); return {nm:m.nm, g:m.g, area:surfaceKm2(m.g), lon:ll[0], lat:ll[1]}; }).filter(m => dansCadre(m.lon, m.lat));
 // embouchures : extrémités de tronçons en mer ou à moins de 500 m du trait de côte ; un cours d'eau à deux embouchures ou plus (à plus de 300 m
 // l'une de l'autre) = delta (nombre de bras = nombre d'embouchures)
 const grp = new Map(); (G.rivs || []).forEach(r => { const k = r.nm || r.id; if (!grp.has(k)) grp.set(k, []); grp.get(k).push(r); });
 const enMer = ll => { const c = cellAt({lng:ll[0], lat:ll[1]}); return (c >= 0 && merM[c]) || cote.some(l => distLigne(ll, l) <= 500); };
 const embouchures = [];
 for (const [, rs] of grp) { const pts = [];
  for (const r of rs) for (const ll of [r.g[0], r.g[r.g.length - 1]]) if (dansCadre(...ll) && enMer(ll) && !pts.some(p => distM(p, ll) <= 300)) pts.push(ll);
  if (pts.length) embouchures.push({nom:rs[0].nm || "Cours d'eau sans nom", bras:pts.length, delta:pts.length >= 2, lon:pts.reduce((s, p) => s + p[0], 0)/pts.length, lat:pts.reduce((s, p) => s + p[1], 0)/pts.length, points:pts}); }
 return {cote_km, mer_km2, mer:merM, marais, lagunes, embouchures, deltas:embouchures.filter(e => e.delta)};
}
const centreAnn = r => { let x = 0, y = 0; for (const p of r) { x += p[0]; y += p[1]; } return [x/r.length, y/r.length]; };

/* 4.6 cours d'eau par franchissabilité : tous les cours d'eau (rivières et canaux OSM) de la zone, sans seuil de longueur ; classes qui ne
   passent pas sans pont (règle verdictEau du moteur, pondérée par la longueur comme les coupures humides) ; ponts, gués, barrages et seuils */
function coursEau(){
 const AR = armes(), grp = new Map(), ouv = objets("ouvrages_eau");
 (G.rivs || []).forEach((r, ri) => { const key = r.nm || r.id || "ri" + ri; if (!grp.has(key)) grp.set(key, []); grp.get(key).push(ri); });
 const out = [];
 for (const [, ris] of grp) {
  let lg = 0; const no = Object.fromEntries(AR.map(k => [k, 0]));
  for (const ri of ris) { const r = G.rivs[ri], l = kmDansCadre(r.g); lg += l; for (const k of AR) if (!verdictEau(r, k).ok) no[k] += l; }
  if (lg <= 0) continue;
  const g = ris.map(ri => G.rivs[ri].g), r0 = G.rivs[ris[0]], V = valeursEau(r0), fr = franchissementsDe(g);
  out.push({nom:r0.nm || (r0.k === "c" ? "Canal sans nom" : "Cours d'eau sans nom"), km:lg, largeur_m:V.largeur.v, profondeur_m:V.profondeur.v, bloque:AR.filter(k => no[k] >= lg/2), troncons:ris,
   ponts:fr.filter(f => G.feats[f].type === "pont"), gues:fr.filter(f => G.feats[f].type === "gue"),
   barrages:ouv.map((o, q) => [o, q]).filter(([o]) => o.t !== "digue" && procheTrace([o.lon, o.lat], g)).map(([, q]) => q)});
 }
 return out.sort((a, b) => b.bloque.length - a.bloque.length || b.km - a.km);
}
// catégorie d'affichage d'un cours d'eau selon les classes bloquées (3 classes de la Division)
function categorieFranch(bloque){
 const s = bloque.slice().sort().join(",");
 return s === "chenille,logistique,roue" ? "toutes" : s === "logistique,roue" ? "roue_log" : s === "logistique" ? "log" : !s ? "aucune" : "autre";
}

/* 4.7 vues à longue portée depuis les points hauts (portée R.portee_vue_longue_m, hauteurs d'observateur et de cible de P.vue) */
function* vuesLonguesEtapes(R, a0, da){
 const {N, Nz} = dims(), H = surfaceHeights(), cnt = new Uint8Array(N), hp = G.hp || [], pct = [];
 for (let q = 0; q < hp.length; q++) { yield [`Vues à longue portée : point haut ${q + 1}/${hp.length}`, a0 + da*q/Math.max(1, hp.length)];
  const vs = viewshed(hp[q].c, H, P.vue.hauteur_observateur_m, P.vue.hauteur_cible_m, R.portee_vue_longue_m); let s = 0;
  for (let c = 0; c < N; c++) if (vs[c] && enZone(c)) { s++; if (cnt[c] < 255) cnt[c]++; } pct.push(s/Nz*100); }
 let t = 0; for (let c = 0; c < N; c++) if (cnt[c]) t++;
 return {portee_m:R.portee_vue_longue_m, cnt, pct, pct_total:t/Nz*100};
}

/* ---------- analyse complète (générateur : rend la main entre les étapes) ---------- */
function* analyseEtapes(){   // [texte, avancement 0-1] ; chaque pas dure au plus quelques centaines de ms sur la zone de 240 × 80 mailles
 dimsG(); const t0 = Date.now(), R = parametres(P), res = {R};
 yield ["Obstacles majeurs", 0.03];
 res.obstacles = obstacles(R);
 yield* effetCoupuresEtapes(res.obstacles, 0.08, 0.5);
 yield ["Compartiments de terrain", 0.6];
 res.compartiments = compartiments(res.obstacles, R);
 yield ["Points hauts : proéminence et dénivelée", 0.65];
 res.pointsHauts = pointsHauts(R);
 yield ["Relief : paliers, lignes de crête, dénivelée locale", 0.7];
 res.relief = {hypso:hypsometrie(R), cretes:lignesCrete(R), commandement:commandement(R)};
 yield ["Réseaux routier et ferré", 0.75];
 res.reseaux = reseaux(R);
 yield ["Infrastructures", 0.8];
 res.infra = infrastructures(R);
 yield ["Localités, littoral, cours d'eau", 0.83];
 res.localites = localites(R); res.littoral = littoral(); res.coursEau = coursEau();
 res.vuesLongues = yield* vuesLonguesEtapes(R, 0.86, 0.13);
 res.pointsHauts.forEach((h, q) => h.vue_longue_pct = res.vuesLongues.pct[q]);
 res.ms = Date.now() - t0;
 G.div = res;
 return res;
}
function analyse(){ let r; const g = analyseEtapes(); while (!(r = g.next()).done); return r.value; }

/* ---------- fiche de synthèse factuelle (texte) ---------- */
// fmt : {mgrs(lon, lat, prec) → texte} (commun.js : CG.mgrs) ; à défaut, coordonnées en degrés décimaux
function fiche(fmt){
 const D = G.div || analyse(), R = D.R, AR = armes(), T = [], b = G.b, {n, ny, N, Nz, km} = dims();
 const nf = (v, d = 0) => (+v).toLocaleString("fr-FR", {minimumFractionDigits:d, maximumFractionDigits:d});
 const mg = (lon, lat) => fmt && fmt.mgrs ? fmt.mgrs(lon, lat, 4) : `${lat.toFixed(3)}° N ${lon.toFixed(3)}° E`;
 const lbl = k => ARM_LBL[k].split(" ")[0].toLowerCase();
 const ou = (lon, lat) => { const [x, y] = posKm(lon, lat); return `x ${nf(x)} km, y ${nf(y)} km, ${mg(lon, lat)}`; };
 const desF = f => { const F = G.feats[f]; return `${F.type === "pont" ? "pont" : F.type}${F.nm ? " « " + F.nm + " »" : ""}${etatOuvrage(f) ? " – " + ETAT_LBL[etatOuvrage(f)].toUpperCase() : ""} (${ou(F.lon, F.lat)})`; };
 T.push(`FICHE TERRAIN DIVISION (FAITS) – ${G.nom}`);
 if (G.cadre) T.push(`Zone de ${nf(G.cadre.front_m/1000)} km de front sur ${nf(G.cadre.profondeur_m/1000)} km de profondeur, ORIENTÉE : front face à l'azimut ${nf(G.cadre.orientation_deg, G.cadre.orientation_deg % 1 ? 1 : 0)}° (perpendiculaire au front), centrée sur ${mg(G.cadre.centre[0], G.cadre.centre[1])} ; maille ${G.cell} m ; analyse du ${G.date}. Calcul sur l'emprise nord-sud de ${nf(n*km)} × ${nf(ny*km)} km, mailles hors du rectangle masquées (${nf(Nz*km*km)} km² dans la zone). Positions : x vers l'est et y vers le nord depuis le coin sud-ouest de cette emprise.`);
 else if (G.raccord) T.push(`Zone RACCORDÉE de ${G.raccord.sources.length} zones voisines (${G.raccord.sources.map(s => "« " + s.nom + " »").join(", ")}), calculée d'un bloc sur l'emprise nord-sud de ${nf(n*km)} × ${nf(ny*km)} km centrée sur ${mg((b.w + b.e)/2, (b.s + b.n)/2)} ; maille ${G.cell} m ; analyse du ${G.date}. Mailles hors de la réunion des cadres masquées (${nf(Nz*km*km)} km² dans la zone). Positions : x vers l'est et y vers le nord depuis le coin sud-ouest de cette emprise.`);
 else T.push(`Zone de ${nf(n*km)} km (ouest-est) sur ${nf(ny*km)} km (sud-nord), centrée sur ${mg((b.w + b.e)/2, (b.s + b.n)/2)} ; maille ${G.cell} m ; analyse du ${G.date}. Positions : x vers l'est et y vers le nord depuis le coin sud-ouest de la zone.`);
 T.push(`Sources : OpenStreetMap (réseau structurant : autoroutes, routes principales et secondaires, voies ferrées, gares, rivières et canaux, plans d'eau, zones humides, côte, forêts, bâti, localités, aérodromes, ports, barrages, lignes électriques de 60 kV et plus), relief Terrarium. Sol ${P.sol_humide ? "HUMIDE" : "sec"}.`);
 if (!G.objets) T.push(`Zone analysée avant l'ajout des objets complémentaires (gares, aérodromes, ports, barrages, lignes électriques, localités, zones humides, côte) : ces faits sont vides ; réanalyser la zone pour les obtenir.`);
 T.push(`Seuils de description (longueurs, surfaces, dénivelés) FICTIFS, à calibrer. Aucune déduction tactique.`);
 T.push(``, `RELIEF`);
 const ph = D.pointsHauts;
 { let a0 = Infinity, a1 = -Infinity; for (let c = 0; c < N; c++) if (enZone(c)) { if (G.el[c] < a0) a0 = G.el[c]; if (G.el[c] > a1) a1 = G.el[c]; }
  T.push(`- Altitude : de ${Math.round(a0)} à ${Math.round(a1)} m.`); }
 T.push(`- Points hauts (observateur à ${P.vue.hauteur_observateur_m} m, portée ${nf(P.vue.portee_m/1000)} km) : ` + (ph.length ? ph.map(h => `${h.nom} ${Math.round(h.alt)} m, ${h.proeminence_m == null ? `sur un versant (sommet à ${Math.round(h.alt_sommet)} m, à ${nf(h.dist_sommet_m/1000, 1)} km)` : `proéminence ${Math.round(h.proeminence_m)} m`}, dénivelée ${Math.round(h.denivelee_m)} m sur ${nf(R.rayon_denivelee_m/1000)} km, voit ${nf(h.vue_pct)} % de la zone (${ou(h.lon, h.lat)})`).join(" ; ") : "aucun") + ".");
 const RL = D.relief;
 if (RL) { T.push(`- Paliers hypsométriques de ${RL.hypso.pas} m (${RL.hypso.paliers.length} paliers de ${Math.round(RL.hypso.bas)} à ${Math.round(RL.hypso.haut)} m).`);
  T.push(`- Lignes de crête (≥ ${nf(R.longueur_min_crete_km)} km, creux d'au moins ${R.creux_min_crete_m} m à 1 km de part et d'autre) : ` + (RL.cretes.length ? RL.cretes.slice(0, 8).map(c => `${c.nom} ≈ ${nf(c.len, 1)} km, culmine à ${Math.round(c.alt_max)} m (milieu ${ou(c.lon, c.lat)})`).join(" ; ") + (RL.cretes.length > 8 ? ` ; et ${RL.cretes.length - 8} autre(s)` : "") : "aucune") + ".");
  const cm = RL.commandement, parts = [0, 0, 0, 0, 0]; for (let c = 0; c < N; c++) if (enZone(c)) parts[classeCmd(cm.val[c])]++;
  T.push(`- Dénivelée locale (altitude moins le point le plus bas dans un rayon de ${nf(cm.rayon_m/1000, 1)} km) : maximum ${Math.round(cm.max)} m ; ${parts.map((v, q) => `${q === 0 ? "< " + CLASSES_CMD[0] : q === CLASSES_CMD.length ? "≥ " + CLASSES_CMD[q-1] : CLASSES_CMD[q-1] + " à " + CLASSES_CMD[q]} m : ${nf(v/Nz*100)} %`).join(", ")}.`); }
 if (D.vuesLongues) T.push(`- Vues à longue portée (${nf(D.vuesLongues.portee_m/1000)} km) depuis les points hauts : ${nf(D.vuesLongues.pct_total)} % de la zone vue d'au moins un point haut ; ` + ph.map(h => `${h.nom} ${nf(h.vue_longue_pct)} %`).join(", ") + ".");
 const cr = D.obstacles.cretes;
 T.push(`- Lignes de hauteurs : ` + (cr.length ? cr.map(c => `orientée ${c.axe}, ≈ ${nf(c.len)} km, culmine à ${Math.round(c.alt_max)} m, en moyenne ${Math.round(c.commandement_m)} m au-dessus de l'altitude moyenne de ses environs (rayon de ${nf(R.rayon_ligne_hauteurs_m/1000)} km) (centre ${ou(c.lon, c.lat)})`).join(" ; ") : "aucune au seuil retenu") + ".");
 T.push(``, `HYDROGRAPHIE`);
 const O = D.obstacles;
 for (const c of O.coupures) T.push(`- Coupure humide ${c.majeure ? "pour toutes les classes" : "pour " + c.bloque.map(lbl).join(", ")} « ${c.nom} » : ≈ ${nf(c.km)} km dans la zone, largeur ${nf(c.largeur_m)} m, profondeur ${nf(c.profondeur_m, 1)} m ; ${c.ponts_utilisables.length} franchissement(s) utilisable(s)`
  + (c.ponts.length > c.ponts_utilisables.length ? ` sur ${c.ponts.length} (${c.ponts.length - c.ponts_utilisables.length} détruit(s) ou bloqué(s))` : "") + ` : ${c.ponts.map(desF).join(" ; ") || "aucun"}.`
  + (c.ponts_utilisables.length ? ` Si ${c.ponts_utilisables.length === c.ponts.length ? "tous sont détruits" : "les franchissements encore utilisables sont détruits"} : ${AR.map(k => `${lbl(k)} ${nf(c.isole_pct[k] || 0, 1)} %`).join(", ")} de la zone isolée en plus de l'état actuel.`
     : c.ponts.length ? ` Tous ses franchissements sont détruits ou bloqués : la coupure n'est plus franchissable par ${c.bloque.map(lbl).join(", ")}.` : ""));
 if (!O.coupures.length) T.push(`- Aucune coupure humide au seuil retenu (${nf(R.longueur_min_coupure_km)} km).`);
 for (const p of O.plans) T.push(`- Plan d'eau de ${nf(p.area, 1)} km² (${ou(p.lon, p.lat)}).`);
 let eau = 0; for (let c = 0; c < N; c++) if (G.L.eau[c] >= 0.5 && enZone(c)) eau++;
 T.push(`- Eau (mer comprise) : ${nf(eau/Nz*100, 1)} % de la zone.`);
 if (D.coursEau) { const CAT = {toutes:"infranchissables sans pont pour toutes les classes", roue_log:"infranchissables sans pont pour la roue et la logistique", log:"infranchissables sans pont pour la logistique seulement", aucune:"franchissables par toutes les classes", autre:"autre combinaison"};
  const pc = {}; for (const c of D.coursEau) { const k = categorieFranch(c.bloque); pc[k] = (pc[k] || 0) + c.km; }
  T.push(`- Cours d'eau (${D.coursEau.length}, ${nf(D.coursEau.reduce((s, c) => s + c.km, 0))} km dans la zone) : ` + Object.entries(pc).map(([k, v]) => `${nf(v)} km ${CAT[k]}`).join(" ; ") + ".");
  for (const c of D.coursEau.filter(c => c.ponts.length + c.gues.length + c.barrages.length > 0 || c.bloque.length).slice(0, 12))
   T.push(`  · « ${c.nom} » (${nf(c.km, 1)} km, ${c.bloque.length ? "sans pont : " + c.bloque.map(lbl).join(", ") + " bloqué(s)" : "franchissable par toutes les classes"}) : ${c.ponts.length} pont(s), ${c.gues.length} gué(s), ${c.barrages.length} barrage(s) ou seuil(s)` + (c.barrages.length ? ` (${c.barrages.map(q => objets("ouvrages_eau")[q]).map(o => o.t + (o.nm ? " « " + o.nm + " »" : "")).join(", ")})` : "") + "."); }
 const LT = D.littoral;
 if (LT) { T.push(``, `LITTORAL ET ZONES HUMIDES`);
  T.push(`- Trait de côte : ${nf(LT.cote_km, 1)} km dans la zone ; mer : ${nf(LT.mer_km2, 1)} km².`);
  T.push(`- Zones humides : ` + (LT.marais.length ? LT.marais.map(m => `${m.type}${m.nm ? " « " + m.nm + " »" : ""} ${nf(m.area, 1)} km² (${ou(m.lon, m.lat)})`).join(" ; ") : "aucune dans les données") + ".");
  T.push(`- Lagunes : ` + (LT.lagunes.length ? LT.lagunes.map(m => `${m.nm ? "« " + m.nm + " » " : ""}${nf(m.area, 1)} km² (${ou(m.lon, m.lat)})`).join(" ; ") : "aucune") + ".");
  T.push(`- Embouchures : ` + (LT.embouchures.length ? LT.embouchures.map(e => `« ${e.nom} » ${e.delta ? `delta à ${e.bras} bras` : "un bras"} (${ou(e.lon, e.lat)})`).join(" ; ") : "aucune") + "."); }
 T.push(``, `VÉGÉTATION ET ZONES BÂTIES`);
 let fo = 0; for (let c = 0; c < N; c++) if (G.L.foret[c] >= 0.5 && enZone(c)) fo++;
 T.push(`- Forêts : ${nf(fo*km*km)} km² (${nf(fo/Nz*100)} % de la zone).`);
 for (const m of O.massifs) T.push(`- Massif ${m.nature} de ${nf(m.area)} km², ≈ ${nf(m.len)} × ${nf(m.wid, 1)} km, orienté ${m.axe} (${ou(m.lon, m.lat)}) ; NO-GO : ${m.classes.map(([k, f]) => `${lbl(k)} ${nf(f*100)} %`).join(", ")}.`);
 T.push(`- Agglomérations (≥ ${nf(R.surface_min_agglomeration_km2)} km²) : ` + (O.agglos.length ? O.agglos.slice(0, 8).map(a => `${nf(a.area, 1)} km² (${ou(a.lon, a.lat)})`).join(" ; ") : "aucune") + ".");
 if (D.localites) { const LO = D.localites, K = LO.classes;
  for (let k = K.length; k >= 0; k--) { const l = LO.liste.filter(x => x.classe === k); if (!l.length) continue;
   T.push(`- Localités de ${libelleClasseLoc(k, K)} (${l.length}) : ` + l.slice(0, 10).map(x => `${x.nom || "sans nom"} ${nf(x.area, 1)} km²`).join(", ") + (l.length > 10 ? `, et ${l.length - 10} autre(s)` : "") + "."); }
  if (LO.sans_emprise.length) T.push(`- Localités sans zone bâtie d'au moins ${nf(R.surface_min_localite_km2, 2)} km² dans les données : ${LO.sans_emprise.length} (${LO.sans_emprise.slice(0, 8).map(x => x.nm).filter(Boolean).join(", ")}).`); }
 T.push(``, `MOBILITÉ ET RÉSEAU`);
 for (const k of AR) { let go = 0, sl = 0, no = 0; const cl = G.cls[k]; for (let c = 0; c < N; c++) { if (cl[c] === 3) go++; else if (cl[c] === 2) sl++; else if (cl[c] === 1) no++; }
  const t = Math.max(1, go + sl + no); T.push(`- ${ARM_LBL[k]} : GO ${nf(go/t*100)} %, SLOW-GO ${nf(sl/t*100)} %, NO-GO ${nf(no/t*100)} % (hors eau).`); }
 const RS = D.reseaux;
 if (RS) { T.push(`- Routes : ` + RS.routes.map(r => `${r.t.toLowerCase()} ${nf(r.km)} km`).join(", ") + ".");
  T.push(`- Nœuds routiers (carrefours d'au moins 3 branches dans un cercle de ${nf(R.rayon_noeud_m)} m) : ${RS.noeuds.length} ; ` + [...new Set(RS.noeuds.map(x => x.branches))].sort((a, b) => b - a).map(b => `${RS.noeuds.filter(x => x.branches === b).length} à ${b} branches`).join(", ") + ".");
  T.push(`- Voies ferrées : ${nf(RS.fer.km)} km (dont ${nf(RS.fer.electrifiee_km)} km électrifiés) ; ${RS.fer.gares.length} gare(s)${RS.fer.gares.length ? " (" + RS.fer.gares.slice(0, 8).map(g => g.nm || "sans nom").join(", ") + ")" : ""} ; ${RS.fer.triages.length} triage(s)${RS.fer.triages.length ? " (" + RS.fer.triages.map(t => `${t.nm || "sans nom"}${t.voies ? ", " + t.voies + " voies" : ""}`).join(" ; ") + ")" : ""} ; ${RS.fer.noeuds.length} nœud(s) ferroviaire(s)${RS.fer.noeuds.length ? " (" + RS.fer.noeuds.map(x => `${x.branches} branches, ${ou(x.lon, x.lat)}`).join(" ; ") + ")" : ""}.`); }
 const cnt = t => G.feats.filter(f => f.type === t).length;
 T.push(`- Points de franchissement : ${cnt("pont")} pont(s) sur l'eau, ${cnt("deniv")} passage(s) dénivelé(s), ${cnt("tunnel")} tunnel(s), ${cnt("echangeur")} échangeur(s) autoroutier(s), ${cnt("fer")} franchissement(s) de voie ferrée.`);
 for (const k of AR) { const g = G.gou[k].slice().sort((x, y) => y.pct - x.pct);
  T.push(`- Goulets uniques, ${lbl(k)} (ouvrage dont la coupure isole plus de ${nf(P.seuil_goulet_pct)} % de la zone) : ` + (g.length ? g.map(x => `${desF(x.f)}, isole ${nf(x.pct)} %`).join(" ; ") : "aucun") + "."); }
 const IF = D.infra;
 if (IF) { T.push(``, `INFRASTRUCTURES`);
  T.push(`- Aérodromes : ` + (IF.aerodromes.length ? IF.aerodromes.map(a => `${a.nom}${a.nm ? " « " + a.nm + " »" : ""} : ${a.pistes.length ? a.pistes.map(p => `piste ${p.ref || "sans nom"} de ${nf(p.longueur_m)} m, ${p.revetement}`).join(", ") : "piste non cartographiée"} (${ou(a.lon, a.lat)})`).join(" ; ") : "aucun") + ".");
  T.push(`- Ports : ` + (IF.ports.length ? IF.ports.map(p => `${p.nom}${p.nm ? " « " + p.nm + " »" : ""} (${ou(p.lon, p.lat)})`).join(" ; ") : "aucun") + ".");
  const OB = {barrage:"Barrage", seuil:"Seuil", digue:"Digue"};
  for (const o of IF.ouvrages) T.push(`- ${OB[o.t]}${o.nm ? " « " + o.nm + " »" : ""}${o.hauteur_m ? `, hauteur ${nf(o.hauteur_m)} m` : ""}${o.longueur_m ? `, longueur ${nf(o.longueur_m)} m` : ""} (${ou(o.lon, o.lat)})`
   + (o.aval ? (o.aval.cote_m == null ? ` : ${o.aval.origine}.` : ` : cote du plan d'eau ≈ ${Math.round(o.aval.cote_m)} m (${o.aval.origine}) ; terrain plus bas que cette cote relié à l'aval (≤ ${nf(R.distance_aval_barrage_m/1000)} km) : ${nf(o.aval.area_km2, 1)} km², jusqu'à ${o.aval.alt_min == null ? "–" : Math.round(o.aval.alt_min)} m. APPROXIMATIF : relief à 250 m, ni volume, ni débit, ni temps d'arrivée ; ce n'est pas une zone d'inondation calculée.`) : "."));
  if (!IF.ouvrages.length) T.push(`- Barrages, seuils et digues : aucun dans les données.`);
  T.push(`- Lignes électriques de 60 kV et plus : ` + (Object.keys(IF.parTension).length ? Object.entries(IF.parTension).sort((a, b) => b[0] - a[0]).map(([kv, l]) => `${nf(+kv)} kV ${nf(l)} km`).join(", ") : "aucune") + "."); }
 T.push(``, `COMPARTIMENTS DE TERRAIN (séparés par les coupures humides pour toutes les classes, plans d'eau, massifs et lignes de hauteurs)`);
 T.push(...D.compartiments.liste.slice(0, 10).map(t => `- ${t.nom} : ${nf(t.area)} km², ≈ ${nf(t.len)} × ${nf(t.wid, 1)} km, grand axe ${t.axe}, GO ${AR.map(k => `${lbl(k)} ${nf(t.go[k])} %`).join(", ")} (centre ${ou(t.lon, t.lat)}).`));
 if (!D.compartiments.liste.length) T.push(`- Aucun compartiment au seuil retenu.`);
 T.push(``, `Défauts connus : maille de 500 m (pentes adoucies, un talus de 100 m n'apparaît pas), OpenStreetMap limité au réseau structurant (ni routes tertiaires, ni pistes, ni hameaux, ni lignes électriques de moins de 60 kV), hauteur des forêts forfaitaire, pas de classe de charge des ponts, proéminence mesurée dans la zone seulement. Calcul ${nf(D.ms/1000, 1)} s.`);
 return T.join("\n");
}

/* ---------- polygones d'un masque nx × ny (export KML) : rectangles de mailles fusionnés par lignes ---------- */
function polysRect(mask, n, ny, b){
 const X = i => b.w + i/n*(b.e - b.w), Y = j => b.n - j/ny*(b.n - b.s), out = []; let ouverts = new Map();
 const fermer = r => out.push([[X(r.i0), Y(r.j0)], [X(r.i1), Y(r.j0)], [X(r.i1), Y(r.j1)], [X(r.i0), Y(r.j1)], [X(r.i0), Y(r.j0)]]);
 for (let j = 0; j <= ny; j++) {
  const runs = new Map();
  if (j < ny) for (let i = 0; i < n; ) { if (!mask[j*n + i]) { i++; continue; } const i0 = i; while (i < n && mask[j*n + i]) i++; runs.set(i0 + ":" + i, [i0, i]); }
  const nv = new Map();
  for (const [k, [i0, i1]] of runs) { const r = ouverts.get(k); if (r) { r.j1 = j + 1; nv.set(k, r); ouverts.delete(k); } else nv.set(k, {i0, i1, j0:j, j1:j + 1}); }
  for (const [, r] of ouverts) fermer(r);
  ouverts = nv; }
 return out;
}

/* ---------- polyligne coupée au cadre de la zone (affichage et export : les tracés OSM débordent du cadre) ----------
   g : [[lon, lat], …] ; b : {w, e, s, n} → liste de polylignes entièrement dans le cadre (segments coupés au bord, Liang-Barsky). */
function couperAuCadre(g, b){
 const out = []; let run = [];
 const fin = () => { if (run.length > 1) out.push(run); run = []; };
 for (let q = 1; q < g.length; q++) {
  const [x0, y0] = g[q-1], [x1, y1] = g[q], dx = x1 - x0, dy = y1 - y0; let t0 = 0, t1 = 1, ok = true;
  for (const [p, r] of [[-dx, x0 - b.w], [dx, b.e - x0], [-dy, y0 - b.s], [dy, b.n - y0]]) {
   if (p === 0) { if (r < 0) { ok = false; break; } continue; }
   const t = r/p; if (p < 0) { if (t > t1) { ok = false; break; } if (t > t0) t0 = t; } else { if (t < t0) { ok = false; break; } if (t < t1) t1 = t; } }
  if (!ok) { fin(); continue; }
  const A = t0 > 0 ? [x0 + dx*t0, y0 + dy*t0] : g[q-1], B = t1 < 1 ? [x0 + dx*t1, y0 + dy*t1] : g[q];
  if (!run.length || t0 > 0) { fin(); run.push(A); }
  run.push(B); if (t1 < 1) fin(); }
 fin();
 return out;
}

/* ---------- sous-zone GTIA ouverte depuis la zone Division (zoom) ----------
   Emprise carrée de cote km centrée sur c ({lng, lat}), ramenée à l'intérieur de la zone Division b ; null si elle ne tient pas. */
function sousZone(c, coteKm, b){
 const bb = bboxFrom(c, coteKm*1000), dLon = bb.e - bb.w, dLat = bb.n - bb.s;
 if (dLon > b.e - b.w || dLat > b.n - b.s) return null;
 let w = Math.min(Math.max(bb.w, b.w), b.e - dLon), s = Math.min(Math.max(bb.s, b.s), b.n - dLat);
 return {w, e:w + dLon, s, n:s + dLat, centre:{lng:w + dLon/2, lat:s + dLat/2}};
}

return {DEF, OBS, BORNES, OBSOLETES, parametres, ecarts, completer, analyseEtapes, analyse, fiche, polysRect, couperAuCadre, couperZone, dansCadre, enZone, sousZone, composantes4, posKm, proeminences,
 CLASSES_ROUTE, classeRoute, CLASSES_CMD, classeCmd, palier, couleurHypso, categorieFranch, libelleClasseLoc, surfacePiste, surfaceKm2, TYPE_MARAIS,
 hypsometrie, lignesCrete, commandement, reseaux, infrastructures, localites, littoral, coursEau, estMer};
})();
if (typeof module !== "undefined" && module.exports) module.exports = {AD};
