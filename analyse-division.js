"use strict";
/* analyse-division.js – produits d'analyse de l'ÉCHELON DIVISION de l'outil Terrain (index.html), calculés sur la zone ouverte G
   (grille nx × ny, maille de 500 m, classes chenillé, roue et logistique) avec les paramètres P. Lot « Terrain DIV » du 01/12/2026.
   Script classique chargé après moteur-terrain.js ; une seule globale : AD. Calcul pur (aucun DOM) : testé en Node (tests/division-terrain.js).

   Produits, tous recalculés à l'ouverture de la zone (rien n'est ajouté au document terrain-gtia, sauf les réglages P.division) :
   - couloirs de mobilité aux échelons brigade et division (ouverture morphologique des mailles GO à la largeur réglée) ;
   - axes d'approche : meilleurs itinéraires de l'arrière vers l'avant de la zone, partant de chaque tronçon du bord arrière, regroupés
     quand ils se confondent, classés « division », « brigade » ou « restreint » selon les couloirs qu'ils empruntent ;
   - obstacles majeurs : coupures humides (cours d'eau infranchissables sans pont), plans d'eau, massifs, agglomérations, lignes de hauteurs ;
   - points de franchissement des coupures et effet de leur destruction (part de la zone isolée par classe) ; les goulets uniques
     (seuil d'isolement de l'échelon, P.seuil_goulet_pct) restent ceux du moteur (G.gou) ;
   - compartiments de terrain : zones séparées par les coupures, les plans d'eau, les massifs et les lignes de hauteurs ;
   - zones clés CANDIDATES (points dominants, nœuds routiers, ponts des coupures), à juger par l'analyste ;
   - fuseaux de brigade (2 ou 3) dans le sens de la profondeur, limites tracées sur le terrain le moins favorable au mouvement ;
   - itinéraires logistiques principaux CANDIDATS (MSR), un par fuseau ;
   - fiche OAKOC divisionnaire (texte copiable).
   TOUTES les valeurs de P.division sont FICTIVES (choix d'échelle pour une maille de 500 m) : largeurs de couloir de brigade et de division
   à vérifier dans l'ATP 2-01.3 et la doctrine française (aucun texte consulté à ce jour). Voir P.division._sources. */
const AD = (() => {

/* ---------- paramètres (P.division) ---------- */
const DEF = {
 _sources:{
  couloirs:"Largeurs et surfaces des couloirs de mobilité de brigade et de division, écart entre couloirs d'un même axe : valeurs FICTIVES, à vérifier ATP 2-01.3 / doctrine FR (aucun texte consulté à ce jour).",
  fuseaux:"Découpage en fuseaux de brigade : proposition géométrique de l'outil (limites sur le terrain le moins favorable, largeurs voisines), sans référence doctrinale ; à juger par l'analyste.",
  autres:"Toutes les autres valeurs de ce bloc (seuils d'obstacles, de compartiments, de zones clés, pénalités d'itinéraire) sont FICTIVES : ordres de grandeur pour une maille de 500 m, à calibrer."
 },
 sens_effort:"S-N",                       // ami au sud, effort vers le nord (« N-S » : l'inverse) ; front ouest-est fixe (zone de 120 × 40 km)
 nb_fuseaux:3,                            // 2 ou 3 fuseaux de brigade
 classe_reference:"chenille",             // classe qui sert à tracer les limites de fuseau et à comparer leur capacité
 largeur_couloir_brigade_m:3000,          // FICTIF, à vérifier ATP 2-01.3 / doctrine FR
 surface_min_couloir_brigade_km2:20,      // FICTIF
 largeur_couloir_division_m:6000,         // FICTIF, à vérifier ATP 2-01.3 / doctrine FR
 surface_min_couloir_division_km2:100,    // FICTIF
 couloir_avec_slowgo:false,               // false : couloirs en GO seulement ; true : GO et SLOW-GO
 pas_depart_axes_m:12000,                 // FICTIF : un départ d'axe tous les 12 km du bord arrière
 nb_axes_max:5,                           // par classe
 penalite_hors_couloir_axe:3,             // FICTIF : coût ×3 hors couloir de brigade pour le tracé des axes
 longueur_min_coupure_km:10,              // FICTIF : longueur minimale d'une coupure humide dans la zone
 surface_min_plan_eau_km2:5,              // FICTIF
 surface_min_massif_km2:25,               // FICTIF
 surface_min_agglomeration_km2:2,         // FICTIF
 denivele_ligne_hauteurs_m:40,            // FICTIF : commandement minimal sur les environs
 rayon_ligne_hauteurs_m:3000,             // FICTIF : rayon des environs
 longueur_min_ligne_hauteurs_km:10,       // FICTIF
 surface_min_compartiment_km2:100,        // FICTIF
 nb_points_dominants:4,                   // zones clés candidates
 nb_noeuds_routiers:4,
 ecart_noeuds_routiers_m:6000,            // FICTIF : nœuds routiers plus proches regroupés
 penalite_hors_route_msr:5                // FICTIF : coût ×5 hors route pour le tracé des MSR (classe logistique)
};
// bornes des réglages numériques [min, max, entier] (saisie par le JSON des paramètres) ; hors bornes : valeur par défaut reprise.
// Bornes de cohérence de l'outil (maille de 500 m, zone de 120 × 40 km), pas des valeurs doctrinales. Largeurs : mêmes bornes que le panneau.
const BORNES = {largeur_couloir_brigade_m:[500, 40000], largeur_couloir_division_m:[500, 40000], pas_depart_axes_m:[500, 120000],
 nb_axes_max:[1, 20, 1], nb_points_dominants:[0, 20, 1], nb_noeuds_routiers:[0, 20, 1], penalite_hors_couloir_axe:[1, 100], penalite_hors_route_msr:[1, 100],
 rayon_ligne_hauteurs_m:[500, 20000]};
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
function ecarts(p){
 const d = p && p.division && typeof p.division === "object" ? p.division : {}, out = [];
 for (const k in d) { if (k === "_sources" || valide(k, d[k])) continue;
  const B = BORNES[k];
  out.push({cle:k, valeur:d[k], raison:!(k in DEF) ? "réglage inconnu" : typeof d[k] !== typeof DEF[k] ? "type attendu : " + (typeof DEF[k] === "number" ? "nombre" : typeof DEF[k] === "boolean" ? "vrai / faux" : "texte")
   : !B ? "nombre strictement positif attendu" : `attendu entre ${B[0]} et ${B[1]}${B[2] ? ", entier" : ""}`}); }
 if (d.nb_fuseaux != null && d.nb_fuseaux !== 2 && d.nb_fuseaux !== 3 && valide("nb_fuseaux", d.nb_fuseaux)) out.push({cle:"nb_fuseaux", valeur:d.nb_fuseaux, raison:"2 ou 3 fuseaux seulement"});
 if (d.sens_effort != null && d.sens_effort !== "S-N" && d.sens_effort !== "N-S") out.push({cle:"sens_effort", valeur:d.sens_effort, raison:"« S-N » ou « N-S »"});
 if (d.classe_reference != null && !["chenille", "roue", "logistique"].includes(d.classe_reference)) out.push({cle:"classe_reference", valeur:d.classe_reference, raison:"chenille, roue ou logistique"});
 return out.filter((x, i, a) => a.findIndex(y => y.cle === x.cle) === i);
}
// réglages complets : P.division complété par DEF (clés inconnues ignorées, types et bornes contrôlés) ; ne modifie pas p
function parametres(p){
 const r = JSON.parse(JSON.stringify(DEF)), d = p && p.division && typeof p.division === "object" ? p.division : {};
 for (const k in d) if (valide(k, d[k])) r[k] = d[k];
 r.nb_fuseaux = r.nb_fuseaux >= 3 ? 3 : 2;
 if (r.sens_effort !== "N-S") r.sens_effort = "S-N";
 if (!["chenille", "roue", "logistique"].includes(r.classe_reference)) r.classe_reference = "chenille";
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
// rangs du bord arrière et du bord avant (ligne 0 = nord)
const rangs = R => { const {ny} = dims(); return R.sens_effort === "N-S" ? {ar:0, av:ny - 1} : {ar:ny - 1, av:0}; };
// géométrie d'un chemin du graphe (mailles 0..N-1 puis nœuds routiers) : coordonnées, mailles, longueur, part sur route, ouvrages franchis
function geoChemin(r, nodes){
 const {N} = dims(), R = G.R, coords = [], cells = [], ouv = []; let km = 0, kmRoute = 0, catMin = 9;
 nodes.forEach((x, q) => {
  const ll = x < N ? cellLL(x) : [R.lon[x - N], R.lat[x - N]]; coords.push(ll);
  const c = x < N ? x : R.cell[x - N]; if (c >= 0 && cells[cells.length - 1] !== c) cells.push(c);
  if (q) { const d = distM(coords[q-1], ll)/1000; km += d; if (x >= N && nodes[q-1] >= N) { kmRoute += d;
    const a = R.adj[nodes[q-1] - N]; for (let z = 0; z < a.length; z += 5) if (a[z] === x - N) { catMin = Math.min(catMin, a[z+2]); break; } } }
  if (r.ouvrage[x] >= 0 && !ouv.includes(r.ouvrage[x])) ouv.push(r.ouvrage[x]); });
 return {coords, cells, km, kmRoute, catMin, ouvrages:ouv};
}
const orientation = (a, b) => { const dx = b[0] - a[0], dy = b[1] - a[1], az = (Math.atan2(dx, dy)*180/Math.PI + 360) % 360;
 return ["nord", "nord-est", "est", "sud-est", "sud", "sud-ouest", "ouest", "nord-ouest"][Math.round(az/45) % 8]; };

/* ---------- 1. couloirs de mobilité (brigade, division) ---------- */
// ouverture morphologique des mailles GO (et SLOW-GO si demandé) par un disque de la largeur demandée, comme le moteur (computeEtapes)
function couloirs(k, largeurM, surfMin, R){
 const {n, ny, N} = dims(), cl = G.cls[k], L = G.L, go = new Uint8Array(N), notGo = new Uint8Array(N);
 for (let c = 0; c < N; c++) { go[c] = (cl[c] === 3 || (R.couloir_avec_slowgo && cl[c] === 2)) && L.eau[c] < 0.02; notGo[c] = !go[c]; }
 const r = largeurM/2/G.cell, D = chamfer(notGo, n, ny), ctr = new Uint8Array(N);
 for (let c = 0; c < N; c++) ctr[c] = D[c] >= r;
 const D2 = chamfer(ctr, n, ny), corr = new Uint8Array(N);
 for (let c = 0; c < N; c++) corr[c] = go[c] && D2[c] <= r;
 const zs = labelMask(corr).comps.map(cells => Object.assign(zoneInfo(cells), {cells})).filter(z => z.area >= surfMin).sort((a, b) => b.area - a.area);
 const mask = new Uint8Array(N); zs.forEach(z => z.cells.forEach(c => mask[c] = 1));
 return {mask, zs:zs.map((z, i) => ({nom:"C" + (i + 1), area:z.area, len:z.len, wid:z.wid, axe:z.axe, lon:z.lon, lat:z.lat, nb:z.cells.length}))};
}

// couloirs d'une classe à l'échelon « brigade » (défaut) ou « division », avec les réglages P.division de la zone ouverte : masque de N mailles.
// Sert à l'outil Ennemi en Division (préférence aux couloirs de mobilité pour le choix des axes, doctrine.axes.facteur_hors_couloir),
// pour que l'Ennemi suive les couloirs réglés dans l'outil Terrain. Rien n'est gardé dans G.
function couloirsClasse(k, niveau){
 dimsG(); const R = parametres(P), div = niveau === "division";
 return couloirs(k, div ? R.largeur_couloir_division_m : R.largeur_couloir_brigade_m, div ? R.surface_min_couloir_division_km2 : R.surface_min_couloir_brigade_km2, R).mask;
}

/* ---------- 2. axes d'approche ----------
   Un axe d'approche est le terrain qu'emprunte une force déployée, pas un itinéraire routier : pour le tracer, les routes sont comptées
   à 70 % de la vitesse tout-terrain de la classe (elles ne servent qu'à franchir les coupures, les massifs et les agglomérations) et le coût
   est majoré hors des couloirs de brigade (penalite_hors_couloir_axe). Les paramètres de la zone (P) ne sont modifiés que le temps d'une
   recherche, sans rendre la main entre-temps. */
const VITESSE_ROUTE_AXE = 0.7;
function* axesEtapes(k, cb, cd, R, a0, da){
 const {n, ny, N} = dims(), {ar, av} = rangs(R), v = G.v[k];
 const mult = new Float32Array(N), cible = new Uint8Array(N);
 for (let c = 0; c < N; c++) mult[c] = cd.mask[c] ? 1 : cb.mask[c] ? 1.2 : R.penalite_hors_couloir_axe;
 for (let i = 0; i < n; i++) cible[av*n + i] = 1;
 const recherche = src => { const p0 = P[k], p1 = Object.assign({}, p0);
  for (const x of ROADKEYS) if (p1[x] > 0) p1[x] = Math.min(p1[x], VITESSE_ROUTE_AXE*p0.vitesse_tout_terrain_kmh);
  P[k] = p1; try { return search(src, k, {mult, cible}); } finally { P[k] = p0; } };
 const pas = Math.max(1, Math.round(R.pas_depart_axes_m/G.cell)), cand = [];
 for (let i0 = 0; i0 < n; i0 += pas) {
  yield ["Axes d'approche : " + ARM_LBL[k].toLowerCase(), a0 + da*i0/n];
  const src = []; for (let i = i0; i < Math.min(n, i0 + pas); i++) if (v[ar*n + i] > 0) src.push(ar*n + i);
  if (!src.length) continue;
  const r = recherche(src); if (r.fin < 0) continue;
  const g = geoChemin(r, cheminVers(r, r.fin)); g.temps_h = r.brut[r.fin]; cand.push(g); }
 // regroupement : deux itinéraires qui passent à moins de 1 km l'un de l'autre sur plus de 60 % de leur longueur sont le même axe
 cand.sort((a, b) => a.temps_h - b.temps_h);
 const garde = [];
 for (const a of cand) {
  if (garde.some(b => { const pres = x => x.D && a.cells.filter(c => x.D[c] <= 2).length/a.cells.length; return pres(b) >= 0.6; })) continue;
  const seed = new Uint8Array(N); a.cells.forEach(c => seed[c] = 1); a.D = chamfer(seed, n, ny);
  garde.push(a); if (garde.length >= R.nb_axes_max) break; }
 return garde.map((a, q) => {   // temps_h : estimation en progression tout-terrain (routes ralenties), pas un temps de parcours routier
  const inD = a.cells.filter(c => cd.mask[c]).length/a.cells.length, inB = a.cells.filter(c => cb.mask[c] || cd.mask[c]).length/a.cells.length;
  const niveau = inD >= 0.5 ? "division" : inB >= 0.5 ? "brigade" : "restreint";
  const ponts = a.ouvrages.filter(f => G.feats[f].type === "pont" && G.feats[f].maj);
  const goul = a.ouvrages.filter(f => G.gou[k].some(g => g.f === f));
  return {nom:"AA" + (q + 1), niveau, part_couloir_div:inD, part_couloir_bde:inB, temps_h:a.temps_h, km:a.km, km_route:a.kmRoute,
   coords:a.coords, cells:a.cells, ponts, goulets:goul, depart:posKm(...a.coords[0]), arrivee:posKm(...a.coords[a.coords.length - 1])};
 });
}

/* ---------- 3. obstacles majeurs ---------- */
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
 for (const [key, ris] of grp) {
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

/* ---------- 4. compartiments de terrain ---------- */
function compartiments(ob, R){
 const {N, km} = dims(), barr = new Uint8Array(N), libre = new Uint8Array(N);
 for (let c = 0; c < N; c++) { const m = ob.mask[c]; barr[c] = m === OBS.coupure || m === OBS.plan_eau || m === OBS.massif || m === OBS.crete || G.L.eau[c] >= 0.5; libre[c] = !barr[c]; }
 const {lab, comps} = composantes4(libre), lab2 = new Uint8Array(N), liste = [];
 comps.map((cs, q) => ({cs, q})).filter(x => x.cs.length*km*km >= R.surface_min_compartiment_km2).sort((a, b) => b.cs.length - a.cs.length).forEach((x, i) => {
  if (i >= 250) return; const z = zoneInfo(x.cs); x.cs.forEach(c => lab2[c] = i + 1);
  const gen = z.axe === "N-S" ? "longitudinal" : z.axe === "E-O" ? "transversal" : "oblique";   // effort nord-sud ou sud-nord : front ouest-est fixe
  liste.push({nom:"T" + (i + 1), area:z.area, len:z.len, wid:z.wid, axe:z.axe, genre:gen, lon:z.lon, lat:z.lat,
   go:Object.fromEntries(armes().map(k => [k, x.cs.filter(c => G.cls[k][c] === 3).length/x.cs.length*100]))}); });
 return {lab:lab2, liste, barriere:barr};
}

/* ---------- 5. fuseaux de brigade ---------- */
// limites nord-sud tracées par programmation dynamique : chaque ligne avance d'au plus une maille vers l'est ou l'ouest ; coût d'une maille
// élevé dans un couloir de division ou de brigade, sur un axe ou une route (une limite ne partage pas un axe), faible sur un obstacle ;
// écart à la position d'équilibre pénalisé (largeurs voisines). Fuseau f = mailles entre la limite f-1 et la limite f.
// après rééquilibrage, les bandes de recherche de deux limites voisines peuvent se recouvrir et les limites se croiser : sur chaque ligne,
// une limite est gardée au moins une maille à l'est de la précédente (colonnes 1 à n − 1), pour qu'aucun fuseau ne soit vide ou discontinu
// (limites : tableaux de ny colonnes, d'ouest en est ; modifiés sur place)
function ordonnerLimites(limites, n, ny){
 const L = limites.length;
 for (let j = 0; j < ny; j++) {
  for (let l = 0; l < L; l++) limites[l][j] = Math.max(1 + l, Math.min(n - L + l, limites[l][j]));
  for (let l = 1; l < L; l++) if (limites[l][j] <= limites[l-1][j]) limites[l][j] = limites[l-1][j] + 1; }
 return limites;
}
function fuseaux(R, k, cb, cd, axs, ob){
 const {n, ny, N, km} = dims(), nb = R.nb_fuseaux, cl = G.cls[k], cout = new Float32Array(N), surAxe = new Uint8Array(N);
 for (const a of axs) for (const c of a.cells) surAxe[c] = 1;
 for (let c = 0; c < N; c++) { const m = ob.mask[c];
  cout[c] = (cd.mask[c] ? 4 : cb.mask[c] ? 2 : cl[c] === 3 ? 1 : 0.3) + (surAxe[c] ? 6 : 0) + (G.L.route[c] > 0 ? 1.5 : 0) - (m === OBS.massif || m === OBS.crete || m === OBS.plan_eau ? 0.25 : 0); }
 // limite autour de la colonne x0 (bande de ± 15 % du front)
 const B = Math.max(2, Math.round(0.15*n));
 const limite = x0 => {
  const lo = Math.max(1, x0 - B), hi = Math.min(n - 1, x0 + B), W = hi - lo + 1;
  const C = new Float64Array(ny*W), from = new Int8Array(ny*W), dev = x => 4*Math.abs(x - x0)/B;
  for (let x = lo; x <= hi; x++) C[x - lo] = cout[x] + dev(x);
  for (let j = 1; j < ny; j++) for (let x = lo; x <= hi; x++) { let best = Infinity, bd = 0;
   for (let d = -1; d <= 1; d++) { const xp = x + d; if (xp < lo || xp > hi) continue; const v = C[(j-1)*W + xp - lo] + (d ? 0.4 : 0); if (v < best) { best = v; bd = d; } }
   C[j*W + x - lo] = best + cout[j*n + x] + dev(x); from[j*W + x - lo] = bd; }
  let x = lo, bv = Infinity; for (let xx = lo; xx <= hi; xx++) if (C[(ny-1)*W + xx - lo] < bv) { bv = C[(ny-1)*W + xx - lo]; x = xx; }
  const path = new Int32Array(ny); for (let j = ny - 1; j >= 0; j--) { path[j] = x; if (j) x += from[j*W + x - lo]; }
  return path; };
 const etiquettes = limites => { const lab = new Uint8Array(N);
  for (let j = 0; j < ny; j++) for (let i = 0; i < n; i++) { let f = 0; for (const p of limites) if (i >= p[j]) f++; lab[j*n + i] = f + 1; }
  return lab; };
 const goDe = lab => { const s = new Float64Array(nb); for (let c = 0; c < N; c++) if (cl[c] === 3) s[lab[c] - 1]++; return s; };
 // équilibrage : la position d'équilibre de chaque limite est déplacée vers le fuseau le moins riche en GO (quatre essais, le meilleur est gardé)
 let x0s = Array.from({length:nb - 1}, (_, l) => Math.round((l + 1)*n/nb)), best = null;
 for (let it = 0; it < 4; it++) {
  const limites = ordonnerLimites(x0s.map(limite), n, ny), lab = etiquettes(limites), go = goDe(lab), eq = Math.min(...go)/Math.max(1e-9, Math.max(...go));
  if (!best || eq > best.eq) best = {limites, lab, eq};
  const parCol = go.reduce((s, v) => s + v, 0)/n;
  x0s = x0s.map((x, l) => Math.max(B, Math.min(n - B, Math.round(x - (go[l] - go[l + 1])/2/Math.max(parCol, 1e-9)*0.6)))); }
 const {limites, lab} = best;
 const noms = nb === 2 ? ["ouest", "est"] : ["ouest", "centre", "est"];
 const liste = noms.map((nm, f) => { const cs = []; for (let c = 0; c < N; c++) if (lab[c] === f + 1) cs.push(c);
  const go = Object.fromEntries(armes().map(a => [a, cs.filter(c => G.cls[a][c] === 3).length*km*km]));
  return {nom:`Bde ${f + 1} (${nm})`, f:f + 1, area:cs.length*km*km, largeur_km:cs.length/ny*km, go_km2:go,
   couloirs_bde_km2:cs.filter(c => cb.mask[c]).length*km*km, couloirs_div_km2:cs.filter(c => cd.mask[c]).length*km*km,
   axes:axs.filter(a => { const m = a.cells.filter(c => lab[c] === f + 1).length; return m >= a.cells.length/2; }).map(a => a.nom)}; });
 const goRef = liste.map(x => x.go_km2[k]), eq = Math.min(...goRef)/Math.max(1e-9, Math.max(...goRef));
 const lignes = limites.map(p => Array.from(p, (x, j) => { const b = G.b; return [b.w + x/n*(b.e - b.w), b.n - (j + 0.5)/ny*(b.n - b.s)]; }));
 lignes.forEach(l => { const b = G.b; l.unshift([l[0][0], b.n]); l.push([l[l.length - 1][0], b.s]); });
 return {lab, liste, limites:lignes, equilibre:eq, classe:k};
}

/* ---------- 6. itinéraires logistiques principaux (MSR candidats) ---------- */
function msr(R, fz){
 const {n, N} = dims(), {ar, av} = rangs(R), k = "logistique", v = G.v[k], mult = new Float32Array(N), out = [];
 for (let c = 0; c < N; c++) mult[c] = G.L.route[c] > 0 ? 1 : R.penalite_hors_route_msr;
 for (const z of fz.liste) {
  const src = [], cible = new Uint8Array(N);
  for (let i = 0; i < n; i++) { if (fz.lab[ar*n + i] === z.f && v[ar*n + i] > 0) src.push(ar*n + i); if (fz.lab[av*n + i] === z.f) cible[av*n + i] = 1; }
  if (!src.length) { out.push({nom:"MSR " + z.f, fuseau:z.nom, ok:false}); continue; }
  const r = search(src, k, {mult, cible});
  if (r.fin < 0) { out.push({nom:"MSR " + z.f, fuseau:z.nom, ok:false}); continue; }
  const g = geoChemin(r, cheminVers(r, r.fin)), hors = g.cells.filter(c => fz.lab[c] !== z.f).length/g.cells.length;
  out.push({nom:"MSR " + z.f, fuseau:z.nom, ok:true, temps_h:r.brut[r.fin], km:g.km, part_route:g.kmRoute/Math.max(g.km, 1e-9), cat_min:g.catMin, coords:g.coords, cells:g.cells,
   ponts:g.ouvrages.filter(f => G.feats[f].type === "pont" && G.feats[f].maj), goulets:g.ouvrages.filter(f => G.gou[k].some(x => x.f === f)), hors_fuseau:hors}); }
 return out;
}

/* ---------- 7. zones clés candidates ---------- */
function zonesCles(R, ob){
 const out = [], AR = armes();
 // points dominants : points hauts du moteur (vue la plus étendue d'abord)
 // (commandement d'au moins la moitié de denivele_ligne_hauteurs_m : un point haut de plaine n'est pas un point dominant)
 G.hp.filter(h => h.prom >= R.denivele_ligne_hauteurs_m/2).sort((a, b) => b.pct - a.pct).slice(0, R.nb_points_dominants).forEach(h => { const ll = cellLL(h.c);
  out.push({type:"dominant", lon:ll[0], lat:ll[1], score:h.pct, pourquoi:`point dominant à ${Math.round(h.el)} m, ${Math.round(h.prom)} m au-dessus de l'altitude moyenne de ses environs (rayon de ${(Math.max(2, Math.round(1000/G.cell))*G.cell/1000).toLocaleString("fr-FR")} km), voit ${Math.round(h.pct)} % de la zone`}); });
 // nœuds routiers : nœuds OSM où se rejoignent au moins trois routes structurantes distinctes, regroupés à moins de ecart_noeuds_routiers_m
 const POIDS = {motorway:3, trunk:2, primary:2, secondary:1}, parNoeud = new Map();
 G.ways.forEach((w, wi) => { if (w.rail || !w.nd || w.br || w.tu) return; const base = String(w.hw || "").replace(/_link$/, ""), p = POIDS[base]; if (!p) return;
  const nom = w.nm || ("voie " + wi);
  w.nd.forEach((id, q) => { const ll = w.g[q]; if (cellAt({lng:ll[0], lat:ll[1]}) < 0) return;
   let e = parNoeud.get(id); if (!e) parNoeud.set(id, e = {ll, routes:new Map()}); e.routes.set(nom, Math.max(e.routes.get(nom) || 0, p)); }); });
 const jonctions = [...parNoeud.values()].filter(e => e.routes.size >= 2);
 const grp = [];
 for (const e of jonctions) { const g = grp.find(x => distM(x.ll, e.ll) <= R.ecart_noeuds_routiers_m);
  if (g) { for (const [k, v] of e.routes) g.routes.set(k, Math.max(g.routes.get(k) || 0, v)); g.pts.push(e.ll); }
  else grp.push({ll:e.ll, routes:new Map(e.routes), pts:[e.ll]}); }
 grp.forEach(g => { g.ll = [g.pts.reduce((s, p) => s + p[0], 0)/g.pts.length, g.pts.reduce((s, p) => s + p[1], 0)/g.pts.length];
  g.score = [...g.routes.values()].reduce((s, v) => s + v, 0) + G.feats.filter(f => f.type === "echangeur" && distM([f.lon, f.lat], g.ll) <= R.ecart_noeuds_routiers_m/2).length; });
 grp.filter(g => g.routes.size >= 3).sort((a, b) => b.score - a.score).slice(0, R.nb_noeuds_routiers).forEach(g => out.push({type:"noeud", lon:g.ll[0], lat:g.ll[1], score:g.score,
  pourquoi:`nœud routier : ${[...g.routes.keys()].filter(x => !/^voie \d+$/.test(x)).slice(0, 5).join(", ") || g.routes.size + " routes"} (${g.routes.size} routes structurantes)`}));
 // ponts des coupures humides (majeures d'abord) : rares, ou goulets, ou dont la destruction isole une part notable de la zone
 // (ponts détruits ou bloqués par l'utilisateur écartés : ils ne sont plus des franchissements ; un pont dégradé reste candidat, état signalé)
 for (const c of ob.coupures) for (const f of c.ponts_utilisables) { const F = G.feats[f]; if (F.type !== "pont") continue;
  const gou = AR.filter(k => F.g && F.g[k] != null), autres = c.ponts_utilisables.length - 1;
  out.push({type:"pont", lon:F.lon, lat:F.lat, f, score:(c.majeure ? 10 : 5) + (gou.length ? 10 : 0) + 6/Math.max(1, autres),
   pourquoi:`pont${etatOuvrage(f) ? " " + ETAT_LBL[etatOuvrage(f)] : ""} sur la coupure « ${c.nom} »${F.nm ? " (" + F.nm + ")" : ""} : ${autres ? autres + " autre(s) franchissement(s) utilisable(s) de la coupure dans la zone" : "seul franchissement utilisable de la coupure dans la zone"}` + (gou.length ? `, goulet unique pour ${gou.map(k => ARM_LBL[k].split(" ")[0].toLowerCase()).join(", ")}` : "")}); }
 const ordre = {pont:0, noeud:1, dominant:2};
 out.sort((a, b) => ordre[a.type] - ordre[b.type] || b.score - a.score);
 out.forEach((z, i) => z.nom = "K" + (i + 1));
 return out;
}

/* ---------- analyse complète (générateur : rend la main entre les étapes) ---------- */
function* analyseEtapes(){   // [texte, avancement 0-1] ; chaque pas dure au plus quelques centaines de ms sur la zone de 240 × 80 mailles
 dimsG(); const t0 = Date.now(), R = parametres(P), AR = armes(), res = {R, parArme:{}};
 for (const k of AR) {
  yield ["Couloirs de brigade et de division : " + ARM_LBL[k].toLowerCase(), 0.05 + 0.1*AR.indexOf(k)];
  const cb = couloirs(k, R.largeur_couloir_brigade_m, R.surface_min_couloir_brigade_km2, R), cd = couloirs(k, R.largeur_couloir_division_m, R.surface_min_couloir_division_km2, R);
  res.parArme[k] = {cb, cd}; }
 yield ["Obstacles majeurs", 0.35];
 res.obstacles = obstacles(R);
 yield* effetCoupuresEtapes(res.obstacles, 0.4, 0.15);
 for (const k of AR) { const a = res.parArme[k]; a.axes = yield* axesEtapes(k, a.cb, a.cd, R, 0.55 + 0.08*AR.indexOf(k), 0.08); }
 yield ["Compartiments de terrain", 0.8];
 res.compartiments = compartiments(res.obstacles, R);
 yield ["Fuseaux de brigade", 0.85];
 const k0 = AR.includes(R.classe_reference) ? R.classe_reference : AR[0], a0 = res.parArme[k0];
 res.fuseaux = fuseaux(R, k0, a0.cb, a0.cd, a0.axes, res.obstacles);
 yield ["Itinéraires logistiques (MSR candidats)", 0.9];
 res.msr = msr(R, res.fuseaux);
 yield ["Zones clés candidates", 0.97];
 res.zonesCles = zonesCles(R, res.obstacles);
 res.ms = Date.now() - t0;
 G.div = res;
 return res;
}
function analyse(){ let r; const g = analyseEtapes(); while (!(r = g.next()).done); return r.value; }

/* ---------- fiche OAKOC divisionnaire (texte) ---------- */
// fmt : {mgrs(lon, lat, prec) → texte} (commun.js : CG.mgrs) ; à défaut, coordonnées en degrés décimaux
function fiche(fmt){
 const D = G.div || analyse(), R = D.R, AR = armes(), T = [], b = G.b, {n, ny, N, km} = dims();
 const nf = (v, d = 0) => (+v).toLocaleString("fr-FR", {minimumFractionDigits:d, maximumFractionDigits:d});
 const mg = (lon, lat) => fmt && fmt.mgrs ? fmt.mgrs(lon, lat, 4) : `${lat.toFixed(3)}° N ${lon.toFixed(3)}° E`;
 const lbl = k => ARM_LBL[k].split(" ")[0].toLowerCase();
 const fu = (lon, lat) => { const c = cellAt({lng:lon, lat}); return c >= 0 ? D.fuseaux.liste[D.fuseaux.lab[c] - 1].nom : "hors zone"; };
 const ou = (lon, lat) => { const [x, y] = posKm(lon, lat); return `x ${nf(x)} km, y ${nf(y)} km, ${fu(lon, lat)}, ${mg(lon, lat)}`; };
 const desF = f => { const F = G.feats[f]; return `${F.type === "pont" ? "pont" : F.type}${F.nm ? " « " + F.nm + " »" : ""}${etatOuvrage(f) ? " – " + ETAT_LBL[etatOuvrage(f)].toUpperCase() : ""} (${ou(F.lon, F.lat)})`; };
 const sens = R.sens_effort === "N-S" ? "du nord vers le sud" : "du sud vers le nord";
 T.push(`FICHE TERRAIN DIVISION (OAKOC) – ${G.nom}`);
 T.push(`Zone de ${nf(n*km)} km de front (ouest-est) sur ${nf(ny*km)} km de profondeur, centrée sur ${mg((b.w + b.e)/2, (b.s + b.n)/2)} ; maille ${G.cell} m ; analyse du ${G.date}.`);
 T.push(`Effort supposé ${sens} (réglage « sens de l'effort »). Positions : x vers l'est et y vers le nord depuis le coin sud-ouest de la zone.`);
 T.push(`Sources : OpenStreetMap (réseau structurant : autoroutes, routes principales et secondaires, voies ferrées, rivières et canaux, plans d'eau, forêts, bâti), relief Terrarium. Sol ${P.sol_humide ? "HUMIDE" : "sec"}.`);
 T.push(`AVERTISSEMENT : largeurs de couloir de brigade (${nf(R.largeur_couloir_brigade_m)} m) et de division (${nf(R.largeur_couloir_division_m)} m) et tous les seuils de l'échelon sont FICTIFS, à vérifier (ATP 2-01.3, doctrine française). Zones clés, fuseaux et MSR sont des PROPOSITIONS de l'outil, à juger par l'analyste.`);
 T.push(``, `O – OBSERVATION ET CHAMPS DE TIR`);
 const hp = G.hp.slice().sort((a, b) => b.pct - a.pct);
 T.push(`- Points hauts (observateur à ${P.vue.hauteur_observateur_m} m, portée ${nf(P.vue.portee_m/1000)} km) : ` + (hp.length ? hp.slice(0, 6).map(h => { const ll = cellLL(h.c); return `${Math.round(h.el)} m, voit ${nf(h.pct)} % de la zone (${ou(...ll)})`; }).join(" ; ") : "aucun") + ".");
 const cr = D.obstacles.cretes;
 T.push(`- Lignes de hauteurs : ` + (cr.length ? cr.map(c => `orientée ${c.axe}, ≈ ${nf(c.len)} km, culmine à ${Math.round(c.alt_max)} m, en moyenne ${Math.round(c.commandement_m)} m au-dessus de l'altitude moyenne de ses environs (rayon de ${nf(R.rayon_ligne_hauteurs_m/1000)} km) (centre ${ou(c.lon, c.lat)})`).join(" ; ") : "aucune au seuil retenu") + ".");
 T.push(`  (Le dénivelé d'un point dominant, zones clés « point dominant », est mesuré sur un rayon de ${(Math.max(2, Math.round(1000/G.cell))*G.cell/1000).toLocaleString("fr-FR")} km ; celui d'une ligne de hauteurs sur ${nf(R.rayon_ligne_hauteurs_m/1000)} km : un rayon plus grand prend en compte les fonds de vallée et donne une valeur plus forte.)`);
 T.push(`- À compléter : observation adverse probable, zones d'engagement à longue portée, angles morts significatifs.`);
 T.push(``, `A – AXES D'APPROCHE ET COULOIRS DE MOBILITÉ`);
 T.push(`(couloir de brigade : zone GO d'au moins ${nf(R.largeur_couloir_brigade_m)} m de large et ${nf(R.surface_min_couloir_brigade_km2)} km² ; de division : ${nf(R.largeur_couloir_division_m)} m et ${nf(R.surface_min_couloir_division_km2)} km² ; axe : meilleur itinéraire de l'arrière vers l'avant, « division » s'il emprunte des couloirs de division sur au moins la moitié de sa longueur, « brigade » pour des couloirs de brigade, sinon « restreint »)`);
 for (const k of AR) { const a = D.parArme[k];
  T.push(`- ${ARM_LBL[k]} : ${a.cd.zs.length} couloir(s) de division (${nf(a.cd.zs.reduce((s, z) => s + z.area, 0))} km²), ${a.cb.zs.length} couloir(s) de brigade (${nf(a.cb.zs.reduce((s, z) => s + z.area, 0))} km²).`);
  T.push(`  Axes : ` + (a.axes.length ? a.axes.map(x => `${x.nom} (${x.niveau}) : départ à x ${nf(x.depart[0])} km, y ${nf(x.depart[1])} km, arrivée à x ${nf(x.arrivee[0])} km, y ${nf(x.arrivee[1])} km ; ≈ ${nf(x.km)} km dont ${nf(x.km_route)} km sur route` + (x.ponts.length ? `, franchit ${x.ponts.map(f => G.feats[f].nm || "un pont").join(", ")}` : "") + (x.goulets.length ? ", passe par un goulet unique" : "")).join(" ; ") : "aucun itinéraire de l'arrière vers l'avant" + (D.obstacles.coupures.some(c => c.bloque.includes(k) && c.ponts.length && !c.ponts_utilisables.length)
     ? " (une coupure dont tous les franchissements sont détruits ou bloqués barre la zone ; l'outil ne trace pas d'axe jusqu'à l'obstacle : à compléter par l'analyste)" : "")) + "."); }
 T.push(`- À compléter : axes retenus pour ami et ennemi, direction de l'effort principal.`);
 T.push(``, `K – TERRAIN CLÉ (CANDIDATS proposés par l'outil, à juger par l'analyste)`);
 for (const z of D.zonesCles) T.push(`- ${z.nom} : ${z.pourquoi} (${ou(z.lon, z.lat)}).`);
 if (!D.zonesCles.length) T.push(`- Aucun candidat.`);
 T.push(`- À compléter : terrain clé et terrain décisif retenus et justification.`);
 T.push(``, `O – OBSTACLES`);
 const O = D.obstacles;
 for (const c of O.coupures) T.push(`- Coupure humide ${c.majeure ? "MAJEURE" : "partielle"} « ${c.nom} » : ≈ ${nf(c.km)} km dans la zone, largeur ${nf(c.largeur_m)} m, profondeur ${nf(c.profondeur_m, 1)} m ; infranchissable sans pont pour ${c.bloque.map(lbl).join(", ")} ; ${c.ponts_utilisables.length} franchissement(s) utilisable(s)`
  + (c.ponts.length > c.ponts_utilisables.length ? ` sur ${c.ponts.length} (${c.ponts.length - c.ponts_utilisables.length} détruit(s) ou bloqué(s))` : "") + ` : ${c.ponts.map(desF).join(" ; ") || "aucun"}.`
  + (c.ponts_utilisables.length ? ` Si ${c.ponts_utilisables.length === c.ponts.length ? "tous sont détruits" : "les franchissements encore utilisables sont détruits"} : ${AR.map(k => `${lbl(k)} ${nf(c.isole_pct[k] || 0, 1)} %`).join(", ")} de la zone isolée en plus de l'état actuel.`
     : c.ponts.length ? ` Tous ses franchissements sont détruits ou bloqués : la coupure n'est plus franchissable par ${c.bloque.map(lbl).join(", ")}.` : ""));
 if (!O.coupures.length) T.push(`- Aucune coupure humide au seuil retenu (${nf(R.longueur_min_coupure_km)} km).`);
 for (const p of O.plans) T.push(`- Plan d'eau de ${nf(p.area, 1)} km² (${ou(p.lon, p.lat)}).`);
 for (const m of O.massifs) T.push(`- Massif ${m.nature} de ${nf(m.area)} km², ≈ ${nf(m.len)} × ${nf(m.wid, 1)} km, orienté ${m.axe} (${ou(m.lon, m.lat)}) ; NO-GO : ${m.classes.map(([k, f]) => `${lbl(k)} ${nf(f*100)} %`).join(", ")}.`);
 T.push(`- Agglomérations (≥ ${nf(R.surface_min_agglomeration_km2)} km²) : ` + (O.agglos.length ? O.agglos.slice(0, 8).map(a => `${nf(a.area, 1)} km² (${ou(a.lon, a.lat)})`).join(" ; ") : "aucune") + ".");
 for (const k of AR) { const g = G.gou[k].slice().sort((x, y) => y.pct - x.pct);
  T.push(`- Goulets uniques, ${lbl(k)} (seuil ${nf(P.seuil_goulet_pct)} %) : ` + (g.length ? g.map(x => `${desF(x.f)}, isole ${nf(x.pct)} %`).join(" ; ") : "aucun") + "."); }
 T.push(`- À compléter : obstacles artificiels, classe de charge des ponts (absente d'OSM), destructions possibles.`);
 T.push(``, `C – COUVERTS ET DISSIMULATION`);
 let fo = 0; for (let c = 0; c < N; c++) if (G.L.foret[c] >= 0.5) fo++;
 T.push(`- Forêts : ${nf(fo*km*km)} km² (${nf(fo/N*100)} % de la zone). Couvert accessible : ` + AR.map(k => { let s = 0; for (let c = 0; c < N; c++) if (G.cov[k][c]) s++; return `${lbl(k)} ${nf(s*km*km)} km²`; }).join(", ") + ".");
 T.push(`- À compléter : zones de stationnement et de dissimulation des grandes unités, couverts face à la menace aérienne.`);
 T.push(``, `COMPARTIMENTS DE TERRAIN (séparés par les coupures humides majeures, plans d'eau, massifs et lignes de hauteurs)`);
 T.push(...D.compartiments.liste.slice(0, 10).map(t => `- ${t.nom} : ${nf(t.area)} km², ≈ ${nf(t.len)} × ${nf(t.wid, 1)} km, orienté ${t.axe} (${t.genre} par rapport à l'effort), GO ${AR.map(k => `${lbl(k)} ${nf(t.go[k])} %`).join(", ")} (centre ${ou(t.lon, t.lat)}).`));
 if (!D.compartiments.liste.length) T.push(`- Aucun compartiment au seuil retenu.`);
 T.push(``, `PROPOSITION DE FUSEAUX DE BRIGADE (${D.fuseaux.liste.length}, dans le sens de la profondeur ; limites sur le terrain le moins favorable au mouvement de la classe ${lbl(D.fuseaux.classe)})`);
 for (const f of D.fuseaux.liste) T.push(`- ${f.nom} : largeur moyenne ${nf(f.largeur_km, 1)} km, ${nf(f.area)} km², GO ${AR.map(k => `${lbl(k)} ${nf(f.go_km2[k])} km²`).join(", ")} ; couloirs ${lbl(D.fuseaux.classe)} : ${nf(f.couloirs_div_km2)} km² de division, ${nf(f.couloirs_bde_km2)} km² de brigade ; axes : ${f.axes.join(", ") || "aucun"}.`);
 T.push(`- Équilibre (GO ${lbl(D.fuseaux.classe)}, plus petit / plus grand) : ${nf(D.fuseaux.equilibre*100)} %.`);
 T.push(``, `ITINÉRAIRES LOGISTIQUES PRINCIPAUX CANDIDATS (MSR, classe logistique, de l'arrière vers l'avant)`);
 const CAT = ["autoroute", "route principale", "route secondaire", "piste"];
 for (const m of D.msr) T.push(m.ok ? `- ${m.nom} (${m.fuseau}) : ≈ ${nf(m.km)} km, ${nf(m.temps_h*60)} min, ${nf(m.part_route*100)} % sur route (meilleure catégorie : ${CAT[m.cat_min] || "aucune"})` + (m.ponts.length ? `, ponts : ${m.ponts.map(f => G.feats[f].nm || "pont").join(", ")}` : "") + (m.goulets.length ? `, ${m.goulets.length} goulet(s) unique(s)` : "") + (m.hors_fuseau > 0.1 ? `, sort du fuseau sur ${nf(m.hors_fuseau*100)} % de son tracé` : "") + "."
  : `- ${m.nom} (${m.fuseau}) : aucun itinéraire logistique continu de l'arrière vers l'avant dans ce fuseau.`);
 T.push(``, `Défauts connus : maille de 500 m (pentes adoucies, un talus de 100 m n'apparaît pas), OpenStreetMap limité au réseau structurant (ni routes tertiaires ni pistes), hauteur des forêts forfaitaire, pas de classe de charge des ponts, pas de carte des sols ni de météo réelle. Calcul ${nf(D.ms/1000, 1)} s.`);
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

/* ---------- sous-zone GTIA ouverte depuis la zone Division (zoom) ----------
   Emprise carrée de cote km centrée sur c ({lng, lat}), ramenée à l'intérieur de la zone Division b ; null si elle ne tient pas. */
function sousZone(c, coteKm, b){
 const bb = bboxFrom(c, coteKm*1000), dLon = bb.e - bb.w, dLat = bb.n - bb.s;
 if (dLon > b.e - b.w || dLat > b.n - b.s) return null;
 let w = Math.min(Math.max(bb.w, b.w), b.e - dLon), s = Math.min(Math.max(bb.s, b.s), b.n - dLat);
 return {w, e:w + dLon, s, n:s + dLat, centre:{lng:w + dLon/2, lat:s + dLat/2}};
}

return {DEF, OBS, BORNES, parametres, ecarts, completer, couloirsClasse, ordonnerLimites, analyseEtapes, analyse, fiche, polysRect, sousZone, composantes4, posKm};
})();
if (typeof module !== "undefined" && module.exports) module.exports = {AD};
