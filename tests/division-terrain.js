/* Tests de l'outil Terrain à l'échelon Division (Node pur, sans navigateur) :  node tests/division-terrain.js      (VERBEUX=1 : vérifications réussies aussi)
   Faits de terrain Division (analyse-division.js) calculés sur la démonstration Division (terrain-div-demo.json, 240 × 80 mailles) :
   seuils P.division (valeurs fictives marquées, réglages retirés des anciennes versions ignorés sans avertissement), obstacles majeurs et effet
   de la destruction des ponts, compartiments (sans orientation par rapport à un effort), points hauts (altitude, proéminence, dénivelée),
   ABSENCE de toute déduction tactique (couloirs, axes d'approche, fuseaux, MSR, zones clés : décision du 01/12/2026), fiche factuelle,
   polygones KML d'une grille rectangulaire, tracés coupés au cadre, sous-zone GTIA (zoom), plus long bloc de calcul sans rendre la main.
   Rendu lissé sur grille rectangulaire (rendu-lisse.js, paramètre ny) : identité avec la grille carrée et dimensions de l'image.
   Les couloirs qui guident les axes ENNEMIS sont calculés côté Ennemi (ME.couloirsDiv) : tests/integration-div.js.
   L'interface (index.html) est vérifiée dans Chromium : node tests/run.js division. */
"use strict";
const fs = require("fs"), path = require("path"), vm = require("vm");
const ROOT = path.resolve(__dirname, "..");
const ctx = vm.createContext({console, atob, btoa, performance, setTimeout});
vm.runInContext("var G = null, P = null;", ctx);
for (const f of ["moteur-terrain.js", "analyse-division.js", "rendu-lisse.js"]) vm.runInContext(fs.readFileSync(path.join(ROOT, f), "utf8"), ctx, {filename:f});
const M = new Proxy({}, {get:(_, k) => vm.runInContext(k, ctx)});
const DEMO = fs.readFileSync(path.join(ROOT, "terrain-div-demo.json"), "utf8");

let nb = 0, ko = 0;
const ok = (c, msg) => { nb++; if (!c) { ko++; console.log("  ÉCHEC : " + msg); } else if (process.env.VERBEUX) console.log("  ok : " + msg); };
const section = t => console.log("- " + t);
const ouvrir = mod => { const o = JSON.parse(DEMO); if (mod) mod(o); M.chargerTerrain(o); vm.runInContext("AD.completer(P)", ctx); return M.G; };
const analyser = () => vm.runInContext("AD.analyse()", ctx);
const fr = v => v.toFixed(1);

/* ---------- 1. réglages ---------- */
section("seuils de description (P.division) : défauts fictifs marqués, contrôle, réglages retirés ignorés, conservation selon l'échelon");
{
 const R = M.AD.parametres({});
 ok(/FICTIVES/.test(R._sources.seuils) && /pas des valeurs doctrinales/.test(R._sources.seuils), "seuils marqués FICTIFS (seuils de description, pas des valeurs doctrinales)");
 ok(R.longueur_min_coupure_km === 10 && R.surface_min_compartiment_km2 === 100 && R.rayon_denivelee_m === 3000, "défauts : coupure de 10 km, compartiment de 100 km², dénivelée sur 3 km");
 const tactiques = ["sens_effort", "nb_fuseaux", "classe_reference", "largeur_couloir_brigade_m", "largeur_couloir_division_m", "pas_depart_axes_m", "nb_axes_max", "nb_points_dominants", "nb_noeuds_routiers", "penalite_hors_route_msr"];
 ok(tactiques.every(k => !(k in R) && !(k in M.AD.DEF)), "aucun réglage tactique (effort, fuseaux, couloirs, axes, zones clés, MSR) dans les seuils de l'outil Terrain");
 const ancien = {division:{nb_fuseaux:2, sens_effort:"N-S", largeur_couloir_brigade_m:4000, classe_reference:"roue", surface_min_massif_km2:30}};
 const Ra = M.AD.parametres(ancien);
 ok(tactiques.every(k => !(k in Ra)) && Ra.surface_min_massif_km2 === 30 && M.AD.ecarts(ancien).length === 0, "zone d'une version précédente : réglages tactiques ignorés sans avertissement, seuils factuels gardés");
 const R3 = M.AD.parametres({division:{rayon_denivelee_m:-100, surface_min_compartiment_km2:-5, longueur_min_coupure_km:Infinity, surface_min_massif_km2:"40"}});
 ok(R3.rayon_denivelee_m === 3000 && R3.surface_min_compartiment_km2 === 100 && R3.longueur_min_coupure_km === 10 && R3.surface_min_massif_km2 === 25, "valeurs hors bornes ou de mauvais type : défaut repris");
 const E3 = M.AD.ecarts({division:{rayon_denivelee_m:-100, surface_min_compartiment_km2:0, inconnue:1, nb_fuseaux:3}});
 ok(E3.map(x => x.cle).sort().join() === "inconnue,rayon_denivelee_m,surface_min_compartiment_km2" && /500 et 20000/.test(E3.find(x => x.cle === "rayon_denivelee_m").raison), "réglages écartés listés avec leur raison (réglage retiré non signalé) (" + E3.length + ")");
 ok(M.AD.ecarts({division:M.AD.DEF}).length === 0, "réglages par défaut sans écart");
 const pD = M.withDefaultsTerrain({division:{surface_min_massif_km2:30}}, "DIV"), pG = M.withDefaultsTerrain({division:{surface_min_massif_km2:30}});
 ok(pD.division && pD.division.surface_min_massif_km2 === 30 && !("division" in pG), "P.division gardé sur une zone Division, ignoré en GTIA (paramètres GTIA inchangés)");
 ok(!("division" in M.withDefaultsTerrain({}, "DIV")), "défauts Division du socle inchangés (démonstration réexportée à l'identique)");
}

/* ---------- 2. démonstration Division ---------- */
const G = ouvrir(), N = G.n*G.ny, km = G.cell/1000;
const t0 = performance.now(), D = analyser(), dt = performance.now() - t0;
const nomF = f => G.feats[f].nm || "";
section(`faits de terrain de la démonstration (${Math.round(dt)} ms)`);
{
 ok(G.div === D && D.R.longueur_min_coupure_km === 10, "résultat posé sur la zone (G.div)");
 ok(["obstacles", "compartiments", "pointsHauts"].every(k => k in D), "faits : obstacles majeurs, compartiments, points hauts");
}
section("aucune déduction tactique dans l'outil Terrain (décision du 01/12/2026)");
{
 ok(["parArme", "fuseaux", "msr", "zonesCles", "axes", "couloirs"].every(k => !(k in D)), "ni couloirs, ni axes d'approche, ni fuseaux, ni MSR, ni zones clés dans G.div (" + Object.keys(D).join(", ") + ")");
 ok(["couloirsClasse", "ordonnerLimites", "fuseaux", "msr", "zonesCles"].every(k => !(k in M.AD)), "analyse-division.js n'expose plus de calcul tactique (couloirs : côté Ennemi, ME.couloirsDiv)");
 const src = fs.readFileSync(path.join(ROOT, "analyse-division.js"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "").replace(/const OBSOLETES = \[[^\]]*\];/, "");
 ok(!/couloir|fuseau|MSR|zone[s]? cl|axe[s]? d'approche|effort/i.test(src), "code de l'analyse (hors commentaires et liste des réglages retirés, ignorés à la lecture) : aucun couloir, fuseau, MSR, zone clé, axe d'approche ni effort");
}
section("obstacles majeurs");
{
 const O = D.obstacles, riv = O.coupures.find(c => c.nom === "Rivière de démonstration"), aff = O.coupures.find(c => c.nom === "Affluent de démonstration");
 ok(riv && riv.majeure && riv.km > 110, "Rivière de démonstration : coupure humide pour toutes les classes sur toute la largeur (" + (riv && fr(riv.km)) + " km)");
 const ponts = riv ? riv.ponts.map(nomF).sort() : [];
 ok(["Autoroute A2 (démonstration)", "Pont de Ville-Centre", "Pont de la D1", "Pont de la N1"].every(x => ponts.includes(x)) && ponts.length === 4, "ses quatre ponts routiers (" + ponts.join(", ") + ")");
 ok(riv && ["chenille", "roue", "logistique"].every(k => riv.isole_pct[k] >= 34 && riv.isole_pct[k] <= 38), "ponts détruits : 34 à 38 % de la zone isolée selon la classe (" + (riv && JSON.stringify(Object.values(riv.isole_pct).map(fr))) + ")");
 ok(aff && !aff.majeure && aff.bloque.join() === "logistique" && aff.isole_pct.chenille === 0, "affluent : coupure pour la seule logistique");
 ok(O.plans.length === 1 && O.plans[0].area > 12 && O.plans[0].area < 18, "un plan d'eau (lac, ≈ 15 km²)");
 ok(O.massifs.length === 2 && O.massifs.every(m => m.nature === "forestier"), "deux massifs forestiers (forêts de l'Ouest et de l'Est)");
 ok(O.agglos.length >= 3, "agglomérations : " + O.agglos.length);
 const cr = O.cretes; ok(cr.length >= 1 && cr.every(c => c.axe === "E-O" && Math.abs(M.AD.posKm(c.lon, c.lat)[1] - 32) < 3) && cr.reduce((s, c) => s + c.len, 0) > 80, "ligne de hauteurs ouest-est vers y = 32 km, coupée par le col (" + cr.map(c => fr(c.len)).join(" + ") + " km)");
 let m = 0; for (let c = 0; c < N; c++) if (O.mask[c]) m++; ok(m > 0 && m < N/3, "masque des obstacles");
}
section("compartiments de terrain");
{
 const C = D.compartiments, nord = 10*240 + 120, sud = 72*240 + 120;
 ok(C.liste.length >= 2 && C.liste.every(t => t.area >= D.R.surface_min_compartiment_km2), C.liste.length + " compartiments d'au moins " + D.R.surface_min_compartiment_km2 + " km²");
 ok(C.lab[nord] > 0 && C.lab[sud] > 0 && C.lab[nord] !== C.lab[sud], "nord et sud de la rivière dans deux compartiments différents");
 ok(C.liste.every(t => !("genre" in t) && ["N-S", "NE-SO", "E-O", "SE-NO"].includes(t.axe)), "décrits par leur grand axe géographique, sans orientation par rapport à un effort");
}
section("points hauts : altitude, proéminence, dénivelée");
{
 const H = D.pointsHauts;
 ok(H.length === G.hp.length && H.length >= 6 && H.every((h, i) => h.nom === "PH" + (i + 1) && h.c === G.hp[i].c && h.alt === G.el[h.c] && h.vue_pct === G.hp[i].pct), H.length + " points hauts (ceux du moteur), numérotés PH1…, altitude et part de la zone vue");
 ok(H.every(h => h.denivelee_m >= 0 && h.denivelee_m <= h.alt - Math.min(...G.el) + 1e-6), "dénivelée sur les environs positive, au plus l'écart à l'altitude la plus basse de la zone");
 const crete = H.filter(h => Math.abs(M.AD.posKm(h.lon, h.lat)[1] - 32) < 3 && h.alt > 300);   // (hors du col, vers x = 57 km)
 ok(crete.length >= 4 && crete.every(h => h.denivelee_m > 200), "points hauts de la ligne de hauteurs : dénivelée de plus de 200 m sur 3 km (" + crete.map(h => Math.round(h.denivelee_m)).join(", ") + ")");
 const sommets = H.filter(h => h.proeminence_m != null);
 ok(sommets.length >= 3 && sommets.every(h => h.proeminence_m >= 0 && h.col_m <= h.alt_sommet && h.dist_sommet_m <= 1000) && H.filter(h => h.proeminence_m == null).every(h => h.dist_sommet_m > 1000), "proéminence donnée pour un point sur son sommet (à 1 km près), sinon « versant » (" + sommets.length + " sur " + H.length + ")");
 ok(Math.max(...sommets.map(h => h.proeminence_m)) > 150, "un sommet de la ligne de hauteurs à plus de 150 m de proéminence (" + Math.round(Math.max(...sommets.map(h => h.proeminence_m))) + " m)");
 // proéminence sur une grille connue : deux sommets (300 et 200 m) reliés par un col à 150 m, plaine à 100 m
 const sauveG = M.G; const n = 30, ny = 10, el = new Float32Array(n*ny);
 for (let j = 0; j < ny; j++) for (let i = 0; i < n; i++) { const a = Math.max(0, 1 - Math.hypot(i - 8, j - 5)/6), b = Math.max(0, 1 - Math.hypot(i - 22, j - 5)/6), col = j >= 4 && j <= 6 && i > 8 && i < 22 ? 150 : 100;
  el[j*n + i] = Math.max(col, 100 + 200*a, 100 + 100*b); }
 vm.runInContext("var __g = G;", ctx); ctx.__el = el; vm.runInContext(`G = {n:30, ny:10, cell:500, el:__el, b:{w:0, e:1, s:0, n:1}}`, ctx);
 const Pr = vm.runInContext("AD.proeminences()", ctx), pa = Pr.prom[5*n + 8], pb = Pr.prom[5*n + 22];
 vm.runInContext("G = __g;", ctx);
 ok(Math.abs(pa - 200) < 1e-3 && Math.abs(pb - 50) < 1e-3 && Pr.sommet(5*n + 12) === 5*n + 8, `grille de contrôle : sommet de 300 m proéminence ${pa} m (au-dessus de la plaine), sommet de 200 m proéminence ${pb} m (au-dessus du col à 150 m), montée vers le sommet`);
 ok(M.G === sauveG || vm.runInContext("G === __g", ctx), "zone remise en place");
}
section("coupures saisies par l'utilisateur : les ponts détruits changent les faits");
{
 const o = JSON.parse(DEMO), noms = ["Pont de la N1", "Pont de Ville-Centre", "Pont de la D1", "Autoroute A2 (démonstration)"];
 M.chargerTerrain(o); const cps = M.G.feats.filter(f => f.type === "pont" && noms.includes(f.nm)).map(f => ({ouvrage:f.id, type:"pont", lon:f.lon, lat:f.lat, nm:f.nm, etat:"detruit", t:1}));
 ouvrir(x => { x.coupures = cps; }); const D2 = analyser();
 const riv2 = D2.obstacles.coupures.find(c => c.nom === "Rivière de démonstration"), aff2 = D2.obstacles.coupures.find(c => c.nom === "Affluent de démonstration");
 ok(cps.length === 4 && riv2 && riv2.ponts.length === 4 && riv2.ponts_utilisables.length === 0 && ["chenille", "roue", "logistique"].every(k => riv2.isole_pct[k] === null), "quatre ponts détruits : rivière à 4 ponts connus, 0 utilisable, pas d'effet supplémentaire à calculer");
 ok(aff2 && aff2.isole_pct.logistique < 5, "affluent : part isolée propre, sans l'effet de la rivière déjà coupée (logistique " + (aff2 && fr(aff2.isole_pct.logistique)) + " %)");
 const f2 = vm.runInContext("AD.fiche()", ctx);
 ok(/« Rivière de démonstration » .*0 franchissement\(s\) utilisable\(s\) sur 4 \(4 détruit\(s\) ou bloqué\(s\)\)/.test(f2) && /DÉTRUIT OU BLOQUÉ/.test(f2) && /n'est plus franchissable/.test(f2), "fiche : état des ponts de la rivière (0 utilisable sur 4, DÉTRUIT OU BLOQUÉ)");
 ouvrir(); analyser();
}
section("fiche de synthèse factuelle");
{
 const f = vm.runInContext("AD.fiche()", ctx);
 for (const t of ["FICHE TERRAIN DIVISION (FAITS)", "RELIEF", "HYDROGRAPHIE", "VÉGÉTATION ET ZONES BÂTIES", "MOBILITÉ ET RÉSEAU", "COMPARTIMENTS", "proéminence", "dénivelée", "FICTIFS", "Aucune déduction tactique", "Rivière de démonstration", "120 km (ouest-est)"])
  ok(f.includes(t), "fiche : « " + t + " »");
 ok(!/fantassin/i.test(f), "fiche : pas de fantassin");
 ok(!/couloir|fuseau|MSR|zone[s]? cl|axe[s]? d'approche|effort|OAKOC|À compléter|candidat|terrain clé/i.test(f), "fiche : aucune déduction tactique (couloir, fuseau, MSR, zone clé, axe, effort, OAKOC, candidat)");
 const f2 = vm.runInContext("AD.fiche({mgrs:(lon, lat) => 'MGRS(' + lon.toFixed(2) + ')'})", ctx);
 ok(/MGRS\(/.test(f2), "positions en MGRS quand le format est fourni");
}
section("outils : polygones KML d'une grille rectangulaire, tracés coupés au cadre, sous-zone GTIA");
{
 const n = 7, ny = 3, m = new Uint8Array(n*ny); [0, 1, 2, 8, 9, 15, 20].forEach(c => m[c] = 1);
 const b = {w:0, e:7, s:0, n:3}, P_ = M.AD.polysRect(m, n, ny, b), aire = P_.reduce((s, p) => s + (p[1][0] - p[0][0])*(p[0][1] - p[2][1]), 0);
 ok(Math.abs(aire - 7) < 1e-9 && P_.every(p => p.every(q => q[0] >= 0 && q[0] <= 7 && q[1] >= 0 && q[1] <= 3)), "polygones : aire = nombre de mailles, dans l'emprise");
 const z = M.AD.sousZone({lng:G.b.w, lat:G.b.n}, 15, G.b);
 ok(z && z.w >= G.b.w - 1e-12 && z.n <= G.b.n + 1e-12 && Math.abs((z.e - z.w)*111320*Math.cos((z.s + z.n)/2*Math.PI/180) - 15000) < 200, "sous-zone de 15 km ramenée dans la zone Division (coin nord-ouest)");
 ok(M.AD.sousZone({lng:4.45, lat:48.95}, 50, G.b) === null, "sous-zone plus grande que la profondeur : refusée");
 const bc = {w:0, e:10, s:0, n:10}, L1 = M.AD.couperAuCadre([[-5, 5], [5, 5], [5, 15], [8, 15], [8, 5], [15, 5]], bc), L2 = M.AD.couperAuCadre([[-5, -5], [-1, 20]], bc);
 const dans = L1.flat().every(q => q[0] >= -1e-12 && q[0] <= 10 + 1e-12 && q[1] >= -1e-12 && q[1] <= 10 + 1e-12);
 ok(L1.length === 2 && dans && JSON.stringify(L1[0]) === "[[0,5],[5,5],[5,10]]" && JSON.stringify(L1[1]) === "[[8,10],[8,5],[10,5]]" && L2.length === 0, "polyligne coupée au cadre : deux morceaux dans la zone, coupés au bord ; tracé extérieur écarté (" + JSON.stringify(L1) + ")");
 const tout = G.rivs.flatMap(r => M.AD.couperAuCadre(r.g, G.b)).flat();
 ok(tout.length > 0 && tout.every(q => q[0] >= G.b.w - 1e-9 && q[0] <= G.b.e + 1e-9 && q[1] >= G.b.s - 1e-9 && q[1] <= G.b.n + 1e-9), "cours d'eau de la démonstration coupés au cadre de la zone");
}
section("gel : plus long bloc de l'analyse divisionnaire sans rendre la main");
{
 const g = vm.runInContext("AD.analyseEtapes()", ctx); let max = 0, t = performance.now(), pas = 0, r;
 do { r = g.next(); const d = performance.now() - t; max = Math.max(max, d); t = performance.now(); pas++; } while (!r.done);
 ok(max < 1000, `plus long bloc ${Math.round(max)} ms (< 1 s), ${pas} pas`);
 console.log(`  mesure : analyse divisionnaire de la démonstration ${Math.round(dt)} ms au total, plus long bloc ${Math.round(max)} ms (Node)`);
}
section("rendu lissé : grille rectangulaire (rendu-lisse.js)");
{
 const RT = M.RT, n = 12, a = new Float32Array(n*n); for (let c = 0; c < n*n; c++) a[c] = (c*7919 % 13)/13;
 const eg = (x, y) => x.length === y.length && x.every((v, i) => v === y[i]);
 ok(eg(RT.adoucir(a, n), RT.adoucir(a, n, n)), "adoucir : identique avec ny = n");
 ok(eg(RT.plusFort([a, RT.adoucir(a, n)], n, 48, 0.2, 0), RT.plusFort([a, RT.adoucir(a, n)], n, 48, 0.2, 0, n, 48)), "plusFort : identique avec ny = n, Cy = C");
 const nx = 30, ny = 10, lab = new Uint8Array(nx*ny); for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) lab[j*nx + i] = i < 10 ? 0 : i < 20 ? 1 : 2;
 const up = RT.plusFort(RT.champsDe(lab, nx, 3, true, ny), nx, 120, 0, 0, ny, 40);
 ok(up.length === 120*40 && up[20*120 + 5] === 0 && up[20*120 + 60] === 1 && up[20*120 + 115] === 2, "image de 120 × 40 pixels pour 30 × 10 mailles, bandes à leur place");
 const m = new Uint8Array(nx*ny); for (let j = 3; j < 7; j++) for (let i = 5; i < 25; i++) m[j*nx + i] = 1;
 const L = RT.contours(m, nx, {w:0, e:30, s:0, n:10}, ny), pts = L.flat();
 ok(L.length === 1 && pts.every(p => p[0] > 4 && p[0] < 26 && p[1] > 2.5 && p[1] < 7.5), "contour d'un rectangle de mailles sur une grille 30 × 10");
}

console.log(`${nb} vérifications, ${ko} échec(s)`);
process.exit(ko ? 1 : 0);
