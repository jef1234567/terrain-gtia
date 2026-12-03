/* Tests du socle de l'échelon Division (Node pur, sans navigateur) :  node tests/division.js      (VERBEUX=1 : vérifications réussies aussi)
   Grille rectangulaire nx × ny (calculs comparés à des références simples), identité avec la grille carrée d'avant le socle,
   contrat terrain-gtia v4 (échelon, nx / ny, maille, lien parent ; v3 inchangée pour une zone GTIA), paramètres Division (3 classes),
   profil OpenStreetMap structurant et découpage en tuiles du rectangle, démonstration Division (terrain-div-demo.json : contenu et coupure humide),
   plus long bloc de calcul sans rendre la main. La rastérisation (canevas) est vérifiée dans Chromium : tests/donnees.js (scénario « Division »)
   et node tests/fabriquer-demo-div.js --verifier. */
"use strict";
const fs = require("fs"), path = require("path"), vm = require("vm");
const ROOT = path.resolve(__dirname, "..");
const ctx = vm.createContext({console, atob, btoa, performance, setTimeout});
vm.runInContext("var G = null, P = null;", ctx);
vm.runInContext(fs.readFileSync(path.join(ROOT, "moteur-terrain.js"), "utf8"), ctx, {filename:"moteur-terrain.js"});
vm.runInContext(fs.readFileSync(path.join(ROOT, "donnees-osm.js"), "utf8"), ctx, {filename:"donnees-osm.js"});   // fonctions sans DOM seulement (tuiles, requêtes, pentes)
const M = new Proxy({}, {get:(_, k) => vm.runInContext(k, ctx)});
const D = require("./fabriquer-demo-div.js");

let nb = 0, ko = 0;
const ok = (c, msg) => { nb++; if (!c) { ko++; console.log("  ÉCHEC : " + msg); } else if (process.env.VERBEUX) console.log("  ok : " + msg); };
const section = t => console.log("- " + t);
const memes = (a, b) => a.length === b.length && a.every((v, i) => v === b[i] || (Number.isNaN(v) && Number.isNaN(b[i])));
const S = M.S, BIT = M.BIT;

/* ---------- terrain synthétique rectangulaire : nx × ny mailles de 100 m, plat, découvert ---------- */
function synthRect(o){
 o = Object.assign({nx:30, ny:12, cell:100}, o || {});
 const nx = o.nx, ny = o.ny, W = nx*S, Wy = ny*S, N = nx*ny, c = {lng:2, lat:47};
 const b = M.bboxRect(c, nx*o.cell, ny*o.cell);
 const L = {}; for (const k of M.LAYERS) L[k] = new Float32Array(N);
 const f = {b, n:nx, ny, cell:o.cell, W, Wy, S, sl:new Float32Array(N), el:new Float32Array(N).fill(100), gx:new Float32Array(N), gy:new Float32Array(N),
  L, M:new Uint8Array(W*Wy), ways:[], pnodes:[], rivs:[], rus:null};
 const lon = x => b.w + x/W*(b.e - b.w), lat = y => b.n - y/Wy*(b.n - b.s);
 if (o.riviere) { // rivière ouest-est sur toute la largeur : pixels y = 6*S et 6*S+1 (entre les lignes 5 et 6), 60 m de large, 2 m de profondeur
  for (let x = 0; x < W; x++) for (const y of [6*S - 1, 6*S]) f.M[y*W + x] |= BIT.eau;
  f.rivs.push({id:"eau:w1", w:60, p:2, k:"r", nm:"Rivière test", g:[[lon(0), lat(6*S)], [lon(W), lat(6*S)]]});
 }
 if (o.pont) { // route nord-sud en colonne 20, pont sur la rivière (nœuds OSM 2 et 3)
  const x = 20.5*S;
  f.ways.push({hw:"secondary", br:0, tu:0, fd:0, nm:"D1", nd:[1, 2], g:[[lon(x), lat(0.5)], [lon(x), lat(6*S - 6)]]});
  f.ways.push({hw:"secondary", br:1, tu:0, fd:0, nm:"Pont test", nd:[2, 3], g:[[lon(x), lat(6*S - 6)], [lon(x), lat(6*S + 6)]]});
  f.ways.push({hw:"secondary", br:0, tu:0, fd:0, nm:"D1", nd:[3, 4], g:[[lon(x), lat(6*S + 6)], [lon(x), lat(Wy - 0.5)]]});
  for (let j = 0; j < ny; j++) L.route[j*nx + 20] = 0.1;
 }
 return {b, f};
}
// document v4 d'une zone rectangulaire (comme le ferait une analyse), puis ouverture par le chemin unique
function zoneRect(o){
 const {b, f} = synthRect(o);
 M.nouvelleZone(b, f, {id:"rect", nom:"rectangle", date:"test", echelon:o && o.echelon, parent:o && o.parent});
 vm.runInContext("P = withDefaultsTerrain({}, G.echelon)", ctx);
 M.G.F = M.barriers(f.M, f.n, f.W, f.ny, f.S);
 M.buildNetwork(); M.compute(); M.finirTerrain();
 return JSON.parse(JSON.stringify(M.documentTerrain()));
}

/* ---------- 1. grille rectangulaire : distances, obstacles, indices ---------- */
section("grille rectangulaire : chamfer, obstacles, mailles ↔ coordonnées");
{
 // chamfer 3-4 exact : comparé à la formule fermée (3·(max − min) + 4·min)/3 depuis la graine la plus proche
 const nx = 37, ny = 11, seed = new Uint8Array(nx*ny); for (const c of [5, 100, 300, 406]) seed[c] = 1;
 const ref = new Float32Array(nx*ny);
 for (let c = 0; c < nx*ny; c++) { let m = Infinity; for (let s = 0; s < nx*ny; s++) if (seed[s]) { const dx = Math.abs(c % nx - s % nx), dy = Math.abs(((c/nx) | 0) - ((s/nx) | 0)); m = Math.min(m, 3*(Math.max(dx, dy) - Math.min(dx, dy)) + 4*Math.min(dx, dy)); } ref[c] = m/3; }
 ok(memes(M.chamfer(seed, nx, ny), ref), "chamfer sur 37 × 11 = distance 3-4 exacte");
 const g = M.chamferEtapes(seed, nx, "test", ny); let r; while (!(r = g.next()).done);
 ok(memes(r.value, M.chamfer(seed, nx, ny)), "chamferEtapes rectangulaire = chamfer");
 // carré : la forme à trois arguments donne exactement l'ancienne
 const n = 41, sq = new Uint8Array(n*n); for (const c of [0, 700, 1680]) sq[c] = 1;
 ok(memes(M.chamfer(sq, n), M.chamfer(sq, n, n)), "grille carrée : chamfer(seed, n) = chamfer(seed, n, n)");
 // obstacles : barriers rectangulaire = barriersEtapes, et carré inchangé
 const {f} = synthRect({riviere:true});
 const F1 = M.barriers(f.M, f.n, f.W, f.ny, f.S), gb = M.barriersEtapes(f.M, f.n, f.W, 0, 1, f.ny, f.S); while (!(r = gb.next()).done);
 ok(F1.length === f.n*f.ny*4 && memes(F1, r.value), "obstacles entre mailles : nx × ny × 4, d'un trait = par bandes");
 let coupes = 0; for (let i = 0; i < f.n; i++) coupes += (F1[(5*f.n + i)*4 + 1] & BIT.eau) ? 1 : 0;
 ok(coupes === f.n, "rivière ouest-est : tous les arcs nord-sud de la ligne 5 traversent l'eau (" + coupes + "/" + f.n + ")");
 const Mq = new Uint8Array(160*160); for (let p = 0; p < Mq.length; p += 7) Mq[p] = BIT.eau | BIT.fer;
 ok(memes(M.barriers(Mq, 40, 160), M.barriers(Mq, 40, 160, 40, 4)), "grille carrée : barriers(M, n, W) = barriers(M, n, W, n, 4)");
 // mailles ↔ coordonnées sur un rectangle
 zoneRect({riviere:true, pont:true});
 const G = M.G; let rt = true;
 for (const c of [0, 29, 30, 200, 359]) { const [lo, la] = M.cellLL(c); if (M.cellAt({lng:lo, lat:la}) !== c) rt = false; }
 ok(rt && M.cellAt({lng:G.b.e + 0.01, lat:G.b.n}) === -1 && M.cellAt({lng:G.b.w + 1e-6, lat:G.b.s + 1e-6}) === (G.ny - 1)*G.n, "cellAt / cellLL : aller-retour, hors zone = -1, coin sud-ouest = dernière ligne");
}

/* ---------- 2. calcul complet sur un rectangle : coupure humide, pont, coupure de l'ouvrage ---------- */
section("calcul sur un rectangle : rivière, pont, coupure, zones coupées, intervisibilité");
{
 zoneRect({riviere:true, pont:true});
 const G = M.G, N = G.n*G.ny, nord = 2*G.n + 5, sud = 10*G.n + 5;
 ok(M.armes().length === 4 && G.cls.fantassin && G.cls.chenille.length === N, "zone GTIA rectangulaire : 4 classes, grilles de nx × ny");
 ok(M.armes().every(k => isFinite(M.search([nord], k)[sud])), "nord → sud par le pont, pour chaque classe");
 ok(G.feats.length === 1 && G.feats[0].type === "pont" && G.feats[0].maj, "pont sur la rivière reconnu");
 ok(G.vueCnt.length === N && G.hp.every(h => h.c < N), "intervisibilité sur la grille rectangulaire");
 G.coupures = [{ouvrage:G.feats[0].id, type:"pont", etat:"detruit", lon:G.feats[0].lon, lat:G.feats[0].lat, t:1}]; M.recalcReseau();
 ok(M.armes().every(k => !isFinite(M.search([nord], k)[sud])), "pont détruit : rivière de 60 m × 2 m infranchissable pour toutes les classes");
 ok(M.armes().every(k => G.isoPct[k] > 40 && G.isoPct[k] < 60), "zones coupées : moitié sud isolée (" + M.armes().map(k => G.isoPct[k].toFixed(0) + " %").join(", ") + ")");
 // même zone en Division : trois classes, paramètres d'échelle
 const doc = zoneRect({riviere:true, pont:true, echelon:"DIV"});
 ok(M.armes().join() === "chenille,roue,logistique" && !M.G.cls.fantassin && !("fantassin" in M.P), "zone Division : chenillé, roue, logistique seulement");
 ok(Object.keys(doc.resultats.par_arme).join() === "chenille,roue,logistique", "document Division : résultats des trois classes");
}

/* ---------- 2b. pont plus court que la maille : ses deux extrémités dans la même maille ---------- */
section("pont plus court que la maille, détruit : pas de contournement par la maille (Division)");
{
 const {b, f} = synthRect({nx:20, ny:10, cell:500}), W = f.W, lon = x => b.w + x/W*(b.e - b.w), lat = y => b.n - y/f.Wy*(b.n - b.s);
 for (let y = 0; y < f.Wy; y++) f.M[y*W + 41] |= BIT.eau;   // rivière nord-sud de 125 m (pixel 41, dans la maille 10)
 f.rivs.push({id:"eau:w1", w:100, p:3, k:"r", nm:"R", g:[[lon(41.5), lat(0)], [lon(41.5), lat(f.Wy)]]});
 const y = 5.5*S;   // pont de 2 pixels (250 m) : extrémités dans la maille 10
 f.ways.push({hw:"secondary", br:0, tu:0, fd:0, nm:"D1", nd:[1, 2], g:[[lon(0.5), lat(y)], [lon(40.6), lat(y)]]});
 f.ways.push({hw:"secondary", br:1, tu:0, fd:0, nm:"Pont", nd:[2, 3], g:[[lon(40.6), lat(y)], [lon(42.6), lat(y)]]});
 f.ways.push({hw:"secondary", br:0, tu:0, fd:0, nm:"D1", nd:[3, 4], g:[[lon(42.6), lat(y)], [lon(W - 0.5), lat(y)]]});
 M.nouvelleZone(b, f, {echelon:"DIV"}); vm.runInContext("P = withDefaultsTerrain({}, 'DIV')", ctx);
 M.G.F = M.barriers(f.M, f.n, W, f.ny, f.S); M.buildNetwork(); M.compute();
 const G = M.G, o = 5*G.n + 2, e = 5*G.n + 17, ext = G.ways[G.feats[0].ways[0]].g;
 ok(G.feats.length === 1 && M.cellAt({lng:ext[0][0], lat:ext[0][1]}) === M.cellAt({lng:ext[1][0], lat:ext[1][1]}), "pont de 250 m : ses deux extrémités dans la même maille de 500 m");
 ok(M.armes().every(k => isFinite(M.search([o], k)[e])), "pont intact : ouest → est");
 G.coupures = [{ouvrage:G.feats[0].id, type:"pont", etat:"detruit", lon:G.feats[0].lon, lat:G.feats[0].lat}]; M.recalcReseau();
 ok(M.armes().every(k => !isFinite(M.search([o], k)[e])), "pont détruit : plus de passage (la maille ne relie pas les deux rives)");
}

/* ---------- 3. contrat v4 : écriture, lecture, lien parent ; v3 inchangée ---------- */
section("contrat terrain-gtia v4 : échelon, nx / ny, maille, parent ; v2 / v3 inchangées");
{
 const doc = zoneRect({riviere:true, pont:true, echelon:"DIV"});
 ok(doc.version === 4 && doc.echelon === "DIV" && doc.parent === null, "Division : version 4, echelon « DIV », parent null");
 const f = doc.faits;
 ok(f.nx === 30 && f.ny === 12 && f.n === 30 && f.maille_m === 100 && f.sur_echantillonnage === 4 && f.W === 120 && f.Wy === 48 && f.profil_osm === "structurant", "faits : nx, ny (n = nx gardé), maille, raster fin W × Wy, profil OSM");
 ok(M.dec(f.grilles.altitude_m).length === 360 && M.dec(f.obstacles_fins.donnees).length === 120*48, "grilles nx × ny et raster W × Wy");
 const avant = JSON.stringify(doc); M.chargerTerrain(JSON.parse(avant));
 ok(JSON.stringify(M.documentTerrain()) === avant, "v4 rouvert puis réexporté : document identique octet pour octet");
 ok(M.infoZone(doc).echelon === "DIV" && M.infoZone(doc).km === 3 && M.infoZone(doc).km_y === 1.2, "infoZone : Division, 3 × 1,2 km");
 // sous-zone GTIA ouverte depuis la Division : lien parent
 const sz = zoneRect({riviere:true, parent:{id:"demo-div", nom:"Démonstration Division", bbox:{w:1, e:2, s:47, n:48}, inconnu:1}});
 ok(sz.version === 4 && sz.echelon === "GTIA" && sz.parent && sz.parent.id === "demo-div" && sz.parent.nom === "Démonstration Division" && sz.parent.bbox.e === 2 && !("inconnu" in sz.parent), "sous-zone GTIA : version 4, echelon GTIA, parent {id, nom, bbox}");
 M.chargerTerrain(JSON.parse(JSON.stringify(sz)));
 ok(M.G.parent.id === "demo-div" && M.documentTerrain().parent.id === "demo-div", "lien parent relu et réécrit");
 M.chargerTerrain(Object.assign(JSON.parse(JSON.stringify(sz)), {parent:{nom:"sans identifiant"}}));
 ok(!M.G.parent, "parent sans identifiant : ignoré");
 // zone GTIA carrée : toujours écrite en version 3, sans champ nouveau (démonstration de l'outil terrain : octet pour octet)
 const txt = fs.readFileSync(path.join(ROOT, "terrain-demo.json"), "utf8"); M.chargerTerrain(JSON.parse(txt)); const d3 = M.documentTerrain();
 ok(d3.version === 3 && !("echelon" in d3) && !("parent" in d3) && !("nx" in d3.faits) && JSON.stringify(d3) === txt, "terrain-demo.json (GTIA, v3) rouvert : réexporté en v3 octet pour octet");
 // v4 sans echelon (ou valeur inconnue) = GTIA ; version future refusée
 const sansEch = JSON.parse(avant); delete sansEch.echelon; M.chargerTerrain(sansEch);
 ok(!M.G.echelon && M.armes().length === 4, "document v4 sans echelon : lu comme GTIA (4 classes)");
 let e5 = ""; try { M.chargerTerrain(Object.assign(JSON.parse(avant), {version:5})); } catch(e) { e5 = e.message; }
 ok(/plus récente/.test(e5), "version 5 refusée : " + e5);
}

/* ---------- 4. paramètres de l'échelon Division ---------- */
section("paramètres Division : 3 classes, valeurs d'échelle fictives et signalées");
{
 const p = M.withDefaultsTerrain({}, "DIV"), g = M.withDefaultsTerrain({});
 ok(!("fantassin" in p) && ["chenille", "roue", "logistique"].every(k => JSON.stringify(p[k]) === JSON.stringify(g[k])), "pas de fantassin ; chenillé, roue, logistique identiques au GTIA");
 ok(p.largeur_couloir_m === 3000 && p.vue.portee_m === 15000 && g.largeur_couloir_m === 500 && g.vue.portee_m === 5000, "valeurs d'échelle propres à la Division, GTIA inchangé");
 ok(/FICTIVES/.test(p._sources.echelon_division) && /à vérifier/.test(p._sources.echelon_division) && !g._sources.echelon_division, "_sources.echelon_division : valeurs fictives, à vérifier");
 const q = M.withDefaultsTerrain({seuil_goulet_pct:4, fantassin:{vitesse_tout_terrain_kmh:5}}, "DIV");
 ok(q.seuil_goulet_pct === 4 && q.regroupement_ouvrages_m === 200 && !("fantassin" in q), "complément clé par clé ; clé fantassin ignorée en Division");
 // réglages des couloirs et des axes (déductions tactiques) : non réglables en Division depuis le 01/12/2026 (faits seulement), GTIA inchangé
 const q2 = M.withDefaultsTerrain({largeur_couloir_m:4000, surface_min_couloir_km2:30, ecart_max_axe_m:5000, seuil_goulet_pct:4}, "DIV"), g2 = M.withDefaultsTerrain({largeur_couloir_m:800});
 ok(q2.largeur_couloir_m === 3000 && q2.surface_min_couloir_km2 === 9 && q2.ecart_max_axe_m === 10000 && q2.seuil_goulet_pct === 4 && g2.largeur_couloir_m === 800,
  "Division : largeur_couloir_m, surface_min_couloir_km2, ecart_max_axe_m d'un fichier ignorés (valeurs de DEF_TERRAIN_DIV) ; GTIA : réglables comme avant");
 const d2 = M.parametresDocDiv(q2);
 ok(M.PARAMS_DEDUCTIONS.every(k => !(k in d2)) && !/largeur_couloir_m|ecart_max_axe_m/.test(JSON.stringify(d2)) && d2.seuil_goulet_pct === 4,
  "paramètres écrits dans un document Division : sans réglage de couloir ni d'axe");
 ok(JSON.stringify(M.withDefaultsTerrain(d2, "DIV")) === JSON.stringify(q2), "relus, ils redonnent le même jeu complet (empreinte inchangée)");
 ok(JSON.stringify(M.withDefaultsTerrain({})) === JSON.stringify(M.DEF_TERRAIN), "withDefaultsTerrain sans échelon : DEF_TERRAIN inchangé");
}

/* ---------- 5. données : profil structurant, tuiles du rectangle, pentes rectangulaires ---------- */
section("données : profil OpenStreetMap structurant, tuiles du rectangle, pentes nx × ny");
{
 const q = M.osmQuery("1,2,3,4", "structurant"), qc = M.osmQuery("1,2,3,4");
 ok(/motorway\|motorway_link\|trunk\|trunk_link\|primary\|primary_link\|secondary\|secondary_link\)\$/.test(q) && /"railway"="rail"/.test(q) && /river\|canal\|riverbank/.test(q)
  && /forest\|residential\|industrial\|commercial/.test(q) && /natural"~"\^\(water\|wood\|wetland\)/.test(q) && /coastline/.test(q) && /motorway_junction/.test(q), "requête structurante : autoroutes, routes principales et secondaires, fer, rivières et canaux, eau, zones humides, forêts, bâti, côte, échangeurs");
 // faits complémentaires de l'échelon Division (mission 2, 01/12/2026) : gares et triages, aérodromes et pistes, ports, barrages, seuils et digues,
 // lignes électriques de 60 kV et plus (filtre sur la tension), localités (nœuds), gués
 ok(/"railway"~"\^\(station\|yard\)\$"/.test(q) && /"aeroway"="aerodrome"/.test(q) && /"aeroway"="runway"/.test(q) && /"harbour"="yes"/.test(q) && /port\)\$/.test(q)
  && /dam\|weir/.test(q) && /"man_made"="dyke"/.test(q) && /"power"="line"\]\["voltage"~/.test(q) && /node\["place"~"\^\(city\|town\|village\)\$"\]/.test(q) && /node\["ford"="yes"\]/.test(q),
  "requête structurante : gares, triages, aérodromes, pistes, ports, barrages, seuils, digues, lignes électriques, localités, gués");
 ok(!/tertiary|track|residential\|track|stream|ditch|hedge|meadow|vineyard|level_crossing|hamlet|locality|minor_line|"power"="(cable|minor_line|tower)"/.test(q), "requête structurante : sans routes tertiaires, pistes, ruisseaux, haies, prairies, vignes, passages à niveau, hameaux, lieux-dits ni petites lignes électriques");
 // filtre de tension des lignes électriques : 60 kV et plus seulement (valeurs OSM en volts, listes séparées par « ; »)
 { const re = new RegExp(q.match(/"voltage"~"([^"]+)"/)[1]);
   ok(["63000", "90000", "225000", "400000", "225000;63000", "150000"].every(v => re.test(v)) && !["20000", "15000", "400", "1000", "6300", "1000000"].some(v => re.test(v)), "lignes électriques : 63, 90, 150, 225, 400 kV pris ; 20 kV, 15 kV, basse tension écartés"); }
 // taille de la requête : texte et corps POST encodé (une requête par tuile ; le volume des réponses n'est pas mesurable sans vrai serveur)
 { const qr = M.osmQuery(M.bbStr(M.bboxDivision(D.CENTRE)), "structurant"), corps = "data=" + encodeURIComponent(qr);
   console.log(`   mesure : requête structurante ${qr.length} caractères, corps POST ${corps.length} octets (requête complète GTIA : ${M.osmQuery(M.bbStr(M.bboxDivision(D.CENTRE))).length} caractères)`);
   ok(corps.length < 2000 && qr.length < 1200, `requête structurante raisonnable : ${qr.length} caractères, corps POST ${corps.length} octets (< 2 000)`); }
 ok(qc === M.osmQuery("1,2,3,4", "complet") && qc.includes(M.OSM_FILTRES) && M.OSM_VER === "q2", "requête complète (GTIA) inchangée, cache « q2 »");
 // tuiles : zones carrées GTIA identiques à l'ancien découpage ; rectangle Division en 6 × 2
 const ancien = b => { const wM = M.distM([b.w, (b.n + b.s)/2], [b.e, (b.n + b.s)/2]), k = wM > 21500 ? Math.ceil(wM/10500 - 0.05) : 1, t = [];
  for (let j = 0; j < k; j++) for (let i = 0; i < k; i++) t.push({s:b.s + (b.n - b.s)*j/k, n:b.s + (b.n - b.s)*(j + 1)/k, w:b.w + (b.e - b.w)*i/k, e:b.w + (b.e - b.w)*(i + 1)/k}); return t; };
 let pareil = true;
 for (const km of [10, 15, 20, 30, 40, 50]) for (const c of [{lng:0.3, lat:47.2}, {lng:14.25, lat:40.8}, {lng:24, lat:60}]) {
  const b = M.elargir(M.bboxFrom(c, km*1000), 500); if (JSON.stringify(M.tilesOf(b)) !== JSON.stringify(ancien(b))) pareil = false; }
 ok(pareil, "zones GTIA de 10 à 50 km : mêmes tuiles qu'avant le socle (mêmes clés de cache)");
 const bd = M.elargir(M.bboxDivision(D.CENTRE), 500), T = M.tilesOf(bd, "structurant"), keys = M.tileKeys(bd, "structurant");
 const aire = T.reduce((s, t) => s + (t.e - t.w)*(t.n - t.s), 0), ext = {w:Math.min(...T.map(t => t.w)), e:Math.max(...T.map(t => t.e)), s:Math.min(...T.map(t => t.s)), n:Math.max(...T.map(t => t.n))};
 ok(T.length === 12 && Math.abs(aire - (bd.e - bd.w)*(bd.n - bd.s)) < 1e-9 && ["w", "e", "s", "n"].every(k => Math.abs(ext[k] - bd[k]) < 1e-12), "rectangle Division + marge : 12 tuiles (6 × 2) qui pavent exactement le rectangle, rien au-delà");
 const lx = M.distM([T[0].w, T[0].s], [T[0].e, T[0].s]), ly = M.distM([T[0].w, T[0].s], [T[0].w, T[0].n]);
 ok(lx > 19000 && lx < 21000 && ly > 19000 && ly < 21000 && keys.every(k => k.startsWith("d2|")), `tuiles d'environ 20 km (${Math.round(lx)} × ${Math.round(ly)} m), cache « d2 » séparé du GTIA (« d1 » avant l'ajout des faits complémentaires : requête différente)`);
 // pentes sur un rectangle : plan incliné connu, et carré identique à l'ancien appel
 const b = M.bboxRect({lng:2, lat:47}, 6000, 2000), pente = 0.05, kx = 111320*Math.cos(47*Math.PI/180);
 const elev = (lon, lat) => 100 + pente*(lon - b.w)*kx;
 const r = M.slopes(elev, b, 12, 500, 4);
 ok(r.sl.length === 48 && Math.abs(r.sl[17] - 5) < 0.05 && Math.abs(r.gx[17] - pente) < 1e-3 && Math.abs(r.gy[17]) < 1e-3, `pentes 12 × 4 : plan incliné de 5 % vers l'est retrouvé (${r.sl[17].toFixed(3)} %)`);
 const bq = M.bboxFrom({lng:2, lat:47}, 3000), e2 = (lon, lat) => 50 + 30*Math.sin(lon*400) + 20*Math.cos(lat*300);
 const a1 = M.slopes(e2, bq, 30, 100), a2 = M.slopes(e2, bq, 30, 100, 30);
 ok(["sl", "el", "gx", "gy"].every(k => memes(a1[k], a2[k])), "grille carrée : slopes(…, n) = slopes(…, n, n)");
}

/* ---------- 6. démonstration Division ---------- */
section("démonstration Division (terrain-div-demo.json) : contenu, coupure humide, gel");
{
 const txt = fs.readFileSync(D.CIBLE, "utf8"), doc = JSON.parse(txt), f = doc.faits;
 ok(doc.version === 4 && doc.echelon === "DIV" && f.nx === 240 && f.ny === 80 && f.maille_m === 500 && f.profil_osm === "structurant", "contrat v4, Division, 240 × 80 mailles de 500 m, profil structurant");
 const b = f.bbox, km = (a, c) => M.distM(a, c)/1000, mid = (b.s + b.n)/2;
 ok(Math.abs(km([b.w, mid], [b.e, mid]) - 120) < 0.5 && Math.abs(km([b.w, b.s], [b.w, b.n]) - 40) < 0.2, "emprise de 120 km (ouest-est) sur 40 km (sud-nord)");
 M.chargerTerrain(JSON.parse(txt)); const G = M.G, N = G.n*G.ny;
 ok(JSON.stringify(M.documentTerrain()) === txt, "rouverte puis réexportée : document identique octet pour octet");
 // faits seulement (décision du 01/12/2026) : ni couloirs de mobilité, ni axes d'approche, ni leurs réglages dans le document Division ;
 // la zone GTIA (terrain-demo.json) les garde (contrôlé ci-dessous)
 const PA = doc.resultats.par_arme, cles = Object.values(PA).flatMap(Object.keys);
 ok(Object.keys(PA).join() === "chenille,roue,logistique" && !cles.some(k => /couloir|axe/.test(k)) && !/largeur_couloir_m|surface_min_couloir_km2|ecart_max_axe_m|axes_approche|couloirs_mobilite/.test(txt)
  && cles.includes("goulets") && cles.includes("zones_coupees"), "document Division : ni couloirs_mobilite, ni couloirs, ni axes_approche, ni réglages de couloir ou d'axe (goulets et zones coupées gardés)");
 { const g3 = JSON.parse(fs.readFileSync(path.join(ROOT, "terrain-demo.json"), "utf8")), a3 = g3.resultats.par_arme.roue;
  ok("couloirs_mobilite" in a3 && "couloirs" in a3 && "axes_approche" in a3 && g3.parametres.largeur_couloir_m === 500 && g3.parametres.ecart_max_axe_m === 2000, "document GTIA (terrain-demo.json) : couloirs, axes et réglages inchangés"); }
 // relief : une ligne de hauteurs ouest-est au nord (sommet de chaque colonne dans la bande nord, au moins 150 m au-dessus de la médiane)
 const el = [...G.el].sort((a, c) => a - c), med = el[N >> 1]; let cols = 0;
 for (let i = 0; i < G.n; i++) { let jm = 0; for (let j = 0; j < G.ny; j++) if (G.el[j*G.n + i] > G.el[jm*G.n + i]) jm = j; if (jm <= 20) cols++; }
 ok(el[N - 1] - med > 150 && cols > 0.95*G.n, `ligne de hauteurs ouest-est au nord : sommet ${Math.round(el[N - 1] - med)} m au-dessus de la médiane, crête au nord dans ${cols}/${G.n} colonnes`);
 // eau, forêts, villes : composantes connexes
 const comps = (k, s) => M.labelMask(Uint8Array.from(G.L[k], v => v >= s ? 1 : 0)).comps.filter(c => c.length >= 20);
 ok(comps("foret", 0.5).length === 2, "deux massifs forestiers (" + comps("foret", 0.5).map(c => c.length*0.25 + " km²").join(", ") + ")");
 ok(comps("bati", 0.5).length >= 3, "trois villes au moins (" + comps("bati", 0.5).length + " zones bâties de plus de 5 km²)");
 // eau : la mer (au nord-est, ajoutée avec le littoral de démonstration) est à 0 m ou moins ; les plans d'eau au-dessus
 const mer = cs => cs.filter(c => G.el[c] <= 0).length >= cs.length/2, ce = comps("eau", 0.5);
 ok(ce.filter(c => !mer(c)).length === 1, "un grand plan d'eau hors mer (" + ce.filter(c => !mer(c)).map(c => c.length*0.25 + " km²").join() + ")");
 ok(ce.filter(mer).length === 1 && ce.filter(mer).every(cs => cs.every(c => (c % G.n) >= 200 && ((c/G.n) | 0) <= 20)), "une mer au nord-est (" + ce.filter(mer).map(c => c.length*0.25 + " km²").join() + ")");
 // réseau
 const hw = new Set(G.ways.map(w => w.hw).filter(Boolean));
 ok(["motorway", "motorway_link", "primary", "secondary"].every(h => hw.has(h)) && G.ways.some(w => w.rail) && G.feats.filter(x => x.type === "echangeur").length >= 3, "réseau : autoroutes et bretelles, routes principales et secondaires, voie ferrée, échangeurs");
 // grande coupure humide : 3 à 5 ponts ; tous détruits = le nord coupé du sud pour toutes les classes
 const riv = G.rivs.find(r => r.nm === "Rivière de démonstration"), ponts = G.feats.map((x, i) => [x, i]).filter(([x]) => x.type === "pont" && M.distTrace([x.lon, x.lat], riv.g) < 300);
 ok(riv.w === 120 && riv.wm >= 118 && riv.wm <= 124 && riv.p === 4, `grande coupure humide : 120 m (mesurée ${riv.wm} m) × 4 m`);
 ok(ponts.length >= 3 && ponts.length <= 5, ponts.length + " ponts sur la grande coupure : " + ponts.map(([x]) => x.nm).join(", "));
 const nord = 10*G.n + 120, sud = 72*G.n + 120;
 ok(M.armes().every(k => isFinite(M.search([nord], k)[sud])), "ponts intacts : passage nord → sud pour les trois classes");
 G.coupures = ponts.map(([x], q) => ({ouvrage:x.id, type:"pont", etat:"detruit", lon:x.lon, lat:x.lat, t:q})); M.recalcReseau();
 ok(M.armes().every(k => !isFinite(M.search([nord], k)[sud]) && G.isoPct[k] > 20), "ponts détruits : sud coupé du nord pour chaque classe (" + M.armes().map(k => k + " " + G.isoPct[k].toFixed(0) + " %").join(", ") + ")");
 // gel : plus long bloc de l'ouverture sans rendre la main (séquences)
 let t = performance.now(), max = 0; const gen = M.ouvrirTerrainEtapes(JSON.parse(txt)); let r;
 while (!(r = gen.next()).done) { const u = performance.now(); max = Math.max(max, u - t); t = u; } max = Math.max(max, performance.now() - t);
 ok(max < 1000, `ouverture de la démonstration par étapes : plus long bloc ${Math.round(max)} ms (< 1 s)`);
}

/* ---------- 7. empreinte d'une zone Division (références des outils Ennemi et Radars) ---------- */
section("empreinte d'une zone Division : document = zone ouverte (Ennemi, Radars)");
{
 const c2 = vm.createContext({console, atob, btoa, performance, setTimeout, requestAnimationFrame:f => setTimeout(f, 0)});
 vm.runInContext("var G = null, P = null;", c2);
 for (const f of ["moteur-terrain.js", "doctrine.js", "moteur-ennemi.js", "moteur-radar.js"]) vm.runInContext(fs.readFileSync(path.join(ROOT, f), "utf8"), c2, {filename:f});
 c2.doc = JSON.parse(fs.readFileSync(D.CIBLE, "utf8")); vm.runInContext("chargerTerrain(JSON.parse(JSON.stringify(doc)))", c2);
 const r = vm.runInContext("[ME.empreinteTerrain(doc), ME.empreinteTerrain(G), MR.empreinteTerrain(doc), MR.empreinteTerrain(G)]", c2);
 ok(r.every(x => x === r[0]), "même empreinte calculée sur le document v4 et sur la zone ouverte, outils Ennemi et Radars (" + r[0] + ")");
 // réglages des produits divisionnaires (P.division, posés par l'outil Terrain) : hors empreinte, un travail Ennemi ou Radars reste importable
 vm.runInContext(fs.readFileSync(path.join(ROOT, "analyse-division.js"), "utf8"), c2, {filename:"analyse-division.js"});
 const apres = vm.runInContext(`AD.completer(P); const a = [ME.empreinteTerrain(G), MR.empreinteTerrain(G)];
  P.division.nb_fuseaux = 2; P.division.sens_effort = "N-S"; P.division.classe_reference = "roue"; P.division.largeur_couloir_brigade_m = 4500;
  const d2 = JSON.parse(JSON.stringify(doc)); d2.parametres = JSON.parse(JSON.stringify(P));
  a.concat([ME.empreinteTerrain(G), MR.empreinteTerrain(G), ME.empreinteTerrain(d2), MR.empreinteTerrain(d2)])`, c2);
 ok(apres.every(x => x === r[0]), "ouverture dans Terrain (P.division complété) puis réglages divisionnaires changés (fuseaux, effort, classe, couloir) : empreinte inchangée (" + apres.join(", ") + ")");
 const pente = vm.runInContext(`const s0 = P.seuil_GO; P.seuil_GO = s0 + 0.1; const e = [ME.empreinteTerrain(G), MR.empreinteTerrain(G)]; P.seuil_GO = s0; e`, c2);
 ok(pente.every(x => x !== r[0]) && pente[0] === pente[1], "un paramètre de mobilité changé (seuil GO) change toujours l'empreinte (" + pente[0] + ")");
}

section("noms OSM lisibles (français, anglais, international, sinon translittération du cyrillique)");
{
 const n = t => vm.runInContext("nomOSM(" + JSON.stringify(t) + ")", ctx), n2 = (t, k) => vm.runInContext("nomOSM(" + JSON.stringify(t) + ", " + JSON.stringify(k) + ")", ctx);
 ok(n({name:"Таганрог", "name:en":"Taganrog", "name:fr":"Taganrog (FR)"}) === "Taganrog (FR)", "name:fr d'abord");
 ok(n({name:"Таганрог", "name:en":"Taganrog"}) === "Taganrog", "puis name:en");
 ok(n({name:"Ростов", int_name:"Rostov"}) === "Rostov", "puis int_name");
 ok(n({name:"Кальміуське"}) === "Kalmiouske" && n({name:"Щастя"}) === "Chtchastia" && n({name:"Жовте озеро"}) === "Jovte ozero" && n({name:"Чугуев"}) === "Tchougouev", "sinon translittération à la française (ukrainien, russe), majuscules gardées");
 ok(n({name:"Paris"}) === "Paris" && n({}) === "" && n2({"bridge:name":"Міст"}, "bridge:name") === "Mist", "nom latin inchangé, nom absent vide, autres clés de nom");
}

console.log(`${nb} vérifications, ${ko} échec(s)`);
process.exit(ko ? 1 : 0);
