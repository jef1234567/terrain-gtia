/* Tests du lot « Terrain DIV » (Node pur, sans navigateur) :  node tests/division-terrain.js      (VERBEUX=1 : vérifications réussies aussi)
   Produits de l'analyse divisionnaire (analyse-division.js) calculés sur la démonstration Division (terrain-div-demo.json, 240 × 80 mailles) :
   réglages P.division (valeurs fictives marquées, conservation sur une zone Division seulement), couloirs de brigade et de division, axes
   d'approche, obstacles majeurs et effet de la destruction des ponts, compartiments, fuseaux de brigade, MSR candidats, zones clés candidates,
   fiche OAKOC divisionnaire, polygones KML d'une grille rectangulaire, sous-zone GTIA (zoom), plus long bloc de calcul sans rendre la main.
   Rendu lissé sur grille rectangulaire (rendu-lisse.js, paramètre ny) : identité avec la grille carrée et dimensions de l'image.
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
section("réglages divisionnaires (P.division) : défauts fictifs marqués, contrôle, conservation selon l'échelon");
{
 const R = M.AD.parametres({});
 ok(R.nb_fuseaux === 3 && R.sens_effort === "S-N" && R.classe_reference === "chenille", "défauts : 3 fuseaux, effort sud → nord, limites pour le chenillé");
 ok(/FICTIVES/.test(R._sources.couloirs) && /ATP 2-01\.3/.test(R._sources.couloirs) && /doctrine FR/.test(R._sources.couloirs), "largeurs de couloir marquées FICTIVES, « à vérifier ATP 2-01.3 / doctrine FR »");
 ok(/FICTIVES/.test(R._sources.autres), "autres seuils marqués FICTIFS");
 const R2 = M.AD.parametres({division:{nb_fuseaux:7, sens_effort:"E-O", classe_reference:"fantassin", largeur_couloir_brigade_m:"4000", inconnue:1}});
 ok(R2.nb_fuseaux === 3 && R2.sens_effort === "S-N" && R2.classe_reference === "chenille" && R2.largeur_couloir_brigade_m === 3000 && !("inconnue" in R2), "valeurs invalides ou de mauvais type écartées");
 const R3 = M.AD.parametres({division:{largeur_couloir_brigade_m:-100, largeur_couloir_division_m:0, surface_min_compartiment_km2:-5, nb_axes_max:2.5, penalite_hors_route_msr:Infinity}});
 ok(R3.largeur_couloir_brigade_m === 3000 && R3.largeur_couloir_division_m === 6000 && R3.surface_min_compartiment_km2 === 100 && R3.nb_axes_max === 5 && R3.penalite_hors_route_msr === 5, "valeurs hors bornes (largeur négative ou nulle, surface négative, nombre non entier, infini) : défaut repris");
 const E3 = M.AD.ecarts({division:{largeur_couloir_brigade_m:-100, largeur_couloir_division_m:0, nb_fuseaux:4, sens_effort:"E-O", inconnue:1, nb_axes_max:3}});
 ok(E3.map(x => x.cle).sort().join() === "inconnue,largeur_couloir_brigade_m,largeur_couloir_division_m,nb_fuseaux,sens_effort" && /500 et 40000/.test(E3.find(x => x.cle === "largeur_couloir_brigade_m").raison), "réglages écartés listés avec leur raison, pour l'avertissement (" + E3.length + ")");
 ok(M.AD.parametres({division:{largeur_couloir_brigade_m:500, nb_points_dominants:0}}).largeur_couloir_brigade_m === 500 && M.AD.ecarts({division:M.AD.DEF}).length === 0, "bornes incluses ; réglages par défaut sans écart");
 ok(M.AD.parametres({division:{nb_fuseaux:2}}).nb_fuseaux === 2 && M.AD.parametres({division:{nb_fuseaux:1}}).nb_fuseaux === 2, "2 ou 3 fuseaux seulement");
 const pD = M.withDefaultsTerrain({division:{nb_fuseaux:2}}, "DIV"), pG = M.withDefaultsTerrain({division:{nb_fuseaux:2}});
 ok(pD.division && pD.division.nb_fuseaux === 2 && !("division" in pG), "P.division gardé sur une zone Division, ignoré en GTIA (paramètres GTIA inchangés)");
 ok(!("division" in M.withDefaultsTerrain({}, "DIV")), "défauts Division du socle inchangés (démonstration réexportée à l'identique)");
}

/* ---------- 2. démonstration Division ---------- */
const G = ouvrir(), N = G.n*G.ny, km = G.cell/1000;
const t0 = performance.now(), D = analyser(), dt = performance.now() - t0;
const nomF = f => G.feats[f].nm || "";
section(`analyse divisionnaire de la démonstration (${Math.round(dt)} ms)`);
{
 ok(G.div === D && D.R.nb_fuseaux === 3, "résultat posé sur la zone (G.div)");
 ok(Object.keys(D.parArme).join() === "chenille,roue,logistique", "trois classes : chenillé, roue, logistique (pas de fantassin)");
}
section("couloirs de mobilité de brigade et de division");
for (const k of ["chenille", "roue", "logistique"]) {
 const {cb, cd} = D.parArme[k], cl = G.cls[k];
 let horsGo = 0, sb = 0, sd = 0; for (let c = 0; c < N; c++) { if ((cb.mask[c] || cd.mask[c]) && cl[c] !== 3) horsGo++; sb += cb.mask[c]; sd += cd.mask[c]; }
 ok(horsGo === 0, k + " : couloirs en GO seulement");
 ok(cb.zs.length >= 1 && cb.zs.every(z => z.area >= D.R.surface_min_couloir_brigade_km2) && cd.zs.every(z => z.area >= D.R.surface_min_couloir_division_km2), k + " : surfaces minimales respectées");
 ok(sd <= sb, k + " : couloirs de division (" + sd + " mailles) contenus dans l'emprise des couloirs de brigade (" + sb + ")");
}
{
 // couloirs plus larges : moins de surface (la largeur est bien prise en compte)
 const sauve = JSON.stringify(M.P.division); M.P.division.largeur_couloir_brigade_m = 8000; const D2 = analyser();
 const s = m => m.reduce((a, v) => a + v, 0);
 ok(s(D2.parArme.chenille.cb.mask) < s(D.parArme.chenille.cb.mask), "couloir de brigade élargi à 8 km : surface réduite");
 M.P.division = JSON.parse(sauve);
}
section("axes d'approche");
for (const k of ["chenille", "roue", "logistique"]) {
 const A = D.parArme[k].axes;
 ok(A.length >= 3 && A.length <= D.R.nb_axes_max, `${k} : ${A.length} axes (au moins 3 : ponts N1, Ville-Centre, D1)`);
 ok(A.every(a => a.depart[1] < 1 && a.arrivee[1] > 39), k + " : chaque axe va du bord arrière (sud) au bord avant (nord)");
 ok(A.every(a => a.ponts.length >= 1), k + " : chaque axe franchit la rivière par un pont (" + A.map(a => a.ponts.map(nomF).join("+")).join(", ") + ")");
 ok(A.every(a => a.km_route < a.km*0.5), k + " : axes surtout hors route (terrain d'une force déployée, pas itinéraire routier)");
 ok(A.every(a => ["division", "brigade", "restreint"].includes(a.niveau) && /^AA\d$/.test(a.nom)), k + " : niveau et nom");
}
{
 const sauve = JSON.stringify(M.P.division); M.P.division.sens_effort = "N-S"; const D2 = analyser();
 ok(D2.parArme.chenille.axes.every(a => a.depart[1] > 39 && a.arrivee[1] < 1), "effort nord → sud : axes du nord vers le sud");
 M.P.division = JSON.parse(sauve); analyser();
}
section("obstacles majeurs");
{
 const O = D.obstacles, riv = O.coupures.find(c => c.nom === "Rivière de démonstration"), aff = O.coupures.find(c => c.nom === "Affluent de démonstration");
 ok(riv && riv.majeure && riv.km > 110, "Rivière de démonstration : coupure humide MAJEURE sur toute la largeur (" + (riv && fr(riv.km)) + " km)");
 const ponts = riv ? riv.ponts.map(nomF).sort() : [];
 ok(["Autoroute A2 (démonstration)", "Pont de Ville-Centre", "Pont de la D1", "Pont de la N1"].every(x => ponts.includes(x)) && ponts.length === 4, "ses quatre ponts routiers (" + ponts.join(", ") + ")");
 ok(riv && ["chenille", "roue", "logistique"].every(k => riv.isole_pct[k] >= 34 && riv.isole_pct[k] <= 38), "ponts détruits : 34 à 38 % de la zone isolée selon la classe (" + (riv && JSON.stringify(Object.values(riv.isole_pct).map(fr))) + ")");
 ok(aff && !aff.majeure && aff.bloque.join() === "logistique" && aff.isole_pct.chenille === 0, "affluent : coupure partielle, seule la logistique est bloquée");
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
 ok(C.liste.every(t => ["longitudinal", "transversal", "oblique"].includes(t.genre)), "orientation par rapport à l'effort");
}
section("fuseaux de brigade");
{
 const F = D.fuseaux; let ordre = true, vus = new Set();
 for (let j = 0; j < G.ny; j++) for (let i = 1; i < G.n; i++) { const a = F.lab[j*G.n + i - 1], b = F.lab[j*G.n + i]; if (b < a) ordre = false; vus.add(b); }
 ok(F.liste.length === 3 && vus.size === 3, "3 fuseaux");
 ok(ordre, "fuseaux juxtaposés d'ouest en est sur chaque ligne (limites dans le sens de la profondeur)");
 ok(F.limites.length === 2 && F.limites.every(l => l.length === G.ny + 2), "deux limites nord-sud d'un bord à l'autre");
 let pleins = true; for (let j = 0; j < G.ny; j++) { const l = new Set(); for (let i = 0; i < G.n; i++) l.add(F.lab[j*G.n + i]); if (l.size !== 3) pleins = false; }
 ok(pleins, "chaque fuseau présent sur chaque ligne (aucun fuseau vide)");
 // limites croisées (bandes de recherche recouvertes) : remises dans l'ordre ouest → est, au moins une maille d'écart, dans la zone
 const X = M.AD.ordonnerLimites([Int32Array.from([50, 120, 10, 239]), Int32Array.from([40, 121, 10, 0]), Int32Array.from([60, 60, 239, 5])], 240, 4);
 ok([0, 1, 2, 3].every(j => X[0][j] >= 1 && X[0][j] < X[1][j] && X[1][j] < X[2][j] && X[2][j] <= 239) && X[0][0] === 50 && X[1][0] === 51 && X[2][0] === 60, "limites croisées remises dans l'ordre (" + [0, 1, 2, 3].map(j => X.map(x => x[j]).join("/")).join(", ") + ")");
 ok(F.equilibre >= 0.85, "capacités voisines (équilibre " + Math.round(F.equilibre*100) + " %)");
 ok(F.liste.every(f => f.largeur_km > 25 && f.largeur_km < 55), "largeurs " + F.liste.map(f => fr(f.largeur_km)).join(", ") + " km");
 const sauve = JSON.stringify(M.P.division); M.P.division.nb_fuseaux = 2; const D2 = analyser();
 ok(D2.fuseaux.liste.length === 2 && D2.fuseaux.limites.length === 1 && D2.msr.length === 2, "réglage à 2 fuseaux : 2 fuseaux, 1 limite, 2 MSR");
 M.P.division = JSON.parse(sauve); analyser();
}
section("itinéraires logistiques principaux (MSR candidats)");
{
 const Ms = G.div.msr;
 ok(Ms.length === 3 && Ms.every(m => m.ok), "un MSR par fuseau");
 ok(Ms.every(m => m.part_route >= 0.8), "sur route à plus de 80 % (" + Ms.map(m => Math.round(m.part_route*100)).join(", ") + " %)");
 ok(Ms.every(m => m.ponts.length >= 1), "chaque MSR franchit la rivière par un pont (" + Ms.map(m => m.ponts.map(nomF).join("+")).join(", ") + ")");
 ok(Ms.every(m => m.hors_fuseau <= 0.25), "MSR dans leur fuseau");
}
section("zones clés candidates");
{
 const Z = G.div.zonesCles, t = x => Z.filter(z => z.type === x).length;
 ok(t("pont") >= 4 && t("noeud") >= 1 && t("dominant") >= 1, `ponts ${t("pont")}, nœuds routiers ${t("noeud")}, points dominants ${t("dominant")}`);
 ok(Z.every((z, i) => z.nom === "K" + (i + 1) && z.pourquoi.length > 10), "numérotées K1… et justifiées");
 ok(Z.filter(z => z.type === "dominant").every(z => { const m = /, (\d+) m au-dessus de l'altitude moyenne de ses environs \(rayon de 1 km\)/.exec(z.pourquoi); return m && +m[1] >= G.div.R.denivele_ligne_hauteurs_m/2; }), "pas de « point dominant » de plaine (dénivelé sur 1 km au moins égal à la moitié du seuil des lignes de hauteurs)");
}
section("coupures saisies par l'utilisateur : les ponts détruits changent les produits");
{
 const o = JSON.parse(DEMO), noms = ["Pont de la N1", "Pont de Ville-Centre", "Pont de la D1", "Autoroute A2 (démonstration)"];
 M.chargerTerrain(o); const cps = M.G.feats.filter(f => f.type === "pont" && noms.includes(f.nm)).map(f => ({ouvrage:f.id, type:"pont", lon:f.lon, lat:f.lat, nm:f.nm, etat:"detruit", t:1}));
 ouvrir(x => { x.coupures = cps; }); const D2 = analyser();
 ok(cps.length === 4 && D2.msr.every(m => !m.ok), "quatre ponts détruits : plus aucun MSR de l'arrière vers l'avant");
 ok(D2.parArme.chenille.axes.length === 0, "ni axe d'approche pour le chenillé");
 // état des ponts : détruits = plus des franchissements ni des zones clés ; effet propre de chaque coupure (pas celui des ponts déjà détruits)
 const riv2 = D2.obstacles.coupures.find(c => c.nom === "Rivière de démonstration"), aff2 = D2.obstacles.coupures.find(c => c.nom === "Affluent de démonstration");
 ok(riv2 && riv2.ponts.length === 4 && riv2.ponts_utilisables.length === 0 && ["chenille", "roue", "logistique"].every(k => riv2.isole_pct[k] === null), "rivière : 4 ponts connus, 0 utilisable, pas d'effet supplémentaire à calculer");
 ok(D2.zonesCles.every(z => z.type !== "pont" || !cps.some(c => c.nm === M.G.feats[z.f].nm)), "ponts détruits écartés des zones clés candidates (" + D2.zonesCles.filter(z => z.type === "pont").length + " pont(s) restant(s))");
 ok(aff2 && aff2.isole_pct.logistique < 5, "affluent : part isolée propre, sans l'effet de la rivière déjà coupée (logistique " + (aff2 && fr(aff2.isole_pct.logistique)) + " %)");
 const f2 = vm.runInContext("AD.fiche()", ctx);
 ok(/« Rivière de démonstration » .*0 franchissement\(s\) utilisable\(s\) sur 4 \(4 détruit\(s\) ou bloqué\(s\)\)/.test(f2) && /DÉTRUIT OU BLOQUÉ/.test(f2) && /n'est plus franchissable/.test(f2), "fiche : état des ponts de la rivière (0 utilisable sur 4, DÉTRUIT OU BLOQUÉ)");
 ok(/aucun itinéraire de l'arrière vers l'avant \(une coupure dont tous les franchissements sont détruits/.test(f2), "fiche : absence d'axe expliquée (coupure barrée, à compléter par l'analyste)");
 ouvrir(); analyser();
}
section("fiche OAKOC divisionnaire");
{
 const f = vm.runInContext("AD.fiche()", ctx);
 for (const t of ["FICHE TERRAIN DIVISION", "O – OBSERVATION", "A – AXES D'APPROCHE", "K – TERRAIN CLÉ (CANDIDATS", "O – OBSTACLES", "C – COUVERTS", "COMPARTIMENTS", "FUSEAUX DE BRIGADE", "MSR", "FICTIFS", "ATP 2-01.3", "Rivière de démonstration", "120 km de front"])
  ok(f.includes(t), "fiche : « " + t + " »");
 ok(!/fantassin/i.test(f), "fiche : pas de fantassin");
 const f2 = vm.runInContext("AD.fiche({mgrs:(lon, lat) => 'MGRS(' + lon.toFixed(2) + ')'})", ctx);
 ok(/MGRS\(/.test(f2), "positions en MGRS quand le format est fourni");
}
section("outils : polygones KML d'une grille rectangulaire, sous-zone GTIA");
{
 const n = 7, ny = 3, m = new Uint8Array(n*ny); [0, 1, 2, 8, 9, 15, 20].forEach(c => m[c] = 1);
 const b = {w:0, e:7, s:0, n:3}, P_ = M.AD.polysRect(m, n, ny, b), aire = P_.reduce((s, p) => s + (p[1][0] - p[0][0])*(p[0][1] - p[2][1]), 0);
 ok(Math.abs(aire - 7) < 1e-9 && P_.every(p => p.every(q => q[0] >= 0 && q[0] <= 7 && q[1] >= 0 && q[1] <= 3)), "polygones : aire = nombre de mailles, dans l'emprise");
 const z = M.AD.sousZone({lng:G.b.w, lat:G.b.n}, 15, G.b);
 ok(z && z.w >= G.b.w - 1e-12 && z.n <= G.b.n + 1e-12 && Math.abs((z.e - z.w)*111320*Math.cos((z.s + z.n)/2*Math.PI/180) - 15000) < 200, "sous-zone de 15 km ramenée dans la zone Division (coin nord-ouest)");
 ok(M.AD.sousZone({lng:4.45, lat:48.95}, 50, G.b) === null, "sous-zone plus grande que la profondeur : refusée");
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
