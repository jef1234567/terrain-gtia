/* Tests d'intégration des lots de l'échelon Division (Node pur, sans navigateur) :  node tests/integration-div.js   (VERBEUX=1 : réussites aussi)
   Raccords entre les outils Terrain, Ennemi et Radars, sur la démonstration Division (terrain-div-demo.json) :
   - décision du 01/12/2026 : l'outil Terrain Division ne donne que des faits ; les couloirs de mobilité qui guident les axes ENNEMIS
     (doctrine.axes.facteur_hors_couloir) sont calculés côté Ennemi seulement (moteur-ennemi.js : ME.couloirsDiv), et plus par
     l'analyse divisionnaire de l'outil Terrain (analyse-division.js n'en calcule plus) ; mêmes couloirs et mêmes axes ennemis qu'avant ;
   - axes ennemis Division identiques à ceux de main à la fusion de l'échelon Division (code de 12d19df lu par git) ;
   - zone GTIA : axes identiques avec ou sans analyse-division.js (la doctrine GTIA n'a pas de préférence aux couloirs) ;
   - outil Radars, mode Ennemi : itinéraires sur la mobilité Division du moteur terrain (trois classes, pas de fantassin) ;
   - même empreinte de la zone Division pour les outils Ennemi et Radars, seuils divisionnaires compris (passage d'un outil à l'autre). */
"use strict";
const fs = require("fs"), path = require("path"), vm = require("vm"), {execFileSync} = require("child_process");
const ROOT = path.resolve(__dirname, "..");
let nb = 0, ko = 0;
const ok = (c, msg) => { nb++; if (!c) { ko++; console.log("  ÉCHEC : " + msg); } else if (process.env.VERBEUX) console.log("  ok : " + msg); };
const section = t => console.log("- " + t);
const lire = f => fs.readFileSync(path.join(ROOT, f), "utf8");
function contexte(fichiers){
 const ctx = vm.createContext({console, atob, btoa, performance, setTimeout, requestAnimationFrame:f => setTimeout(f, 0)});
 vm.runInContext("var G = null, P = null;", ctx);
 for (const f of fichiers) vm.runInContext(lire(f), ctx, {filename:f});
 return new Proxy({}, {get:(_, k) => vm.runInContext(k, ctx)});
}
const AVEC = contexte(["moteur-terrain.js", "analyse-division.js", "doctrine.js", "moteur-ennemi.js", "moteur-radar.js"]);
const SANS = contexte(["moteur-terrain.js", "doctrine.js", "moteur-ennemi.js"]);
const DEMO_DIV = () => JSON.parse(lire("terrain-div-demo.json")), DEMO = () => JSON.parse(lire("terrain-demo.json"));
const plat = o => JSON.stringify(o, (k, v) => ArrayBuffer.isView(v) ? Array.from(v) : v);
const LL = (M, x, y) => { const b = M.G.b; return [b.w + x/120*(b.e - b.w), b.s + y/40*(b.n - b.s)]; };
const unite = (M, id, type, dep, obj) => M.ME.uniteDepuisType(type, M.DOCTRINE_DIV, {id, nom:id, depart:dep, objectifs:[obj], heure_depart_min:240});
const compte = m => { let a = 0; for (let c = 0; c < m.length; c++) if (m[c]) a++; return a; };

/* ---------- 1. Ennemi Division : couloirs calculés côté Ennemi, absents de l'outil Terrain ---------- */
section("outil Ennemi en Division : couloirs de mobilité calculés côté Ennemi (ME.couloirsDiv), absents de l'outil Terrain");
{
 AVEC.chargerTerrain(DEMO_DIV()); SANS.chargerTerrain(DEMO_DIV());
 const G = AVEC.G, N = G.n*G.ny, cb = AVEC.ME.couloirsDiv("chenille");
 // absence dans l'outil Terrain : ni calcul ni produit de couloir dans l'analyse divisionnaire
 const r = AVEC.AD.analyse();
 ok(!("couloirsClasse" in AVEC.AD) && !("parArme" in r) && !Object.keys(r).some(k => /couloir|axe|fuseau|msr|zone/i.test(k)), "outil Terrain : l'analyse divisionnaire ne calcule ni n'expose de couloir (" + Object.keys(r).join(", ") + ")");
 // présence interne côté Ennemi : masque de couloirs, sur la grille de la zone, valeurs fictives marquées
 ok(cb.length === N && compte(cb) > N/2 && compte(cb) < N && AVEC.DOCTRINE_DIV.axes.couloirs.largeur_m === 3000 && AVEC.DOCTRINE_DIV.axes.couloirs.surface_min_km2 === 20 && /couloirs/.test(AVEC.DOCTRINE_DIV._sources.a_verifier),
  "outil Ennemi : couloirs de mobilité calculés en interne, définis par la doctrine Division (axes.couloirs : 3 000 m, 20 km², fictifs, à vérifier) (" + compte(cb) + " mailles sur " + N + ")");
 let horsGo = 0; for (let c = 0; c < N; c++) if (cb[c] && G.cls.chenille[c] !== 3) horsGo++;
 ok(horsGo === 0, "couloirs en GO seulement");
 // mêmes couloirs que ceux de l'ancienne analyse divisionnaire (couloirs de brigade : ouverture à 3 km, 20 km²) : référence recalculée ici
 const ref = (() => { const n = G.n, ny = G.ny, cl = G.cls.chenille, go = new Uint8Array(N), no = new Uint8Array(N);
  for (let c = 0; c < N; c++) { go[c] = cl[c] === 3 && G.L.eau[c] < 0.02; no[c] = !go[c]; }
  const rr = 3000/2/G.cell, D1 = AVEC.chamfer(no, n, ny), ct = new Uint8Array(N); for (let c = 0; c < N; c++) ct[c] = D1[c] >= rr;
  const D2 = AVEC.chamfer(ct, n, ny), co = new Uint8Array(N); for (let c = 0; c < N; c++) co[c] = go[c] && D2[c] <= rr;
  const m = new Uint8Array(N); for (const cs of AVEC.labelMask(co).comps) if (cs.length*0.25 >= 20) for (const c of cs) m[c] = 1; return m; })();
 ok(plat(cb) === plat(ref), "couloirs identiques à ceux de l'ancienne analyse divisionnaire (ouverture à 3 km, 20 km² au moins)");
 // espion : le moteur ennemi demande les couloirs de la classe de l'unité
 const vrai = AVEC.ME.couloirsDiv, appels = [];
 AVEC.ME.couloirsDiv = (k, d) => { appels.push(k); return vrai(k, d); };
 const uA = unite(AVEC, "b1", "bde-meca", LL(AVEC, 10, 30), LL(AVEC, 110, 30)), uS = unite(SANS, "b1", "bde-meca", LL(SANS, 10, 30), LL(SANS, 110, 30));
 const aA = AVEC.ME.axes(uA), aS = SANS.ME.axes(uS);
 ok(appels.length >= 1 && appels.every(x => x === uA.classe), "axes d'une unité Division : couloirs de sa classe demandés à ME.couloirsDiv (" + [...new Set(appels)].join(", ") + ")");
 ok(aA.length >= 1 && plat(aA) === plat(aS), "axes identiques avec ou sans analyse-division.js chargé (" + aA.length + " axes)");
 const hors = (a, m) => a.noeuds.filter(w => w < N && !m[w]).length;
 const sansPref = AVEC.ME.axes(uA, {doctrine:AVEC.completerDoctrine({axes:{facteur_hors_couloir:1}}, "DIV")});
 ok(hors(aA[0], cb) <= hors(sansPref[0], cb), `préférence aux couloirs : axe le plus rapide ${hors(aA[0], cb)} mailles hors couloir, contre ${hors(sansPref[0], cb)} sans préférence`);
 AVEC.ME.couloirsDiv = vrai;
 // définition des couloirs : doctrine de l'outil Ennemi (surcharge) ; couloirs plus larges = masque plus petit
 const cb12 = AVEC.ME.couloirsDiv("chenille", AVEC.completerDoctrine({axes:{couloirs:{largeur_m:12000}}}, "DIV"));
 ok(compte(cb12) < compte(cb) && AVEC.validerDoctrine({axes:{couloirs:{largeur_m:-1, surface_min_km2:0}}}, "DIV").erreurs.filter(x => /axes\.couloirs/.test(x)).length === 2, "doctrine Ennemi : couloirs de 12 km = " + compte(cb12) + " mailles au lieu de " + compte(cb) + " ; largeur ou surface invalide refusée");
 // réglages d'une zone d'une version précédente (largeur des couloirs de brigade dans P.division) : sans effet sur l'Ennemi
 AVEC.P.division = Object.assign({}, AVEC.P.division || {}, {largeur_couloir_brigade_m:12000});
 ok(plat(AVEC.ME.couloirsDiv("chenille")) === plat(cb), "ancien réglage P.division.largeur_couloir_brigade_m : ignoré (couloirs de l'Ennemi inchangés)");
 delete AVEC.P.division.largeur_couloir_brigade_m;
}

/* ---------- 1 bis. axes ennemis Division identiques à ceux de la fusion de l'échelon Division dans main (référence externe) ----------
   La vérification « axes identiques avec ou sans analyse-division.js » ci-dessus est devenue tautologique (les deux chemins appellent
   ME.couloirsDiv) : signalé par la vérification indépendante du 01/12/2026. Comparaison directe avec le code de main à la fusion de l'échelon
   Division (commit FUSION_DIV, lu par git) : moteur terrain, analyse divisionnaire (couloirs de brigade, AD.couloirsClasse) et moteur ennemi
   de l'époque, sur la même démonstration Division ; toutes les unités types, deux couples départ → objectif (ouest → est, nord → sud). */
const FUSION_DIV = "12d19df";   // « Merge pull request #13 … division-120x40 » (origin/main au 01/12/2026)
section("axes ennemis Division : identiques à ceux de main à la fusion de l'échelon Division (" + FUSION_DIV + ")");
{
 let src = null; try { src = ["moteur-terrain.js", "analyse-division.js", "doctrine.js", "moteur-ennemi.js"].map(f => [f, execFileSync("git", ["show", FUSION_DIV + ":" + f], {cwd:ROOT, encoding:"utf8", maxBuffer:1e8})]); } catch(err) {}
 if (!src) ok(false, "commit " + FUSION_DIV + " introuvable : non-régression des axes ennemis Division non vérifiée");
 else {
  const ctx = vm.createContext({console, atob, btoa, performance, setTimeout, requestAnimationFrame:f => setTimeout(f, 0)}); vm.runInContext("var G = null, P = null;", ctx);
  for (const [f, t] of src) vm.runInContext(t, ctx, {filename:FUSION_DIV + ":" + f});
  const ANC = new Proxy({}, {get:(_, k) => vm.runInContext(k, ctx)});
  ANC.chargerTerrain(DEMO_DIV()); SANS.chargerTerrain(DEMO_DIV());
  ok(typeof ANC.AD.couloirsClasse === "function", "référence : l'Ennemi de " + FUSION_DIV + " prenait les couloirs de brigade de l'analyse divisionnaire (AD.couloirsClasse)");
  let n = 0, egaux = 0; const diff = [];
  for (const ut of SANS.DOCTRINE_DIV.unites_types) for (const [d, o] of [[[10, 30], [110, 30]], [[60, 38], [60, 2]]]) {
   const u = M => M.ME.uniteDepuisType(ut.id, M.DOCTRINE_DIV, {id:"u1", nom:"u1", depart:LL(M, ...d), objectifs:[LL(M, ...o)], heure_depart_min:240});
   const a = ANC.ME.axes(u(ANC)), b = SANS.ME.axes(u(SANS)); n++;
   if (a.length >= 1 && plat(a) === plat(b)) egaux++; else diff.push(ut.id + " " + d + "→" + o);
  }
  ok(n >= 10 && egaux === n, `axes de ${n} unités (${SANS.DOCTRINE_DIV.unites_types.length} types × 2 trajets) identiques au bit près à ceux de ${FUSION_DIV}` + (diff.length ? " ; différents : " + diff.join(", ") : ""));
 }
}

/* ---------- 2. GTIA : aucun effet ---------- */
section("zone GTIA : analyse-division.js chargé ou non, axes identiques");
{
 AVEC.chargerTerrain(DEMO()); SANS.chargerTerrain(DEMO());
 let appel = false; const vrai = AVEC.ME.couloirsDiv; AVEC.ME.couloirsDiv = (k, d) => { appel = true; return vrai(k, d); };
 const b = AVEC.G.b, dep = [b.w + (b.e - b.w)*0.1, b.s + (b.n - b.s)*0.9], obj = [b.w + (b.e - b.w)*0.85, b.s + (b.n - b.s)*0.15];
 const u = M => M.ME.uniteDepuisType(M.DOCTRINE.unites_types[0].id, M.DOCTRINE, {id:"g1", nom:"g1", depart:dep, objectifs:[obj], heure_depart_min:240});
 const aA = AVEC.ME.axes(u(AVEC)), aS = SANS.ME.axes(u(SANS));
 ok(aA.length >= 1 && plat(aA) === plat(aS) && !appel, "GTIA (terrain-demo.json) : axes identiques, couloirs Division jamais calculés (" + aA.length + " axes)");
 AVEC.ME.couloirsDiv = vrai;
}

/* ---------- 3. Radars, mode Ennemi : mobilité Division ---------- */
section("outil Radars, mode Ennemi : itinéraires sur la mobilité Division du moteur terrain");
{
 AVEC.chargerTerrain(DEMO_DIV());
 const G = AVEC.G, MR = AVEC.MR;
 ok(AVEC.armes().join() === "chenille,roue,logistique", "classes de la zone Division : chenillé, roue, logistique");
 const g = MR.grapheTerrain("chenille");
 ok(g && typeof g === "object", "graphe de mobilité du moteur terrain pour le chenillé sur la zone Division");
 ok(!G.v.fantassin && !G.cls.fantassin && !AVEC.armes().includes("fantassin"), "pas de mobilité « fantassin » en Division (l'outil Radars propose les classes de armes())");
 const cell = (x, y) => { const i = Math.floor(x/0.5), j = Math.floor((40 - y)/0.5); return j*G.n + i; };
 const cnt = new Uint16Array(G.n*G.ny);   // aucun radar : rien n'est vu
 const it = (gen => { let r; while (!(r = gen.next()).done); return r.value; })(MR.itinerairesEtapes(g, cell(20, 37), cell(30, 3), cnt, {penalite:10, n:G.n, ny:G.ny, rmax:3}));
 ok(it && !it.manque && it.rapide && it.rapide.coords && it.rapide.coords.length > 1, "itinéraire du nord au sud de la zone Division (grande coupure franchie par un pont)" + (it && it.manque ? " : " + it.manque : ""));
 const ponts = G.feats.filter(x => x.type === "pont").map(x => x.id), d = DEMO_DIV(), riv = G.rivs.find(r => r.nm === "Rivière de démonstration");
 d.coupures = G.feats.filter(x => x.type === "pont" && AVEC.distTrace([x.lon, x.lat], riv.g) < 300).map((x, q) => ({ouvrage:x.id, type:"pont", etat:"detruit", lon:x.lon, lat:x.lat, t:q}));
 AVEC.chargerTerrain(d);
 const it2 = (gen => { let r; while (!(r = gen.next()).done); return r.value; })(MR.itinerairesEtapes(MR.grapheTerrain("logistique"), cell(20, 37), cell(30, 3), cnt, {penalite:10, n:AVEC.G.n, ny:AVEC.G.ny, rmax:3}));
 ok(it2 && it2.manque, "ponts de la grande coupure détruits dans l'outil Terrain : plus d'itinéraire logistique nord → sud dans l'outil Radars (« " + (it2 && it2.manque) + " »)");
 ok(ponts.length > 0, "ponts de la démonstration repérés (" + ponts.length + ")");
}

/* ---------- 4. empreinte commune (passage d'un outil à l'autre) ---------- */
section("même zone Division d'un outil à l'autre : empreinte identique (Ennemi, Radars), seuils divisionnaires hors empreinte");
{
 AVEC.chargerTerrain(DEMO_DIV());
 const e1 = AVEC.ME.empreinteTerrain(AVEC.G), e2 = AVEC.MR.empreinteTerrain(AVEC.G), e3 = AVEC.ME.empreinteTerrain(DEMO_DIV());
 AVEC.P.division = {surface_min_massif_km2:40, rayon_denivelee_m:5000};
 const e4 = AVEC.ME.empreinteTerrain(AVEC.G);
 ok(e1 === e2 && e1 === e3 && e1 === e4, "empreinte " + e1 + " : zone ouverte = document, outils Ennemi et Radars, inchangée par P.division");
 const rE = AVEC.ME.referenceTerrain(), rR = AVEC.MR.refTerrain(AVEC.G);
 ok(rE.echelon === "DIV" && rR.echelon === "DIV" && rE.nx === rR.nx && rE.ny === rR.ny && rE.empreinte === rR.empreinte, "références de la zone dans les fichiers Ennemi et Radars : échelon, nx, ny, empreinte identiques");
}

console.log(`${nb} vérifications, ${ko} échec(s)`);
process.exit(ko ? 1 : 0);
