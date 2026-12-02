/* Tests des zones voisines raccordées (Node pur, sans navigateur) :  node tests/raccord.js      (VERBEUX=1 : vérifications réussies aussi)
   Choix de l'utilisateur (02/12/2026) : plusieurs zones enregistrées du même échelon et de la même maille, accolées ou se chevauchant,
   forment une NOUVELLE zone calculée d'un bloc sur l'emprise englobante de leur réunion ; masque = réunion des cadres des zones sources
   (moteur-terrain.js : analyseRaccord, empriseRaccord, G.raccord, masqueReunion, contoursReunion).
   - géométrie : contour de la réunion (zones accolées, chevauchantes, orientées, disjointes), point dans la réunion, lignes et anneaux coupés ;
   - refus : une seule zone, échelons ou mailles différents, zones disjointes (écart annoncé), contact en un point, emprise trop grande ;
   - zone raccordée de deux zones GTIA accolées (la seconde décalée vers le nord) : itinéraire de A (zone 1) à B (zone 2) qui traverse la
     jonction sans sortir de la réunion, rien hors zone, coupures et saisies d'eau des zones sources reprises (par identifiant, par position),
     contrat v4 (faits.raccord, masque_zone, aller-retour octet pour octet, faits.raccord illisible = zone sans masque), empreinte,
     outils Ennemi (axe de part en part) et Radars (rien hors zone), exports coupés ;
   - Division : deux moitiés de la démonstration Division raccordées (mêmes faits que la démonstration dans la réunion) ;
   - non-régression : démonstrations GTIA et Division, et zone orientée, identiques octet pour octet au code d'avant (révision fa13df5). */
"use strict";
const fs = require("fs"), path = require("path"), vm = require("vm"), {execFileSync} = require("child_process");
const ROOT = path.resolve(__dirname, "..");
let nb = 0, ko = 0;
const ok = (c, msg) => { nb++; if (!c) { ko++; console.log("  ÉCHEC : " + msg); } else if (process.env.VERBEUX) console.log("  ok : " + msg); };
const section = t => console.log("- " + t);
const lire = f => fs.readFileSync(path.join(ROOT, f), "utf8");
const REF = process.env.REF || "fa13df5";   // dernier commit avant les zones raccordées (branche export-nvg)
const lireRef = f => { try { return execFileSync("git", ["show", REF + ":" + f], {cwd:ROOT, encoding:"utf8", maxBuffer:1 << 26}); } catch(e) { return null; } };
function contexte(src){
 const ctx = vm.createContext({console, atob, btoa, performance, setTimeout, requestAnimationFrame:f => setTimeout(f, 0)});
 vm.runInContext("var G = null, P = null;", ctx);
 for (const [f, s] of src) vm.runInContext(s, ctx, {filename:f});
 return new Proxy({}, {get:(_, k) => vm.runInContext(k, ctx), set:(_, k, v) => { ctx.__v = v; vm.runInContext(k + " = __v", ctx); return true; }});
}
const FICHIERS = ["moteur-terrain.js", "analyse-division.js", "doctrine.js", "moteur-ennemi.js", "moteur-radar.js"];
const M = contexte(FICHIERS.map(f => [f, lire(f)]));
const plat = o => JSON.stringify(o, (k, v) => ArrayBuffer.isView(v) ? Array.from(v) : v);
const DEMO_DIV = () => JSON.parse(lire("terrain-div-demo.json")), DEMO = () => JSON.parse(lire("terrain-demo.json"));
const presque = (a, b, t) => Math.abs(a - b) <= t;
const aire = r => { let a = 0; for (let q = 0; q < r.length - 1; q++) a += r[q][0]*r[q+1][1] - r[q+1][0]*r[q][1]; return a/2; };
const ringB = b => [[b.w, b.n], [b.e, b.n], [b.e, b.s], [b.w, b.s], [b.w, b.n]];
// document minimal d'une zone enregistrée (ce que lit analyseRaccord) : cadre nord-sud b, maille cell, échelon
const docZone = (id, nom, b, cell, ech, extra) => Object.assign({format:"terrain-gtia", version:ech === "DIV" ? 4 : 3, id, nom, date:"02/12/2026", t:1,
 faits:{bbox:b, n:Math.round((b.e - b.w)*M.kxDe((b.s + b.n)/2)/cell), maille_m:cell}, coupures:[], saisies_eau:[], journal_coupures:[]}, ech === "DIV" ? {echelon:"DIV"} : {}, extra || {});

/* ---------- 1. géométrie ---------- */
section("géométrie : contour de la réunion, point dans la réunion, découpes");
{
 const c = {lng:2, lat:47}, b1 = M.bboxFrom(c, 4000), dx = b1.e - b1.w, dy = b1.n - b1.s;
 const b2 = {w:b1.e, e:b1.e + dx, s:b1.s, n:b1.n}, b3 = {w:b1.e, e:b1.e + dx, s:b1.s + dy/2, n:b1.n + dy/2}, b4 = {w:b1.w + dx/2, e:b1.e + dx/2, s:b1.s + dy/2, n:b1.n + dy/2};
 const C12 = M.contoursReunion([ringB(b1), ringB(b2)]);
 ok(C12.length === 1 && C12[0].length === 5 && presque(aire(C12[0]), 2*dx*dy, 1e-12), "zones accolées bord à bord : un seul contour, rectangle de 4 coins (couture effacée), aire = somme");
 const C13 = M.contoursReunion([ringB(b1), ringB(b3)]);
 ok(C13.length === 1 && C13[0].length === 9 && presque(aire(C13[0]), 2*dx*dy, 1e-12), "zones accolées décalées d'une demi-zone : un contour à 8 coins, aire = somme");
 const C14 = M.contoursReunion([ringB(b1), ringB(b4)]);
 ok(C14.length === 1 && presque(aire(C14[0]), 2*dx*dy - dx*dy/4, 1e-12), "zones qui se chevauchent d'un quart : un contour, aire = somme − chevauchement");
 const C1d = M.contoursReunion([ringB(b1), ringB({w:b1.e + dx, e:b1.e + 2*dx, s:b1.s, n:b1.n})]);
 ok(C1d.length === 2, "zones disjointes : deux contours");
 const cad = M.cadreOriente({lng:b1.e, lat:c.lat}, 4000, 3000, 30), ro = [...cad.coins, cad.coins[0]];
 const C1o = M.contoursReunion([ringB(b1), ro]), ai = aire(C1o[0]);
 ok(C1o.length === 1 && ai > dx*dy && ai < dx*dy + Math.abs(aire(ro)), "zone nord-sud et zone orientée qui la chevauche : un contour, aire entre la plus grande et la somme");
 const A = [ringB(b1), ringB(b3)];
 ok(M.dansReunion(A, c.lng, c.lat) && M.dansReunion(A, b1.e + dx/2, b1.n) && !M.dansReunion(A, b1.e + dx/2, b1.s + dy/4) && !M.dansReunion(A, b1.w + dx/4, b1.n + dy/4),
  "point dans la réunion : centres et couture dedans, coins vides de l'emprise dehors");
 ok(M.dansReunion(A, b1.e, c.lat), "point sur la couture des deux zones : dans la réunion (pas de trou)");
 // ligne qui traverse la couture : un seul morceau ; ligne qui sort puis rentre : deux morceaux
 const L1 = M.couperLignePolys([[b1.w + dx/2, c.lat], [b1.e + dx/2, c.lat + dy/4]], A);
 ok(L1.length === 1 && L1[0].length >= 2, "ligne de la zone 1 à la zone 2 par la couture : un seul morceau");
 const L2 = M.couperLignePolys([[b1.w + dx/4, b1.s + dy/8], [b1.e + dx*0.75, b1.s + dy/8]], A);
 ok(L2.length === 1 && presque(L2[0][L2[0].length-1][0], b1.e, 1e-12), "ligne qui sort de la réunion par le vide au sud-est : coupée à la couture");
 // anneau de l'emprise coupé à la réunion : morceaux disjoints, aire totale = aire de la réunion
 const E = {w:b1.w, e:b3.e, s:b1.s, n:b3.n}, Pc = M.couperAnneauReunion(ringB(E), [ringB(b1), ringB(b4)]), at = Pc.reduce((s, r) => s + Math.abs(aire(r)), 0);
 ok(Pc.length >= 2 && presque(at, 2*dx*dy - dx*dy/4, 1e-12), `anneau de l'emprise coupé à la réunion de zones chevauchantes : ${Pc.length} morceaux disjoints, aire = réunion (sans double compte)`);
 const g = {b:E, n:80, ny:60, raccord:M.lireRaccord({sources:[{id:"a", nom:"a", anneau:ringB(b1)}, {id:"b", nom:"b", anneau:ringB(b3)}]})}, m = M.masqueReunion(g); let s = 0; for (const v of m) s += v;
 ok(s === 2*40*40, `masque de la réunion : ${s} mailles = deux zones de 40 × 40 mailles`);
 const D = M.couperDossiersZone([{nom:"x", items:[{nom:"dedans", pt:[c.lng, c.lat]}, {nom:"dehors", pt:[b1.w + dx/4, b1.n + dy/4]}, {nom:"l", ligne:[[E.w, E.s], [E.e, E.n]]}, {nom:"p", polys:[ringB(E)]}]}], g);
 ok(D[0].items.map(i => i.nom).join() === "dedans,l,p" && D[0].items[2].polys.length >= 2, "dossiers d'export coupés à la réunion : point dehors retiré, ligne et polygone découpés");
 const V = M.voileHorsZone(g); ok(V && V.geometry.type === "MultiPolygon" && V.geometry.coordinates[0].length === 2, "voile « hors zone » : emprise percée du contour de la réunion");
 ok(M.zoneDecoupee(g) && !M.zoneDecoupee({b:E, n:80}) && M.contoursZone(g).length === 1, "zoneDecoupee, contoursZone");
}

/* ---------- 2. refus ---------- */
section("refus : échelons, mailles, zones disjointes, contact en un point, emprise trop grande");
{
 const c = {lng:2, lat:47}, b1 = M.bboxFrom(c, 10000), dx = b1.e - b1.w, dy = b1.n - b1.s;
 const z1 = docZone("z1", "Alpha", b1, 100), z2 = docZone("z2", "Bravo", {w:b1.e, e:b1.e + dx, s:b1.s, n:b1.n}, 100);
 const R0 = M.analyseRaccord([z1, z2]);
 ok(R0.ok && R0.echelon === "GTIA" && R0.n === 200 && R0.ny === 100 && presque(R0.km2, 200, 1e-6) && presque(R0.facteur, 1, 0.01), `deux zones GTIA de 10 km accolées : acceptées, emprise ${R0.n} × ${R0.ny} mailles, ${R0.km2} km², facteur ${R0.facteur.toFixed(2)}`);
 let R = M.analyseRaccord([z1]); ok(!R.ok && /au moins deux/.test(R.erreur), "une seule zone : refus (« " + R.erreur + " »)");
 R = M.analyseRaccord([z1, docZone("zd", "Division", M.bboxDivision({lng:2.6, lat:47}), 500, "DIV")]);
 ok(!R.ok && /Échelons différents/.test(R.erreur) && /Division/.test(R.erreur), "échelons différents : refus (« " + R.erreur + " »)");
 R = M.analyseRaccord([z1, docZone("z3", "Charlie", {w:b1.e, e:b1.e + dx, s:b1.s, n:b1.n}, 200)]);
 ok(!R.ok && /Mailles différentes/.test(R.erreur), "mailles différentes : refus (« " + R.erreur + " »)");
 const gap = 1500/M.kxDe(47), z4 = docZone("z4", "Delta", {w:b1.e + gap, e:b1.e + gap + dx, s:b1.s, n:b1.n}, 100);
 R = M.analyseRaccord([z1, z4]);
 ok(!R.ok && /Zones disjointes/.test(R.erreur) && /« Alpha » et « Delta »/.test(R.erreur) && /1,5 km/.test(R.erreur) && /chevauch/.test(R.erreur), "zones disjointes (1,5 km d'écart) : refus, écart chiffré, conseil (« " + R.erreur + " »)");
 R = M.analyseRaccord([z1, docZone("z5", "Echo", {w:b1.e, e:b1.e + dx, s:b1.n, n:b1.n + dy}, 100)]);
 ok(!R.ok && /un point/.test(R.erreur), "zones qui ne se touchent que par un coin : refus (« " + R.erreur + " »)");
 const zs = [0, 1, 2, 3, 4, 5].map(k => docZone("g" + k, "G" + k, {w:b1.w + k*dx, e:b1.e + k*dx, s:b1.s, n:b1.n}, 100));
 R = M.analyseRaccord(zs.slice(0, 5)); ok(R.ok && presque(R.km2, 500, 1e-6), "cinq zones GTIA de 10 km en ligne : 500 km², acceptées");
 const big = [docZone("b1", "Grande 1", M.bboxFrom(c, 50000), 100), docZone("b2", "Grande 2", M.bboxFrom({lng:c.lng + 40000/M.kxDe(47), lat:47}, 50000), 100)];
 R = M.analyseRaccord(big);
 ok(!R.ok && /Emprise trop grande/.test(R.erreur) && /4[\s\u202f\u00a0]500 km²/.test(R.erreur) && /2[\s\u202f\u00a0]500 km²/.test(R.erreur), "deux zones GTIA de 50 km : emprise de 90 × 50 km refusée, km² et plafond annoncés (« " + R.erreur + " »)");
 const D1 = docZone("d1", "Div 1", M.bboxDivision({lng:38.5, lat:47.26}), 500, "DIV"), Db = D1.faits.bbox, ddx = Db.e - Db.w;
 R = M.analyseRaccord([D1, docZone("d2", "Div 2", {w:Db.e, e:Db.e + ddx, s:Db.s, n:Db.n}, 500, "DIV")]);
 ok(R.ok && R.echelon === "DIV" && R.n === 480 && R.ny === 80 && presque(R.km2, 9600, 1e-6), `deux zones Division accolées (240 × 40 km) : acceptées, ${R.km2} km²`);
 R = M.analyseRaccord([D1, docZone("d2", "Div 2", {w:Db.e, e:Db.e + ddx, s:Db.s, n:Db.n}, 500, "DIV"), docZone("d3", "Div 3", {w:Db.e + ddx, e:Db.e + 2*ddx, s:Db.s, n:Db.n}, 500, "DIV")]);
 ok(R.ok && presque(R.km2, 14400, 1e-6), "trois zones Division en ligne (360 × 40 km = 14 400 km²) : au plafond, acceptées");
 R = M.analyseRaccord([D1, docZone("d4", "Div 4", {w:Db.e, e:Db.e + ddx, s:Db.n, n:Db.n + (Db.n - Db.s)}, 500, "DIV"), docZone("d5", "Div 5", {w:Db.w, e:Db.e, s:Db.n, n:Db.n + (Db.n - Db.s)}, 500, "DIV"), docZone("d6", "Div 6", {w:Db.e + ddx, e:Db.e + 2*ddx, s:Db.n, n:Db.n + (Db.n - Db.s)}, 500, "DIV")]);
 ok(!R.ok && /Emprise trop grande/.test(R.erreur) && /Division/.test(R.erreur), "quatre zones Division (360 × 80 km) : refus (« " + R.erreur + " »)");
 R = M.analyseRaccord([z1, Object.assign({}, z1)]); ok(!R.ok && /deux fois/.test(R.erreur), "même zone cochée deux fois : refus");
}

/* ---------- 3. zone raccordée GTIA : deux zones accolées, la seconde décalée vers le nord ---------- */
section("zone raccordée GTIA (deux zones de 4 km accolées) : itinéraire A (zone 1) → B (zone 2) par la jonction, saisies reprises");
const C = {lng:2, lat:47}, B1 = M.bboxFrom(C, 4000), DX = B1.e - B1.w, DY = B1.n - B1.s, B2 = {w:B1.e, e:B1.e + DX, s:B1.s + DY/2, n:B1.n + DY/2};
// pont de la zone 2 (ruisseau ouest-est au milieu de la zone 2, route nord-sud qui le franchit) ; ouvrage « pont:n2 » (plus petit nœud OSM)
const PONT = {lon:B2.w + DX*0.75, lat:(B2.s + B2.n)/2};
function zoneRaccordee(Mx, saisies){
 const z1 = docZone("zA", "Alpha", B1, 100, null, {t:10, coupures:saisies ? [{ouvrage:"pont:n999", type:"pont", lon:PONT.lon + 20/Mx.kxDe(47), lat:PONT.lat, nm:"ancien", etat:"bloque", t:5}] : [],
  journal_coupures:[{t:5, txt:"pont bloqué"}]});
 const z2 = docZone("zB", "Bravo", B2, 100, null, {t:20, coupures:saisies ? [{ouvrage:"pont:n2", type:"pont", lon:PONT.lon, lat:PONT.lat, nm:"Pont de Bravo", etat:"detruit", t:7}] : [],
  saisies_eau:saisies ? [{troncon:"eau:x", largeur_m:12, profondeur_m:2, source:"reco", nm:"", lon:PONT.lon - 300/Mx.kxDe(47), lat:PONT.lat, t:8}] : []});
 const R = Mx.analyseRaccord([z1, z2]);
 const {b, n, ny} = R, cell = 100, S = Mx.S, W = n*S, Wy = ny*S, N = n*ny;
 const L = {}; for (const k of Mx.LAYERS) L[k] = new Float32Array(N);
 const f = {b, n, ny, cell, W, Wy, S, sl:new Float32Array(N), el:new Float32Array(N).fill(100), gx:new Float32Array(N), gy:new Float32Array(N), L, M:new Uint8Array(W*Wy), ways:[], pnodes:[], rivs:[], rus:null};
 const X = lon => (lon - b.w)/(b.e - b.w)*W, Y = lat => (b.n - lat)/(b.n - b.s)*Wy, lon = x => b.w + x/W*(b.e - b.w), lat = y => b.n - y/Wy*(b.n - b.s);
 // forêt dense dans les coins vides de l'emprise (hors de la réunion) : elle ne doit compter nulle part
 const m = Mx.masqueReunion({b, n, ny, raccord:R.raccord}); for (let k = 0; k < N; k++) if (!m[k]) L.foret[k] = 1;
 const yR = Math.round(Y(PONT.lat)); for (let x = Math.round(X(B2.w)) + 4; x < Math.round(X(B2.e)) - 4; x++) f.M[yR*W + x] |= Mx.BIT.ruisseau;
 const xr = X(PONT.lon);
 f.ways.push({hw:"secondary", br:0, tu:0, fd:0, nm:"D1", nd:[1, 2], g:[[lon(xr), lat(Y(B2.n) + 2)], [lon(xr), lat(yR - 2)]]});
 f.ways.push({hw:"secondary", br:1, tu:0, fd:0, nm:"Pont de Bravo", nd:[2, 3], g:[[lon(xr), lat(yR - 2)], [lon(xr), lat(yR + 2)]]});
 f.ways.push({hw:"secondary", br:0, tu:0, fd:0, nm:"D1", nd:[3, 4], g:[[lon(xr), lat(yR + 2)], [lon(xr), lat(Y(B2.s) - 2)]]});
 for (let j = Math.ceil((b.n - B2.n)/(b.n - b.s)*ny); j < Math.floor((b.n - B2.s)/(b.n - b.s)*ny); j++) L.route[j*n + Math.floor(xr/S)] = 0.1;
 f.rivs = [{id:"eau:x", g:[[lon(X(B2.w) + 4), PONT.lat], [lon(X(B2.e) - 4), PONT.lat]], type:"stream", nm:""}];
 Mx.nouvelleZone(b, f, {id:"zR", nom:"Raccord Alpha + Bravo", date:"test", raccord:R.raccord});
 Mx.G.coupures = R.saisies.coupures; Mx.G.saisiesEau = R.saisies.saisiesEau; Mx.G.journal = R.saisies.journal;
 Mx.P = Mx.withDefaultsTerrain({}, "GTIA");
 Mx.G.F = Mx.barriers(f.M, n, W, ny, S);
 Mx.idsCoursEau(Mx.G.rivs); Mx.buildNetwork(); Mx.appliquerSaisiesEau(); Mx.compute(); Mx.finirTerrain();
 return {R, m, z1, z2};
}
let DOC_R = null;
{
 const {R, m} = zoneRaccordee(M, true), G = M.G, n = G.n, ny = G.ny, N = n*ny; let nz = 0; for (const v of m) nz += v;
 ok(G.raccord && G.masque && M.nbZone() === nz && nz === 2*40*40 && n === 80 && ny === 60, `zone raccordée : emprise ${n} × ${ny} mailles, ${nz} mailles dans la réunion (2 × 40 × 40), masque posé`);
 let hz = true; for (let c = 0; c < N; c++) if (!m[c] && (G.cls.roue[c] !== M.HORS_ZONE || G.v.roue[c] !== 0 || G.vueCnt[c])) hz = false;
 ok(hz, "hors de la réunion (coins vides de l'emprise) : classe HORS_ZONE, vitesse nulle, ni vue");
 const d = M.documentTerrain(), pc = d.resultats.par_arme.roue.pourcentages_hors_eau;
 ok(pc.NO_GO === 0, `forêt dense hors de la réunion non comptée : NO-GO roue ${pc.NO_GO} %`);
 // itinéraire A (zone 1, sud-ouest) → B (zone 2, nord-est)
 const A = {lng:B1.w + DX*0.2, lat:B1.s + DY*0.15}, Bp = {lng:B2.w + DX*0.3, lat:B2.n - DY*0.1}, a = M.cellAt(A), bc = M.cellAt(Bp);
 ok(a >= 0 && bc >= 0 && M.dansReunion([ringB(B1)], A.lng, A.lat) && M.dansReunion([ringB(B2)], Bp.lng, Bp.lat), "A dans la zone 1, B dans la zone 2 (cellAt ≥ 0)");
 const r = M.search([a], "roue", {}), ch = M.cheminVers(r, bc), cells = ch.map(w => w < N ? w : G.R.cell[w - N]).filter(c => c >= 0);
 const ll = cells.map(c => M.cellLL(c)), dans1 = ll.filter(p => M.dansReunion([ringB(B1)], p[0], p[1])).length, dans2 = ll.filter(p => M.dansReunion([ringB(B2)], p[0], p[1])).length;
 const xs = ll.map(p => p[0]), traverse = xs.some(x => x < B1.e) && xs.some(x => x > B1.e);
 ok(isFinite(r.T[bc]) && ch.length > 10, `itinéraire A → B trouvé (${(r.T[bc]*60).toFixed(1)} min, ${ch.length} nœuds)`);
 ok(cells.every(c => m[c] === 1), "itinéraire entièrement dans la réunion (ne coupe pas les coins vides)");
 ok(dans1 > 3 && dans2 > 3 && traverse, `itinéraire qui traverse la jonction : ${dans1} mailles dans la zone 1, ${dans2} dans la zone 2`);
 const jy = ll.flatMap((p, i) => i > 0 && (ll[i-1][0] < B1.e) !== (p[0] < B1.e) ? [(ll[i-1][1] + p[1])/2] : []);   // milieu du pas qui franchit la couture
 ok(jy.length >= 1 && jy.every(y => y >= B2.s - 1e-9 && y <= B1.n + 1e-9), "passage de la jonction sur le bord commun aux deux zones");
 // même trajet impossible dans chaque zone seule : B est hors de la zone 1 (témoin : zone 1 seule)
 const T2 = M.search([bc], "roue"); let at = 0; for (let c = 0; c < N; c++) if (isFinite(T2[c])) at++;
 ok(at === nz, `depuis B, toute la réunion est atteinte (${at} mailles), rien d'autre`);
 // saisies reprises : coupure par identifiant (zone 2), coupure par position (zone 1, ancien identifiant), saisie d'eau par identifiant
 const pont = G.feats.findIndex(f => f.type === "pont");
 const cId = G.coupures.find(x => x.nm === "Pont de Bravo"), cPos = G.coupures.find(x => x.nm === "ancien");
 ok(pont >= 0 && G.feats[pont].id === "pont:n2", "pont de la zone 2 retrouvé dans la zone raccordée (pont:n2)");
 ok(G.coupures.length === 2 && cId.ouvrage === "pont:n2" && cId.i === pont && cPos.ouvrage === "pont:n2" && cPos.i === pont, "coupures des deux zones reprises : l'une par identifiant d'ouvrage, l'autre par position (ancien identifiant pont:n999 rattaché au pont à 20 m)");
 ok(G.coupe[pont] === 1, "pont coupé dans la zone raccordée");
 ok(G.saisiesEau.length === 1 && G.saisiesEau[0].i === 0 && G._saisieEau.get("eau:x").largeur_m === 12, "saisie de cours d'eau de la zone 2 reprise (largeur 12 m)");
 ok(G.journal.length === 1 && /^\[Alpha\] pont bloqué$/.test(G.journal[0].txt), "journal des coupures repris, nom de la zone source en tête");
 // contrat v4 : faits.raccord, masque_zone, aller-retour
 const s1 = JSON.stringify(d); DOC_R = JSON.parse(s1);
 ok(d.version === 4 && d.faits.raccord && d.faits.raccord.sources.length === 2 && d.faits.raccord.sources.map(s => s.id + ":" + s.nom).join() === "zA:Alpha,zB:Bravo" && d.faits.masque_zone && !d.faits.cadre_oriente,
  "document v4 : faits.raccord (identifiants, noms, cadres des zones sources) et masque_zone, sans cadre_oriente");
 ok(d.faits.raccord.sources.every(s => s.anneau.length === 5 && s.echelon === "GTIA" && s.maille_m === 100) && d.faits.raccord.contours.length === 1, "sources : cadre (anneau), échelon, maille ; contour de la réunion");
 M.chargerTerrain(JSON.parse(s1)); const s2 = JSON.stringify(M.documentTerrain());
 ok(s1 === s2, "aller-retour export → ouverture → export : octet pour octet");
 ok(plat(M.G.masque) === plat(m) && M.G.coupe[pont] === 1, "zone rouverte : masque relu, pont toujours coupé");
 const sansM = JSON.parse(s1); delete sansM.faits.masque_zone; M.chargerTerrain(sansM);
 ok(plat(M.G.masque) === plat(m), "document sans masque_zone : masque recalculé depuis faits.raccord, identique");
 const inc = JSON.parse(s1); inc.faits.raccord = {sources:[{id:"x"}]}; M.chargerTerrain(inc);
 ok(!M.G.raccord && !M.G.masque, "faits.raccord illisible : ignoré, zone lue sans masque");
 const zi = M.infoZone(DOC_R); ok(zi.raccord === 2 && zi.km === 8 && zi.km_y === 6, "infoZone : zone raccordée de 2 zones, emprise 8 × 6 km");
 // empreinte : contient les zones sources ; identique document / zone ouverte / Radars
 M.chargerTerrain(JSON.parse(s1)); const e1 = M.ME.empreinteTerrain(M.G);
 ok(e1 === M.ME.empreinteTerrain(JSON.parse(s1)) && e1 === M.MR.empreinteTerrain(M.G), "empreinte : document = zone ouverte = Radars");
 const aut = JSON.parse(s1); aut.faits.raccord.sources[1].id = "zC"; ok(M.ME.empreinteTerrain(aut) !== e1, "empreinte changée par les zones sources");
}

/* ---------- 4. outils Ennemi et Radars, exports, sur la zone raccordée ---------- */
section("outils Ennemi et Radars, exports : la zone raccordée comme une autre zone");
{
 M.chargerTerrain(JSON.parse(JSON.stringify(DOC_R)));
 const G = M.G, N = G.n*G.ny, Z = G.masque;
 const u = M.ME.uniteDepuisType("cie-meca", undefined, {id:"u1", nom:"1re cie", depart:[B1.w + DX*0.15, B1.s + DY*0.2], objectifs:[[B2.e - DX*0.15, B2.n - DY*0.2]], heure_depart_min:360});
 const ax = M.ME.axes(u);
 const xsAx = ax.length ? ax[0].coords.map(p => p[0]) : [];
 ok(ax.length >= 1 && ax.every(a => a.noeuds.every(w => w >= N ? G.R.cell[w - N] < 0 || Z[G.R.cell[w - N]] : Z[w])), `axes ennemis (${ax.length}) : toutes les mailles dans la réunion`);
 ok(xsAx.some(x => x < B1.e) && xsAx.some(x => x > B1.e), "axe ennemi de la zone 1 à la zone 2, de part en part de la jonction");
 const dehors = M.ME.uniteDepuisType("cie-meca", undefined, {id:"u2", nom:"x", depart:[B1.w + DX*0.2, B1.n + DY*0.3], objectifs:[[B2.e - DX*0.2, B2.n - DY*0.2]], heure_depart_min:360});
 let ad = []; try { ad = M.ME.axes(dehors); } catch(e) { ad = []; }
 ok(!ad.length || ad.every(a => !a.coords || a.coords.length < 2), "départ dans un coin vide de l'emprise (hors réunion) : aucun axe");
 const ZR = M.MR.grilleTerrain(G, {hauteur_foret_m:20, hauteur_bati_m:10});
 ok(ZR.zone === Z && ZR.raccord === G.raccord && !ZR.ok(0) && Z[0] === 0, "grille Radars : masque et contour de la réunion ; coin vide ni emplacement, ni position de tir");
 const c0 = M.cellAt({lng:B1.e, lat:(B2.s + B1.n)/2}), s = {c:c0, max_m:20000, min_m:0, secteur_deg:360, orient_deg:0, antenne_m:10};
 const pl = M.MR.balayage(ZR, s, {}); let vu = 0, vuD = 0; for (let c = 0; c < N; c++) if (pl[c] !== Infinity) { vu++; if (!Z[c]) vuD++; }
 ok(vu > 1000 && vuD === 0, `radar sur la jonction : ${vu} mailles vues, aucune hors de la réunion`);
 const R = M.MR.reseau(ZR, [pl], 2); ok(presque(R.zoneKm2, 32, 1e-9), `couverture rapportée à la réunion (${R.zoneKm2} km²)`);
}

/* ---------- 5. Division : deux moitiés de la démonstration raccordées ---------- */
section("Division : moitiés ouest et est de la démonstration raccordées (même terrain dans la réunion)");
{
 const doc = DEMO_DIV(), b = doc.faits.bbox, mid = (b.w + b.e)/2;
 const zO = docZone("dO", "Ouest", {w:b.w, e:mid, s:b.s, n:b.n}, 500, "DIV"), zE = docZone("dE", "Est", {w:mid, e:b.e, s:b.s, n:b.n}, 500, "DIV");
 const R = M.analyseRaccord([zO, zE]);
 ok(R.ok && R.n === 240 && R.ny === 80 && presque(R.facteur, 1, 1e-9), `raccord accepté : ${R.n} × ${R.ny} mailles, facteur ${R.facteur}`);
 // même grille que la démonstration : la zone raccordée porte exactement les faits de la démonstration, masque plein
 const d = JSON.parse(JSON.stringify(doc)); d.faits.raccord = {sources:R.sources}; d.id = "dR";
 M.chargerTerrain(d); M.AD.completer(M.P); const rR = M.AD.analyse();
 const E = contexte(FICHIERS.map(f => [f, lire(f)])); E.chargerTerrain(DEMO_DIV()); E.AD.completer(E.P); const rE = E.AD.analyse(); delete rR.ms; delete rE.ms;
 ok(M.G.raccord && M.nbZone() === 240*80 && M.G.raccord.contours.length === 1 && M.G.raccord.contours[0].length === 5, "masque plein (19 200 mailles), contour = rectangle de 120 × 40 km");
 ok(plat(M.G.cls) === plat(E.G.cls) && plat(M.G.hp) === plat(E.G.hp) && M.G.feats.length === E.G.feats.length, "classes de mobilité, points hauts et ouvrages identiques à la démonstration");
 ok(plat(rR.obstacles.coupures.map(c => c.cells.length)) === plat(rE.obstacles.coupures.map(c => c.cells.length)) && rR.pointsHauts.length === rE.pointsHauts.length, "faits Division (coupures humides, points hauts) identiques");
 ok(/Zone RACCORDÉE de 2 zones voisines \(« Ouest », « Est »\)/.test(M.AD.fiche()), "fiche factuelle : zone raccordée, zones sources nommées");
}

/* ---------- 6. non-régression : zones simples et zone orientée identiques au code d'avant ---------- */
section(`non-régression : documents ouverts par le code actuel et par celui de ${REF} (git)`);
{
 const src = FICHIERS.map(f => [f, lireRef(f)]);
 if (src.some(([, s]) => !s)) ok(false, "code de référence illisible par git (" + REF + ")");
 else {
  const ANC = contexte(src);
  const orienter = o => { const b = o.faits.bbox; o.faits.cadre_oriente = {orientation_deg:8, centre:[(b.w + b.e)/2, (b.s + b.n)/2], front_m:110000, profondeur_m:20000}; return o; };
  for (const [nom, doc, div] of [["GTIA (terrain-demo.json)", DEMO, false], ["Division (terrain-div-demo.json)", DEMO_DIV, true], ["Division orientée à 8°", () => orienter(DEMO_DIV()), true]]) {
   M.chargerTerrain(doc()); ANC.chargerTerrain(doc());
   ok(!M.G.raccord, nom + " : aucune zone raccordée");
   const a = JSON.stringify(M.documentTerrain()), b = JSON.stringify(ANC.documentTerrain());
   ok(a === b, `${nom} : document exporté identique octet pour octet (${a.length} octets)`);
   ok(plat([M.G.hp, M.G.gou, M.G.isoPct, M.G.zs, M.G.vueCnt, M.G.R, M.G.masque || null]) === plat([ANC.G.hp, ANC.G.gou, ANC.G.isoPct, ANC.G.zs, ANC.G.vueCnt, ANC.G.R, ANC.G.masque || null]), nom + " : points hauts, goulets, zones coupées, vues, réseau, masque identiques");
   if (div) { M.AD.completer(M.P); ANC.AD.completer(ANC.P); const rN = M.AD.analyse(), rA = ANC.AD.analyse(); delete rN.ms; delete rA.ms; ok(plat(rN) === plat(rA), nom + " : faits Division identiques"); }
   ok(M.ME.empreinteTerrain(M.G) === ANC.ME.empreinteTerrain(ANC.G) && M.MR.empreinteTerrain(M.G) === ANC.MR.empreinteTerrain(ANC.G), nom + " : empreinte inchangée (Ennemi, Radars)");
   const cz = M.couperDossiersZone([{nom:"x", items:[{nom:"l", ligne:[[0, 0], [1, 1]]}]}], M.G), ca = ANC.couperDossiersZone([{nom:"x", items:[{nom:"l", ligne:[[0, 0], [1, 1]]}]}], ANC.G);
   ok(plat(cz) === plat(ca) && plat(M.voileHorsZone(M.G)) === plat(ANC.voileHorsZone(ANC.G)), nom + " : exports coupés et voile identiques");
  }
  const z = M.infoZone(DEMO()), za = ANC.infoZone(DEMO()); delete z.raccord;
  ok(plat(z) === plat(za), "infoZone d'une zone simple : mêmes champs qu'avant (plus raccord = 0)");
 }
}

console.log(`${nb} vérifications, ${ko} échec(s)`);
process.exit(ko ? 1 : 0);
