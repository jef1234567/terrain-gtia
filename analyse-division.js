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
   - fiche de synthèse factuelle (texte copiable).
   TOUS les seuils de P.division sont FICTIFS : seuils de description pour une maille de 500 m, à calibrer (P.division._sources). */
const AD = (() => {

/* ---------- seuils (P.division) ---------- */
const DEF = {
 _sources:{
  seuils:"Seuils de description de l'échelon Division (longueur d'une coupure humide, surfaces des plans d'eau, massifs, agglomérations et compartiments, dénivelé et longueur des lignes de hauteurs, rayon de la dénivelée des points hauts) : valeurs FICTIVES, ordres de grandeur pour une maille de 500 m, à calibrer. Ce ne sont pas des valeurs doctrinales."
 },
 longueur_min_coupure_km:10,              // FICTIF : longueur minimale d'une coupure humide dans la zone
 surface_min_plan_eau_km2:5,              // FICTIF
 surface_min_massif_km2:25,               // FICTIF
 surface_min_agglomeration_km2:2,         // FICTIF
 denivele_ligne_hauteurs_m:40,            // FICTIF : hauteur minimale au-dessus de l'altitude moyenne des environs
 rayon_ligne_hauteurs_m:3000,             // FICTIF : rayon des environs
 longueur_min_ligne_hauteurs_km:10,       // FICTIF
 surface_min_compartiment_km2:100,        // FICTIF
 rayon_denivelee_m:3000                   // FICTIF : dénivelée d'un point haut = altitude − point le plus bas dans ce rayon
};
// réglages des anciennes versions (déductions tactiques retirées le 01/12/2026) : ignorés sans avertissement à la lecture d'une zone ancienne
const OBSOLETES = ["sens_effort", "nb_fuseaux", "classe_reference", "largeur_couloir_brigade_m", "surface_min_couloir_brigade_km2", "largeur_couloir_division_m",
 "surface_min_couloir_division_km2", "couloir_avec_slowgo", "pas_depart_axes_m", "nb_axes_max", "penalite_hors_couloir_axe", "nb_points_dominants",
 "nb_noeuds_routiers", "ecart_noeuds_routiers_m", "penalite_hors_route_msr"];
// bornes des réglages numériques [min, max, entier] (saisie par le JSON des paramètres) ; hors bornes : valeur par défaut reprise.
// Bornes de cohérence de l'outil (maille de 500 m, zone de 120 × 40 km), pas des valeurs doctrinales.
const BORNES = {rayon_ligne_hauteurs_m:[500, 20000], rayon_denivelee_m:[500, 20000], longueur_min_coupure_km:[0.5, 200], longueur_min_ligne_hauteurs_km:[0.5, 200]};
// valeur d'un réglage acceptée ? (clé connue, même type que le défaut, nombre fini dans ses bornes ; sans bornes : strictement positif)
function valide(k, v){
 if (k === "_sources" || !(k in DEF) || typeof v !== typeof DEF[k]) return false;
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
  out.push({cle:k, valeur:d[k], raison:!(k in DEF) ? "réglage inconnu" : typeof d[k] !== typeof DEF[k] ? "type attendu : " + (typeof DEF[k] === "number" ? "nombre" : typeof DEF[k] === "boolean" ? "vrai / faux" : "texte")
   : !B ? "nombre strictement positif attendu" : `attendu entre ${B[0]} et ${B[1]}${B[2] ? ", entier" : ""}`}); }
 return out;
}
// réglages complets : P.division complété par DEF (clés inconnues ou retirées ignorées, types et bornes contrôlés) ; ne modifie pas p
function parametres(p){
 const r = JSON.parse(JSON.stringify(DEF)), d = p && p.division && typeof p.division === "object" ? p.division : {};
 for (const k in d) if (valide(k, d[k])) r[k] = d[k];
 return r;
}
// pose P.division complet sur le jeu de paramètres p (P par défaut) ; à appeler après chaque changement de P sur une zone Division
function completer(p){ p = p || P; p.division = parametres(p); return p; }

/* ---------- outils de grille ---------- */
const dims = () => { const n = G.n, ny = G.ny || n; return {n, ny, N:n*ny, km:G.cell/1000}; };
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
  const ponts = []; G.feats.forEach((f, i) => { if ((f.type === "pont" && f.maj) || f.type === "gue") if (g.some(x => distLigne([f.lon, f.lat], x) <= Math.max(300, G.cell*0.6))) ponts.push(i); });
  // ponts_utilisables : franchissements ni détruits ni bloqués par l'utilisateur (un pont dégradé reste utilisable, plus lentement)
  coupures.push({nom:r0.nm || (r0.k === "c" ? "Canal sans nom" : "Cours d'eau sans nom"), canal:r0.k === "c", km:lg, largeur_m:V.largeur.v, profondeur_m:V.profondeur.v,
   origine:V.largeur.o, bloque, majeure:bloque.length === AR.length, ponts, ponts_utilisables:ponts.filter(f => etatOuvrage(f) !== 1), cells:[...cells], troncons:ris});
 }
 coupures.sort((a, b) => b.majeure - a.majeure || b.km - a.km);
 for (const c of coupures) for (const x of c.cells) if (!mask[x] || mask[x] > (c.majeure ? 1 : 2)) mask[x] = c.majeure ? OBS.coupure : OBS.coupure_partielle;
 // plans d'eau
 const eau = new Uint8Array(N); for (let c = 0; c < N; c++) eau[c] = L.eau[c] >= 0.5;
 const plans = labelMask(eau).comps.filter(cs => cs.length*a2 >= R.surface_min_plan_eau_km2).map(cs => { cs.forEach(c => { if (!mask[c]) mask[c] = OBS.plan_eau; });
  const z = zoneInfo(cs); return {area:z.area, len:z.len, axe:z.axe, lon:z.lon, lat:z.lat}; });
 // massifs : mailles NO-GO pour la roue (couvert ou pente), d'un seul tenant, hors bâti
 const no = new Uint8Array(N), clR = G.cls.roue;
 for (let c = 0; c < N; c++) no[c] = clR[c] === 1 && L.bati[c] < 0.5;
 const massifs = labelMask(no).comps.filter(cs => cs.length*a2 >= R.surface_min_massif_km2).map(cs => {
  let f = 0, s = 0; for (const c of cs) { f += L.foret[c]; s += G.sl[c]; if (!mask[c]) mask[c] = OBS.massif; }
  const z = zoneInfo(cs), foret = f/cs.length >= 0.5;
  return {nature:foret ? "forestier" : "de relief", area:z.area, len:z.len, wid:z.wid, axe:z.axe, lon:z.lon, lat:z.lat, pente_moy:s/cs.length,
   classes:AR.map(k => [k, cs.filter(c => G.cls[k][c] === 1).length/cs.length])}; });
 // agglomérations : mailles bâties d'un seul tenant
 const bati = new Uint8Array(N); for (let c = 0; c < N; c++) bati[c] = L.bati[c] >= 0.5;
 const agglos = labelMask(bati).comps.filter(cs => cs.length*a2 >= R.surface_min_agglomeration_km2).map(cs => { cs.forEach(c => { if (!mask[c]) mask[c] = OBS.agglomeration; });
  const z = zoneInfo(cs), routes = new Set(); for (const c of cs) for (const r of G.cellRoads.get(c) || []) routes.add(r);
  return {area:z.area, lon:z.lon, lat:z.lat, noeuds_routiers:routes.size}; }).sort((a, b) => b.area - a.area);
 // lignes de hauteurs : mailles qui dominent leurs environs (rayon_ligne_hauteurs_m) d'au moins denivele_ligne_hauteurs_m et sont au sommet
 // d'un profil transversal (plus hautes que les mailles à 1 km de part et d'autre dans au moins une direction), d'un seul tenant, allongées
 const el = G.el, rr = Math.max(2, Math.round(R.rayon_ligne_hauteurs_m/G.cell)), I = new Float64Array((n + 1)*(ny + 1));
 for (let j = 0; j < ny; j++) { let s = 0; for (let i = 0; i < n; i++) { s += el[j*n + i]; I[(j+1)*(n+1) + i+1] = I[j*(n+1) + i+1] + s; } }
 const d1 = Math.max(1, Math.round(1000/G.cell)), crete = new Uint8Array(N), prom = new Float32Array(N);
 for (let j = 0; j < ny; j++) for (let i = 0; i < n; i++) { const c = j*n + i;
  const x0 = Math.max(0, i - rr), y0 = Math.max(0, j - rr), x1 = Math.min(n, i + rr + 1), y1 = Math.min(ny, j + rr + 1);
  const m = (I[y1*(n+1) + x1] - I[y0*(n+1) + x1] - I[y1*(n+1) + x0] + I[y0*(n+1) + x0])/((x1 - x0)*(y1 - y0)); prom[c] = el[c] - m;
  if (prom[c] < R.denivele_ligne_hauteurs_m || L.eau[c] >= 0.5) continue;
  for (const [dx, dy] of [[1, 0], [0, 1], [1, 1], [1, -1]]) { const a = i + dx*d1, b = j + dy*d1, a2_ = i - dx*d1, b2 = j - dy*d1;
   if (a < 0 || b < 0 || a >= n || b >= ny || a2_ < 0 || b2 < 0 || a2_ >= n || b2 >= ny) continue;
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
 const {N} = dims(), AR = armes(), base = {}, nb = AR.length*(1 + ob.coupures.length); let q = 0;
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
   const a = base[k]; let s = 0; for (let x = 0; x < N; x++) if (a.root[x] === a.main && b.root[x] !== b.main) s++; c.isole_pct[k] = s/N*100; } }
}

/* ---------- 2. compartiments de terrain ---------- */
// zones séparées par les coupures humides majeures, plans d'eau, massifs et lignes de hauteurs ; décrites sans intention tactique
// (surface, dimensions, orientation géographique du grand axe, part de GO par classe)
function compartiments(ob, R){
 const {N, km} = dims(), barr = new Uint8Array(N), libre = new Uint8Array(N);
 for (let c = 0; c < N; c++) { const m = ob.mask[c]; barr[c] = m === OBS.coupure || m === OBS.plan_eau || m === OBS.massif || m === OBS.crete || G.L.eau[c] >= 0.5; libre[c] = !barr[c]; }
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
 for (let q = 0; q < N; q++) { const c = ordre[q], i = c % n, j = (c/n) | 0, rs = [];
  for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) { if (!di && !dj) continue; const a = i + di, b = j + dj;
   if (a < 0 || b < 0 || a >= n || b >= ny) continue; const v = b*n + a; if (par[v] < 0) continue; const r = racine(v); if (!rs.includes(r)) rs.push(r); }
  if (!rs.length) { par[c] = c; pic[c] = c; bas[c] = el[c]; continue; }
  rs.sort((x, y) => el[pic[y]] - el[pic[x]] || pic[x] - pic[y]);
  const r0 = rs[0]; par[c] = r0; bas[r0] = Math.min(bas[r0], el[c]);
  for (let k = 1; k < rs.length; k++) { const r = rs[k]; prom[pic[r]] = el[pic[r]] - el[c]; col[pic[r]] = el[c]; par[r] = r0; bas[r0] = Math.min(bas[r0], bas[r]); } }
 for (let c = 0; c < N; c++) if (par[c] === c) { prom[pic[c]] = el[pic[c]] - bas[c]; col[pic[c]] = bas[c]; }
 // sommet atteint en montant (plus forte pente montante entre les 8 voisines) ; s'arrête sur un sommet ou un plateau
 const sommet = c => { for (let s = 0; s < N; s++) { if (!isNaN(prom[c])) return c; const i = c % n, j = (c/n) | 0; let b = c;
   for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) { const a = i + di, y = j + dj; if (a < 0 || y < 0 || a >= n || y >= ny) continue; const v = y*n + a; if (el[v] > el[b]) b = v; }
   if (b === c) return c; c = b; } return c; };
 return {prom, col, sommet};
}
function pointsHauts(R){
 const {n, ny} = dims(), el = G.el, Pr = proeminences(), rr = Math.max(1, Math.round(R.rayon_denivelee_m/G.cell));
 return (G.hp || []).map((h, q) => { const c = h.c, i = c % n, j = (c/n) | 0; let mn = Infinity;
  for (let y = Math.max(0, j - rr); y <= Math.min(ny - 1, j + rr); y++) for (let x = Math.max(0, i - rr); x <= Math.min(n - 1, i + rr); x++)
   if ((x - i)*(x - i) + (y - j)*(y - j) <= rr*rr) mn = Math.min(mn, el[y*n + x]);
  // sommet atteint en montant : la proéminence n'est donnée que si le point est sur ce sommet ou tout près (1 km) ; sinon il est sur un
  // versant ou un replat (proéminence null)
  const s = Pr.sommet(c), [lon, lat] = cellLL(c), ds = distM(cellLL(c), cellLL(s)), surSommet = ds <= Math.max(1000, G.cell*1.5);
  const ps = surSommet && !isNaN(Pr.prom[s]) ? Pr.prom[s] : null;
  return {nom:"PH" + (q + 1), c, lon, lat, alt:el[c], sommet:s, alt_sommet:el[s], dist_sommet_m:ds, proeminence_m:ps, col_m:ps == null ? null : isNaN(Pr.col[s]) ? el[s] : Pr.col[s],
   denivelee_m:el[c] - mn, domine_1km_m:h.prom, vue_pct:h.pct}; });
}

/* ---------- analyse complète (générateur : rend la main entre les étapes) ---------- */
function* analyseEtapes(){   // [texte, avancement 0-1] ; chaque pas dure au plus quelques centaines de ms sur la zone de 240 × 80 mailles
 dimsG(); const t0 = Date.now(), R = parametres(P), res = {R};
 yield ["Obstacles majeurs", 0.05];
 res.obstacles = obstacles(R);
 yield* effetCoupuresEtapes(res.obstacles, 0.15, 0.6);
 yield ["Compartiments de terrain", 0.8];
 res.compartiments = compartiments(res.obstacles, R);
 yield ["Points hauts : proéminence et dénivelée", 0.9];
 res.pointsHauts = pointsHauts(R);
 res.ms = Date.now() - t0;
 G.div = res;
 return res;
}
function analyse(){ let r; const g = analyseEtapes(); while (!(r = g.next()).done); return r.value; }

/* ---------- fiche de synthèse factuelle (texte) ---------- */
// fmt : {mgrs(lon, lat, prec) → texte} (commun.js : CG.mgrs) ; à défaut, coordonnées en degrés décimaux
function fiche(fmt){
 const D = G.div || analyse(), R = D.R, AR = armes(), T = [], b = G.b, {n, ny, N, km} = dims();
 const nf = (v, d = 0) => (+v).toLocaleString("fr-FR", {minimumFractionDigits:d, maximumFractionDigits:d});
 const mg = (lon, lat) => fmt && fmt.mgrs ? fmt.mgrs(lon, lat, 4) : `${lat.toFixed(3)}° N ${lon.toFixed(3)}° E`;
 const lbl = k => ARM_LBL[k].split(" ")[0].toLowerCase();
 const ou = (lon, lat) => { const [x, y] = posKm(lon, lat); return `x ${nf(x)} km, y ${nf(y)} km, ${mg(lon, lat)}`; };
 const desF = f => { const F = G.feats[f]; return `${F.type === "pont" ? "pont" : F.type}${F.nm ? " « " + F.nm + " »" : ""}${etatOuvrage(f) ? " – " + ETAT_LBL[etatOuvrage(f)].toUpperCase() : ""} (${ou(F.lon, F.lat)})`; };
 T.push(`FICHE TERRAIN DIVISION (FAITS) – ${G.nom}`);
 T.push(`Zone de ${nf(n*km)} km (ouest-est) sur ${nf(ny*km)} km (sud-nord), centrée sur ${mg((b.w + b.e)/2, (b.s + b.n)/2)} ; maille ${G.cell} m ; analyse du ${G.date}. Positions : x vers l'est et y vers le nord depuis le coin sud-ouest de la zone.`);
 T.push(`Sources : OpenStreetMap (réseau structurant : autoroutes, routes principales et secondaires, voies ferrées, rivières et canaux, plans d'eau, forêts, bâti), relief Terrarium. Sol ${P.sol_humide ? "HUMIDE" : "sec"}.`);
 T.push(`Seuils de description (longueurs, surfaces, dénivelés) FICTIFS, à calibrer. Aucune déduction tactique.`);
 T.push(``, `RELIEF`);
 const ph = D.pointsHauts;
 T.push(`- Altitude : de ${Math.round(Math.min(...G.el))} à ${Math.round(Math.max(...G.el))} m.`);
 T.push(`- Points hauts (observateur à ${P.vue.hauteur_observateur_m} m, portée ${nf(P.vue.portee_m/1000)} km) : ` + (ph.length ? ph.map(h => `${h.nom} ${Math.round(h.alt)} m, ${h.proeminence_m == null ? `sur un versant (sommet à ${Math.round(h.alt_sommet)} m, à ${nf(h.dist_sommet_m/1000, 1)} km)` : `proéminence ${Math.round(h.proeminence_m)} m`}, dénivelée ${Math.round(h.denivelee_m)} m sur ${nf(R.rayon_denivelee_m/1000)} km, voit ${nf(h.vue_pct)} % de la zone (${ou(h.lon, h.lat)})`).join(" ; ") : "aucun") + ".");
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
 let eau = 0; for (let c = 0; c < N; c++) if (G.L.eau[c] >= 0.5) eau++;
 T.push(`- Eau (mer comprise) : ${nf(eau/N*100, 1)} % de la zone.`);
 T.push(``, `VÉGÉTATION ET ZONES BÂTIES`);
 let fo = 0; for (let c = 0; c < N; c++) if (G.L.foret[c] >= 0.5) fo++;
 T.push(`- Forêts : ${nf(fo*km*km)} km² (${nf(fo/N*100)} % de la zone).`);
 for (const m of O.massifs) T.push(`- Massif ${m.nature} de ${nf(m.area)} km², ≈ ${nf(m.len)} × ${nf(m.wid, 1)} km, orienté ${m.axe} (${ou(m.lon, m.lat)}) ; NO-GO : ${m.classes.map(([k, f]) => `${lbl(k)} ${nf(f*100)} %`).join(", ")}.`);
 T.push(`- Agglomérations (≥ ${nf(R.surface_min_agglomeration_km2)} km²) : ` + (O.agglos.length ? O.agglos.slice(0, 8).map(a => `${nf(a.area, 1)} km² (${ou(a.lon, a.lat)})`).join(" ; ") : "aucune") + ".");
 T.push(``, `MOBILITÉ ET RÉSEAU`);
 for (const k of AR) { let go = 0, sl = 0, no = 0; const cl = G.cls[k]; for (let c = 0; c < N; c++) { if (cl[c] === 3) go++; else if (cl[c] === 2) sl++; else if (cl[c] === 1) no++; }
  const t = Math.max(1, go + sl + no); T.push(`- ${ARM_LBL[k]} : GO ${nf(go/t*100)} %, SLOW-GO ${nf(sl/t*100)} %, NO-GO ${nf(no/t*100)} % (hors eau).`); }
 const cnt = t => G.feats.filter(f => f.type === t).length;
 T.push(`- Points de franchissement : ${cnt("pont")} pont(s) sur l'eau, ${cnt("deniv")} passage(s) dénivelé(s), ${cnt("tunnel")} tunnel(s), ${cnt("echangeur")} échangeur(s) autoroutier(s), ${cnt("fer")} franchissement(s) de voie ferrée.`);
 for (const k of AR) { const g = G.gou[k].slice().sort((x, y) => y.pct - x.pct);
  T.push(`- Goulets uniques, ${lbl(k)} (ouvrage dont la coupure isole plus de ${nf(P.seuil_goulet_pct)} % de la zone) : ` + (g.length ? g.map(x => `${desF(x.f)}, isole ${nf(x.pct)} %`).join(" ; ") : "aucun") + "."); }
 T.push(``, `COMPARTIMENTS DE TERRAIN (séparés par les coupures humides pour toutes les classes, plans d'eau, massifs et lignes de hauteurs)`);
 T.push(...D.compartiments.liste.slice(0, 10).map(t => `- ${t.nom} : ${nf(t.area)} km², ≈ ${nf(t.len)} × ${nf(t.wid, 1)} km, grand axe ${t.axe}, GO ${AR.map(k => `${lbl(k)} ${nf(t.go[k])} %`).join(", ")} (centre ${ou(t.lon, t.lat)}).`));
 if (!D.compartiments.liste.length) T.push(`- Aucun compartiment au seuil retenu.`);
 T.push(``, `Défauts connus : maille de 500 m (pentes adoucies, un talus de 100 m n'apparaît pas), OpenStreetMap limité au réseau structurant (ni routes tertiaires, ni pistes, ni marais), hauteur des forêts forfaitaire, pas de classe de charge des ponts, proéminence mesurée dans la zone seulement. Calcul ${nf(D.ms/1000, 1)} s.`);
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

return {DEF, OBS, BORNES, OBSOLETES, parametres, ecarts, completer, analyseEtapes, analyse, fiche, polysRect, couperAuCadre, sousZone, composantes4, posKm, proeminences};
})();
if (typeof module !== "undefined" && module.exports) module.exports = {AD};
