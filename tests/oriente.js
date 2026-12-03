/* Tests du rectangle orienté, calcul masqué (Node pur, sans navigateur) :  node tests/oriente.js      (VERBEUX=1 : vérifications réussies aussi)
   Choix de l'utilisateur (02/12/2026) : le cadre de la zone (GTIA ou Division) peut être tourné ; la grille reste nord-sud sur l'emprise
   englobante du rectangle tourné, les mailles hors du rectangle sont masquées (moteur-terrain.js : empriseAnalyse, G.cadre, G.masque).
   - géométrie : orientation utile (0, 180, 360 ; 90 pour le carré GTIA = cadre d'origine), emprise et grille sans orientation identiques à
     bboxDivision / bboxFrom, emprise englobante et masque d'un rectangle tourné (surface, symétrie), découpe des lignes et des anneaux ;
   - non-régression bit à bit : démonstrations GTIA (terrain-demo.json) et Division (terrain-div-demo.json) ouvertes par le code actuel et par
     le code d'avant (commit 34b514d lu par git, ou REF=<commit>) : documents exportés, faits Division et fiches identiques ;
   - masque : zone synthétique dont tout l'extérieur du rectangle est forêt NO-GO, colline, pont et route : rien de tout cela n'est compté
     (pourcentages, points hauts, ouvrages, goulets, nœuds routiers) ; la même zone sans orientation les compte (témoin) ;
   - démonstration Division recoupée par un rectangle orienté : classes HORS_ZONE, vitesses nulles, faits Division (obstacles, compartiments,
     points hauts, localités, cours d'eau, vues) dans le rectangle seulement, contrat v4 (cadre_oriente, masque_zone, aller-retour octet pour
     octet, document sans orientation inchangé), empreinte, outil Ennemi (axes dans le rectangle) et outil Radars (rien vu ni compté dehors),
     exports KML et NVG coupés au rectangle (couperDossiersZone). */
"use strict";
const fs = require("fs"), path = require("path"), vm = require("vm"), {execFileSync} = require("child_process");
const ROOT = path.resolve(__dirname, "..");
let nb = 0, ko = 0;
const ok = (c, msg) => { nb++; if (!c) { ko++; console.log("  ÉCHEC : " + msg); } else if (process.env.VERBEUX) console.log("  ok : " + msg); };
const section = t => console.log("- " + t);
const lire = f => fs.readFileSync(path.join(ROOT, f), "utf8");
const REF = process.env.REF || "34b514d";   // dernier commit avant le rectangle orienté (branche export-nvg)
const lireRef = f => { try { return execFileSync("git", ["show", REF + ":" + f], {cwd:ROOT, encoding:"utf8", maxBuffer:1 << 26}); } catch(e) { return null; } };
function contexte(src){
 const ctx = vm.createContext({console, atob, btoa, performance, setTimeout, requestAnimationFrame:f => setTimeout(f, 0)});
 vm.runInContext("var G = null, P = null;", ctx);
 for (const [f, s] of src) vm.runInContext(s, ctx, {filename:f});
 return new Proxy({}, {get:(_, k) => vm.runInContext(k, ctx), set:(_, k, v) => { ctx.__v = v; vm.runInContext(k + " = __v", ctx); return true; }});
}
const FICHIERS = ["moteur-terrain.js", "analyse-division.js", "doctrine.js", "moteur-ennemi.js", "moteur-radar.js", "commun.js"];
const NOUV = contexte(FICHIERS.filter(f => f !== "commun.js").map(f => [f, lire(f)]));
const plat = o => JSON.stringify(o, (k, v) => ArrayBuffer.isView(v) ? Array.from(v) : v);
const DEMO_DIV = () => JSON.parse(lire("terrain-div-demo.json")), DEMO = () => JSON.parse(lire("terrain-demo.json"));
const presque = (a, b, t) => Math.abs(a - b) <= t;

/* ---------- 1. géométrie ---------- */
section("géométrie : orientation utile, emprise et grille, masque, découpe");
{
 const M = NOUV, c = {lng:38.5, lat:47.26};
 ok([0, 180, 360, -180, 540].every(a => M.orientationUtile(a, false) === 0) && M.orientationUtile(90, false) === 90 && M.orientationUtile(-30, false) === 330,
  "Division : 0, 180, 360 = cadre d'origine (aucune orientation) ; 90 et -30 (= 330) gardés");
 ok([0, 90, 180, 270].every(a => M.orientationUtile(a, true) === 0) && M.orientationUtile(45, true) === 45, "carré GTIA : 90, 180, 270 = cadre d'origine");
 const d0 = M.empriseAnalyse(c, "DIV", 120, 500, 0), g0 = M.empriseAnalyse(c, "GTIA", 20, 100, 180);
 ok(plat(d0.b) === plat(M.bboxDivision(c)) && d0.n === 240 && d0.ny === 80 && d0.cadre === null, "Division sans orientation : bboxDivision, 240 × 80 mailles, aucun cadre (comme avant)");
 ok(plat(g0.b) === plat(M.bboxFrom(c, 20000)) && g0.n === 200 && g0.ny === 200 && g0.cadre === null, "GTIA 20 km sans orientation (180°) : bboxFrom, 200 × 200 mailles, aucun cadre");
 const d90 = M.empriseAnalyse(c, "DIV", 120, 500, 90);
 ok(d90.n === 80 && d90.ny === 240 && d90.cadre && d90.cadre.orientation_deg === 90, "Division face à l'est (90°) : 80 colonnes × 240 lignes (front nord-sud)");
 const d30 = M.empriseAnalyse(c, "DIV", 120, 500, 30), t = Math.PI/6, wx = 120*Math.cos(t) + 40*Math.sin(t), wy = 120*Math.sin(t) + 40*Math.cos(t);
 ok(d30.n === Math.ceil(wx*2) && d30.ny === Math.ceil(wy*2), `Division à 30° : emprise englobante ${d30.n} × ${d30.ny} mailles (${wx.toFixed(1)} × ${wy.toFixed(1)} km)`);
 const g = {b:d30.b, n:d30.n, ny:d30.ny, cadre:d30.cadre}, m = M.masqueCadre(g); let s = 0; for (const v of m) s += v;
 ok(presque(s*0.25, 4800, 4800*0.01), `masque à 30° : ${s} mailles = ${(s*0.25).toFixed(0)} km² (rectangle de 4 800 km², à 1 % près)`);
 let sym = true; for (let k = 0; k < m.length; k++) if (m[k] !== m[m.length - 1 - k]) { sym = false; break; }
 ok(sym, "masque symétrique par rapport au centre (rectangle centré)");
 const k = d30.cadre.coins, ins = (lo, la) => M.dansCadreOriente(d30.cadre, lo, la);
 ok(k.every(p => ins(p[0], p[1])) && ins(38.5, 47.26) && !ins(d30.b.w + 1e-4, d30.b.n - 1e-4), "coins et centre dans le rectangle, coin de l'emprise dehors");
 // le front (coins 0 → 1) est perpendiculaire à l'azimut : il court vers 30 + 90 = 120°
 const az = Math.atan2((k[1][0] - k[0][0])*M.kxDe(47.26), (k[1][1] - k[0][1])*M.KY_M)*180/Math.PI;
 const lg = (p, q) => Math.hypot((q[0] - p[0])*M.kxDe(47.26), (q[1] - p[1])*M.KY_M);   // projection locale du centre (celle de bboxRect)
 ok(presque(az, 120, 1e-6) && presque(lg(k[0], k[1]), 120000, 1e-6) && presque(lg(k[1], k[2]), 40000, 1e-6), `front de 120 km orienté à ${az.toFixed(3)}° (perpendiculaire à l'azimut 30°), profondeur de 40 km`);
 // découpe : diagonale de l'emprise → partie dans le rectangle seulement ; anneau de l'emprise → rectangle
 const poly = [...k, k[0]], diag = [[d30.b.w, d30.b.s], [d30.b.e, d30.b.n]], L = M.couperLignePoly(diag, poly);
 ok(L.length === 1 && L[0].every(p => ins(p[0], p[1])) && M.distM(L[0][0], L[0][1]) > 30000, "ligne coupée au rectangle (Cyrus-Beck) : un morceau, dans le rectangle");
 const A = M.couperAnneauPoly(M.ring(d30.b), poly), aire = r => { let a = 0; for (let q = 0; q < r.length - 1; q++) a += r[q][0]*r[q+1][1] - r[q+1][0]*r[q][1]; return Math.abs(a)/2; };
 ok(A.length === 5 && presque(aire(A), aire(poly), aire(poly)*1e-9), "anneau de l'emprise coupé au rectangle (Sutherland-Hodgman) = le rectangle");
 ok(M.couperAnneauPoly([[d30.b.w, d30.b.n], [d30.b.w + 1e-3, d30.b.n], [d30.b.w, d30.b.n - 1e-3], [d30.b.w, d30.b.n]], poly).length === 0, "anneau entièrement dehors : vide");
 const D = M.couperDossiersZone([{nom:"x", items:[{nom:"dedans", pt:[38.5, 47.26]}, {nom:"dehors", pt:[d30.b.w + 1e-4, d30.b.n - 1e-4]}, {nom:"l", ligne:diag}, {nom:"p", polys:[M.ring(d30.b)]}]}], g);
 ok(D[0].items.map(i => i.nom).join() === "dedans,l,p", "dossiers d'export coupés : point dehors retiré, ligne et polygone découpés");
 ok(M.couperDossiersZone([{nom:"x", items:[{nom:"a", pt:[0, 0]}]}], {b:d0.b, n:240, ny:80})[0].items.length === 1, "zone sans orientation : dossiers inchangés");
}

/* ---------- 2. non-régression : orientation 0 = code d'avant, au bit près ---------- */
section(`non-régression : démonstrations ouvertes par le code actuel et par celui de ${REF} (git)`);
{
 const src = FICHIERS.filter(f => f !== "commun.js").map(f => [f, lireRef(f)]);
 if (src.some(([, s]) => !s)) ok(false, "code de référence illisible par git (" + REF + ")");
 else {
  const ANC = contexte(src);
  for (const [nom, doc, div] of [["GTIA (terrain-demo.json)", DEMO, false], ["Division (terrain-div-demo.json)", DEMO_DIV, true]]) {
   NOUV.chargerTerrain(doc()); ANC.chargerTerrain(doc());
   ok(!NOUV.G.cadre && !NOUV.G.masque, nom + " : aucune orientation, aucun masque");
   const a = JSON.stringify(NOUV.documentTerrain()), b = JSON.stringify(ANC.documentTerrain());
   ok(a === b, `${nom} : document exporté identique octet pour octet (${a.length} octets)`);
   ok(plat([NOUV.G.hp, NOUV.G.gou, NOUV.G.isoPct, NOUV.G.zs, NOUV.G.vueCnt, NOUV.G.R]) === plat([ANC.G.hp, ANC.G.gou, ANC.G.isoPct, ANC.G.zs, ANC.G.vueCnt, ANC.G.R]), nom + " : points hauts, goulets, zones coupées, couloirs, vues, réseau identiques");
   if (div) {
    NOUV.AD.completer(NOUV.P); ANC.AD.completer(ANC.P);
    const rN = NOUV.AD.analyse(), rA = ANC.AD.analyse(); delete rN.ms; delete rA.ms;
    ok(plat(rN) === plat(rA), nom + " : faits Division identiques (obstacles, compartiments, points hauts, relief, réseaux, infrastructures, localités, littoral, cours d'eau, vues)");
    rN.ms = rA.ms = 0; NOUV.G.div.ms = ANC.G.div.ms = 0;
    ok(NOUV.AD.fiche() === ANC.AD.fiche(), nom + " : fiche factuelle identique");
   }
   ok(NOUV.ME.empreinteTerrain(NOUV.G) === ANC.ME.empreinteTerrain(ANC.G) && NOUV.MR.empreinteTerrain(NOUV.G) === ANC.MR.empreinteTerrain(ANC.G), nom + " : empreinte inchangée (Ennemi, Radars)");
  }
 }
}

/* ---------- 3. masque : comptes hors zone exclus (zone synthétique) ---------- */
section("masque : forêt, colline, pont et route hors du rectangle ne comptent pas");
function zoneSynth(M, avecCadre){
 // carré de 6 km (60 × 60 mailles de 100 m) ; rectangle orienté à 45° de 3,5 × 3,5 km au centre ; dehors : forêt dense, colline de 300 m,
 // route avec un pont sur un ruisseau dans le coin nord-ouest
 const c = {lng:2, lat:47}, n = 60, cell = 100, S = M.S, W = n*S, N = n*n, b = M.bboxFrom(c, n*cell);
 const cad = M.cadreOriente(c, 3500, 3500, 45), m = M.masqueCadre({b, n, ny:n, cadre:cad});
 const L = {}; for (const k of M.LAYERS) L[k] = new Float32Array(N);
 const el = new Float32Array(N).fill(100);
 for (let k = 0; k < N; k++) if (!m[k]) { const i = k % n, j = (k/n) | 0, d2 = (i - 5)**2 + (j - 5)**2; el[k] = 100 + 300*Math.exp(-d2/20); if (d2 > 36) L.foret[k] = 1; }   // colline découverte
 const f = {b, n, ny:n, cell, W, Wy:W, S, sl:new Float32Array(N), el, gx:new Float32Array(N), gy:new Float32Array(N), L, M:new Uint8Array(W*W), ways:[], pnodes:[], rivs:[], rus:null};
 const lon = x => b.w + x/W*(b.e - b.w), lat = y => b.n - y/W*(b.n - b.s);
 for (let x = 0; x < 12*S; x++) f.M[(6*S)*W + x] |= M.BIT.ruisseau;   // ruisseau dans le coin nord-ouest (hors zone)
 f.ways.push({hw:"secondary", br:0, tu:0, fd:0, nm:"R", nd:[1, 2], g:[[lon(3*S), lat(0.5)], [lon(3*S), lat(6*S - 2)]]});
 f.ways.push({hw:"secondary", br:1, tu:0, fd:0, nm:"Pont hors zone", nd:[2, 3], g:[[lon(3*S), lat(6*S - 2)], [lon(3*S), lat(6*S + 2)]]});
 f.ways.push({hw:"secondary", br:0, tu:0, fd:0, nm:"R", nd:[3, 4], g:[[lon(3*S), lat(6*S + 2)], [lon(3*S), lat(11*S)]]});
 for (let j = 0; j < 11; j++) L.route[j*n + 3] = 0.1;
 M.nouvelleZone(b, f, Object.assign({id:"synth", nom:"synth", date:"test"}, avecCadre ? {cadre:cad} : {}));
 M.P = M.withDefaultsTerrain({}, "GTIA");
 M.G.F = M.barriers(f.M, n, W, n, S);
 M.buildNetwork(); M.compute(); M.finirTerrain();
 return {m, cad, N};
}
{
 const M = NOUV, {m, cad, N} = zoneSynth(M, true), G = M.G; let nz = 0; for (const v of m) nz += v;
 ok(G.masque && M.nbZone() === nz && nz > 0.6*cad.front_m*cad.profondeur_m/1e4 && nz < N, `masque posé : ${nz} mailles dans la zone sur ${N}`);
 let hz = 0, v0 = true; for (let c = 0; c < N; c++) if (!m[c]) { if (G.cls.roue[c] === M.HORS_ZONE) hz++; if (G.v.roue[c] !== 0 || G.cov.roue[c] || G.vueCnt[c]) v0 = false; }
 ok(hz === N - nz && v0, "hors zone : classe HORS_ZONE, vitesse nulle, ni couvert ni vue, pour toutes les mailles");
 const d = M.documentTerrain(), pc = d.resultats.par_arme.roue.pourcentages_hors_eau;
 ok(pc.NO_GO === 0 && presque(pc.GO + pc.SLOW_GO + pc.NO_GO, 100, 1e-9), `pourcentages de la zone seulement : NO-GO ${pc.NO_GO} % (forêt dehors), total ${pc.GO + pc.SLOW_GO + pc.NO_GO} %`);
 ok(G.hp.every(h => m[h.c]) && G.hp.every(h => h.el < 101), `points hauts dans le rectangle seulement (${G.hp.length}, colline découverte de 400 m dehors ignorée)`);
 ok(G.feats.length === 0 && d.resultats.ouvrages.length === 0, "pont hors zone : ni point de franchissement, ni goulet");
 ok(G.R.cell.every(c => c < 0), "nœuds routiers hors zone : sans maille (aucun arc vers la grille)");
 const T = M.search([cad && M.cellAt({lng:2, lat:47})], "roue"); let at = 0; for (let c = 0; c < N; c++) if (isFinite(T[c])) { at++; if (!m[c]) at = -1e9; }
 ok(at === nz, `déplacement depuis le centre : ${at} mailles atteintes, toutes dans la zone (= ${nz})`);
 ok(M.cellAt({lng:G.b.w + 1e-5, lat:G.b.n - 1e-5}) === -1 && M.cellAt({lng:2, lat:47}) >= 0, "maille hors zone = hors terrain (cellAt -1), centre dans la zone");
 ok(d.version === 4 && d.faits.cadre_oriente && d.faits.cadre_oriente.orientation_deg === 45 && d.faits.masque_zone, "document v4 : cadre_oriente et masque_zone écrits");
 // témoin : mêmes faits sans orientation → la forêt, la colline et le pont comptent
 zoneSynth(M, false); const d2 = M.documentTerrain(), p2 = d2.resultats.par_arme.roue.pourcentages_hors_eau;
 ok(p2.NO_GO > 30 && M.G.feats.length >= 1 && M.G.hp.some(h => h.el > 200) && d2.version === 3, `témoin sans orientation : NO-GO ${p2.NO_GO.toFixed(0)} %, ${M.G.feats.length} ouvrage(s), point haut sur la colline, document v3`);
}

/* ---------- 4. démonstration Division recoupée par un rectangle orienté ---------- */
section("démonstration Division dans un rectangle orienté (110 × 20 km, front face à 8°)");
const orienter = (o, deg, F, D) => { const b = o.faits.bbox; o.faits.cadre_oriente = {orientation_deg:deg, centre:[(b.w + b.e)/2, (b.s + b.n)/2], front_m:F, profondeur_m:D}; return o; };
{
 const M = NOUV, doc = orienter(DEMO_DIV(), 8, 110000, 20000);
 M.chargerTerrain(doc); M.AD.completer(M.P);
 const G = M.G, N = G.n*G.ny, Z = G.masque, nz = M.nbZone(), dedans = (lo, la) => M.dansCadreOriente(G.cadre, lo, la);
 ok(G.cadre && Z && presque(nz*0.25, 2200, 2200*0.02), `masque : ${nz} mailles = ${nz*0.25} km² (rectangle de 2 200 km²)`);
 let cl = true; for (let c = 0; c < N; c++) if (!Z[c] && (G.cls.chenille[c] !== M.HORS_ZONE || G.v.logistique[c] !== 0)) cl = false;
 ok(cl, "toutes les mailles hors zone : HORS_ZONE et vitesse nulle (trois classes)");
 ok(G.feats.every(f => dedans(f.lon, f.lat)) && G.feats.length > 0, `ouvrages dans le rectangle seulement (${G.feats.length})`);
 ok(G.hp.every(h => Z[h.c]), `points hauts dans le rectangle (${G.hp.length})`);
 const r = M.AD.analyse(), O = r.obstacles;
 let ob = true; for (let c = 0; c < N; c++) if (!Z[c] && (O.mask[c] || r.compartiments.lab[c] || r.vuesLongues.cnt[c] || r.relief.commandement.val[c] || M.AD.palier(r.relief.hypso, c) >= 0)) ob = false;
 ok(ob, "faits Division hors zone : ni obstacle, ni compartiment, ni vue, ni dénivelée, ni palier d'altitude");
 ok([...O.plans, ...O.massifs, ...O.agglos, ...O.cretes, ...r.localites.liste].every(x => x.cells.every(c => Z[c])), "plans d'eau, massifs, agglomérations, lignes de hauteurs et localités : mailles dans la zone");
 ok(r.pointsHauts.every(h => Z[h.c] && Z[h.sommet]), "points hauts et leurs sommets dans la zone");
 ok(O.coupures.every(c => c.cells.every(x => Z[x])) && r.coursEau.every(c => c.km <= 110*1.6), "coupures humides : mailles dans la zone ; longueurs mesurées dans le rectangle");
 ok([r.reseaux.fer.gares, r.reseaux.noeuds, r.infra.aerodromes, r.infra.ports, r.infra.ouvrages].every(l => l.every(x => dedans(x.lon, x.lat))), "gares, nœuds routiers, aérodromes, ports, barrages : dans le rectangle");
 ok(presque(r.vuesLongues.pct_total, 100*[...r.vuesLongues.cnt].filter(v => v).length/nz, 1e-9), `vues à longue portée : part de la zone rapportée aux mailles de la zone (${r.vuesLongues.pct_total.toFixed(1)} %)`);
 // comparaison avec la zone entière : moins de routes, de localités et de ponts dans le rectangle
 const E = contexte(FICHIERS.filter(f => f !== "commun.js").map(f => [f, lire(f)])); E.chargerTerrain(DEMO_DIV()); E.AD.completer(E.P); const rE = E.AD.analyse();
 const km = x => x.routes.reduce((s, q) => s + q.km, 0);
 ok(km(r.reseaux) < km(rE.reseaux) && r.localites.liste.length <= rE.localites.liste.length && G.feats.length < E.G.feats.length,
  `moins que sur la zone entière : routes ${km(r.reseaux).toFixed(0)} km contre ${km(rE.reseaux).toFixed(0)}, ouvrages ${G.feats.length} contre ${E.G.feats.length}`);
 const fiche = M.AD.fiche();
 ok(/ORIENTÉE : front face à l'azimut 8°/.test(fiche) && /2[  ]200 km² dans la zone|2 1\d\d km²|2 2\d\d km²/.test(fiche.replace(/ /g, " ")), "fiche factuelle : zone orientée, surface du rectangle");
 // contrat v4 : aller-retour octet pour octet, masque relu
 const d1 = M.documentTerrain(), s1 = JSON.stringify(d1);
 ok(d1.version === 4 && d1.faits.cadre_oriente.orientation_deg === 8 && d1.faits.cadre_oriente.coins.length === 4 && d1.faits.masque_zone.type === "Uint8Array", "document : cadre_oriente (orientation, centre, front, profondeur, coins) et masque_zone");
 M.chargerTerrain(JSON.parse(s1)); const s2 = JSON.stringify(M.documentTerrain());
 ok(s1 === s2, "aller-retour export → ouverture → export : octet pour octet");
 ok(plat(M.G.masque) === plat(Z), "masque relu identique");
 const sansM = JSON.parse(s1); delete sansM.faits.masque_zone; M.chargerTerrain(sansM);
 ok(plat(M.G.masque) === plat(Z), "document sans masque_zone : masque recalculé depuis cadre_oriente, identique");
 const inc = JSON.parse(s1); inc.faits.cadre_oriente = {orientation_deg:"x"}; M.chargerTerrain(inc);
 ok(!M.G.cadre && !M.G.masque, "cadre_oriente incomplet : ignoré, zone lue sans orientation");
 // empreinte : changée par l'orientation, identique sur le document et la zone ouverte
 M.chargerTerrain(JSON.parse(s1));
 const e1 = M.ME.empreinteTerrain(M.G);
 ok(e1 === M.ME.empreinteTerrain(JSON.parse(s1)) && e1 === M.MR.empreinteTerrain(M.G) && e1 !== E.ME.empreinteTerrain(E.G), "empreinte : document = zone ouverte = Radars ; différente de la zone non orientée");
 const o2 = orienter(DEMO_DIV(), 9, 110000, 20000); M.chargerTerrain(o2);
 ok(M.ME.empreinteTerrain(M.G) !== e1, "empreinte changée par l'orientation (8° → 9°)");
}

/* ---------- 5. outils Ennemi et Radars sur la zone orientée ---------- */
section("outils Ennemi et Radars : rien hors du rectangle");
{
 const M = NOUV; M.chargerTerrain(orienter(DEMO_DIV(), 8, 110000, 20000));
 const G = M.G, N = G.n*G.ny, Z = G.masque, cad = G.cadre, k = cad.coins;
 const pt = (u, v) => [k[3][0] + (k[2][0] - k[3][0])*u + (k[0][0] - k[3][0])*v, k[3][1] + (k[2][1] - k[3][1])*u + (k[0][1] - k[3][1])*v];   // u le long du front, v en profondeur
 const u = M.ME.uniteDepuisType("bde-meca", M.DOCTRINE_DIV, {id:"b1", nom:"b1", depart:pt(0.05, 0.5), objectifs:[pt(0.95, 0.5)], heure_depart_min:240});
 const ax = M.ME.axes(u);
 ok(ax.length >= 1 && ax.every(a => a.noeuds.some(w => w < N) && a.noeuds.every(w => w >= N || Z[w])), `axes ennemis (${ax.length}) : mailles traversées toutes dans la zone`);
 const nd = ax.flatMap(a => a.noeuds.filter(w => w >= N).map(w => w - N));
 ok(nd.every(r => G.R.cell[r] >= 0), "nœuds routiers des axes : dans la zone");
 const dehors = M.ME.uniteDepuisType("bde-meca", M.DOCTRINE_DIV, {id:"b2", nom:"b2", depart:[G.b.w + 0.01, G.b.n - 0.01], objectifs:[pt(0.5, 0.5)], heure_depart_min:240});
 let ad = []; try { ad = M.ME.axes(dehors); } catch(e) { ad = []; }
 ok(!ad.length || ad.every(a => !a.coords || a.coords.length < 2), "départ hors du rectangle : aucun axe");
 // Radars : grille de calcul, couverture et défilement comptés dans la zone seulement
 const ZR = M.MR.grilleTerrain(G, {hauteur_foret_m:20, hauteur_bati_m:10});
 ok(ZR.zone === Z && !ZR.ok(0) && !ZR.tir(0) && Z[0] === 0, "grille Radars : maille hors zone ni emplacement, ni position de tir");
 const c0 = M.cellAt({lng:pt(0.5, 0.5)[0], lat:pt(0.5, 0.5)[1]}), s = {c:c0, max_m:60000, min_m:0, secteur_deg:360, orient_deg:0, antenne_m:10};
 const pl = M.MR.balayage(ZR, s, {}); let vuDehors = 0, vu = 0; for (let c = 0; c < N; c++) if (pl[c] !== Infinity) { vu++; if (!Z[c]) vuDehors++; }
 ok(vu > 100 && vuDehors === 0, `balayage d'un radar au centre : ${vu} mailles dans la portée, aucune hors zone`);
 const R = M.MR.reseau(ZR, [pl], 2), Df = M.MR.defilement(ZR, R);
 ok(presque(R.zoneKm2, M.nbZone()*0.25, 1e-9) && presque(Df.zoneKm2, R.zoneKm2, 1e-9) && R.vuPct <= 100, `couverture rapportée à la zone (${R.zoneKm2} km², vu ${R.vuPct.toFixed(1)} %), défilement idem`);
 const cands = M.MR.candidats(ZR, 400).cands; ok(cands.length > 0 && [...cands].every(c => Z[c]), `emplacements candidats de la recherche : tous dans la zone (${cands.length})`);
}

console.log(`${nb} vérifications, ${ko} échec(s)`);
process.exit(ko ? 1 : 0);
