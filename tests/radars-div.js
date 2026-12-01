/* Tests de calcul de l'outil Radars à l'échelon Division (Node pur, sans navigateur) :  node tests/radars-div.js   (VERBEUX=1 : vérifications réussies aussi)
   moteur-radar.js sur une grille rectangulaire (n colonnes × ny lignes, lot « Radars DIV » du 01/12/2026) :
   - non-régression : une grille carrée qui porte ny = n donne les mêmes résultats, au bit près, que la grille d'avant (sans ny) ;
   - grille rectangulaire comparée à la même région découpée dans une grille carrée (balayage, plancher), bornes des lignes respectées
     (trous, candidats, enveloppe, contre-batterie, distance à la zone surveillée comparée à un calcul direct, graphe simplifié) ;
   - démonstration Division (terrain-div-demo.json, 240 × 80 mailles de 500 m) : grille de calcul (forêts et bâti à hauteur forfaitaire),
     réseau de radars longue portée (couverture cumulée, trous, plan à 8 radars), mode Ennemi (zones défilées, itinéraires défilés sur 120 km
     avec la mobilité Division à trois classes, ponts détruits), mode Contre-batterie (LRU, CAESAR, BM-21 ; calcul allégé annoncé au-delà
     du budget), référence à la zone Division dans l'export « radars-gtia » (aller-retour), plus long calcul sans rendre la main. */
"use strict";
const fs = require("fs"), path = require("path"), vm = require("vm");
const ROOT = path.resolve(__dirname, "..");
const {MR} = require(path.join(ROOT, "moteur-radar.js"));
let nb = 0, ko = 0;
const ok = (c, msg) => { nb++; if (!c) { ko++; console.log("  ÉCHEC : " + msg); } else if (process.env.VERBEUX) console.log("  ok : " + msg); };
const section = t => console.log("- " + t);
const memes = (a, b) => a.length === b.length && a.every((v, i) => Object.is(v, b[i]));
const ms = t0 => Math.round(performance.now() - t0);

// grille n × ny de maille cell, altitude par fonction (i, j), forêt facultative ; ny absent : grille carrée sans champ ny (comme avant)
function grille(n, ny, cell, f, foret){ const N = n*(ny || n), el = new Float32Array(N), H = new Float32Array(N), couv = new Float32Array(N);
 for (let j = 0; j < (ny || n); j++) for (let i = 0; i < n; i++) { const c = j*n + i; el[c] = f(i, j); const fo = foret ? foret(i, j) : 0; H[c] = el[c] + fo; couv[c] = fo; }
 const dl = n*cell/111320/Math.cos(47*Math.PI/180), dp = (ny || n)*cell/110574;
 const Z = {n, cell, el, H, couv, ok:c => el[c] > 1, tir:c => el[c] > 1, b:{w:0, e:dl, s:47, n:47 + dp}}; if (ny) Z.ny = ny; return Z; }
const colline = (ci, cj, h, s) => (i, j) => 100 + h*Math.exp(-((i - ci)**2 + (j - cj)**2)/(2*s*s));
const finir = g => { let r; while (!(r = g.next()).done); return r.value; };

section("non-régression : grille carrée avec ny = n identique à la grille d'avant");
{
 const f = (i, j) => 100 + 300*Math.exp(-((i - 60)**2 + (j - 50)**2)/800) + 150*Math.exp(-((i - 20)**2 + (j - 90)**2)/300), fo = (i, j) => (i > 70 && j < 30) ? 15 : 0;
 const A = grille(121, 0, 250, f, fo), B = grille(121, 121, 250, f, fo), c0 = 40*121 + 30;
 const s = {c:c0, min_m:300, max_m:20000, secteur_deg:120, orient_deg:100, antenne_m:4};
 const pa = MR.boucher(MR.balayage(A, s, {k:4/3, couvert:true}), A.n), pb = MR.boucher(MR.balayage(B, s, {k:4/3, couvert:true}), B.n, B.ny);
 ok(memes(pa, pb), "balayage et bouchage identiques");
 const s2 = Object.assign({}, s, {c:90*121 + 90, secteur_deg:360}), qa = MR.boucher(MR.balayage(A, s2, {k:4/3}), A.n), qb = MR.boucher(MR.balayage(B, s2, {k:4/3}), B.n, B.ny);
 const Ra = MR.reseau(A, [pa, qa], 50), Rb = MR.reseau(B, [pb, qb], 50), Ta = MR.trous(A, Ra, 2), Tb = MR.trous(B, Rb, 2);
 ok(memes(Ra.cnt, Rb.cnt) && memes(Ra.plancher, Rb.plancher) && Ra.vuKm2 === Rb.vuKm2 && Ra.trousKm2 === Rb.trousKm2, "réseau identique (couverture, plancher, surfaces)");
 ok(JSON.stringify(Ta.liste) === JSON.stringify(Tb.liste) && memes(Ta.lab, Tb.lab), "trous identiques");
 ok(JSON.stringify(MR.defilement(A, Ra)) === JSON.stringify(MR.defilement(B, Rb)), "défilement identique");
 const gab = {min_m:0, max_m:15000, secteur_deg:360, orient_deg:0, antenne_m:5}, ra = MR.recherche(A, gab, 50, {k:4/3, nb:3}), rb = MR.recherche(B, gab, 50, {k:4/3, nb:3});
 ok(JSON.stringify(ra.tops) === JSON.stringify(rb.tops) && JSON.stringify(ra.plan) === JSON.stringify(rb.plan) && memes(ra.gainKm2, rb.gainKm2), "recherche identique (emplacements, plan à 3)");
 const ea = MR.enveloppe(A, s, 2000, {k:4/3}), eb = MR.enveloppe(B, s, 2000, {k:4/3});
 ok(memes(ea.pl, eb.pl) && JSON.stringify(ea.pts) === JSON.stringify(eb.pts), "enveloppe d'une position incertaine identique");
 const o = {v0:MR.v0Equivalente(40), angle:"bas", portee_min_m:4500, portee_max_m:40000, visee:{type:"point", fi:100.5, fj:20.5}, duree_min_s:3, tir:A.tir};
 const ca = MR.contreBatterie(A, [{pl:pa}, {pl:qa}], o), cb = MR.contreBatterie(B, [{pl:pb}, {pl:qb}], Object.assign({}, o, {tir:B.tir}));
 ok(memes(ca.classe, cb.classe) && memes(ca.tVu, cb.tVu) && memes(ca.marge, cb.marge) && JSON.stringify(ca.tops) === JSON.stringify(cb.tops) && ca.pas === cb.pas, "contre-batterie identique (classes, temps vu, marge, meilleures positions)");
 const p = {kmh:20, pente_max_pct:30}, ia = MR.itineraires(MR.grapheGrille(A, p), 10*121 + 5, 110*121 + 115, Ra.cnt, {penalite:20, n:121}), ib = MR.itineraires(MR.grapheGrille(B, p), 10*121 + 5, 110*121 + 115, Rb.cnt, {penalite:20, n:121, ny:121});
 ok(JSON.stringify(ia) === JSON.stringify(ib), "itinéraires identiques (mobilité simplifiée)");
}

section("grille rectangulaire : même région qu'une grille carrée, bornes des lignes");
{
 // grille carrée 240 × 240 et rectangle 240 × 80 = ses 80 premières lignes (même maille, mêmes altitudes)
 const f = colline(120, 40, 400, 15), fo = (i, j) => (i > 150 && i < 170 && j > 10 && j < 30) ? 15 : 0;
 const C = grille(240, 0, 500, f, fo), Rr = grille(240, 80, 500, f, fo), N = 240*80;
 ok(Rr.el.length === N && MR.dimZ(Rr).join() === "240,80" && MR.dimZ(C).join() === "240,240", "dimensions : 240 × 80 (rectangle), 240 × 240 (carré, ny absent)");
 const tk = MR.tailleKm(Rr); ok(tk.x === 120 && tk.y === 40, "taille de la zone : 120 × 40 km");
 for (const c0 of [40*240 + 100, 5*240 + 5, 75*240 + 230]) {
  const s = {c:c0, min_m:0, max_m:60000, secteur_deg:360, orient_deg:0, antenne_m:6};
  const pc = MR.balayage(C, s, {k:4/3, couvert:true}), pr = MR.balayage(Rr, s, {k:4/3, couvert:true});
  let d = 0; for (let c = 0; c < N; c++) if (!Object.is(pc[c], pr[c])) d++;
  ok(pr.length === N && d === 0, "balayage depuis la maille " + c0 + " : plancher du rectangle = celui de la même région de la grille carrée (" + d + " écart)");
 }
 // bouchage : la dernière ligne n'est pas comblée (bord), comme la première
 const pl = new Float32Array(N).fill(5); pl[40*240 + 50] = Infinity; pl[79*240 + 50] = Infinity; MR.boucher(pl, 240, 80);
 ok(pl[40*240 + 50] === 5 && pl[79*240 + 50] === Infinity, "bouchage : maille intérieure comblée, bord sud laissé");
 // trous : groupes contigus au sud de la grille (dernières lignes)
 const env = new Uint8Array(N).fill(1), cnt = new Uint8Array(N); for (let c = 0; c < N; c++) if (((c/240) | 0) < 70) cnt[c] = 1;
 const R = {env, cnt, neuf:new Uint8Array(N), plancher:new Float32Array(N).fill(80)}, T = MR.trous(Rr, R, 2);
 ok(T.liste.length === 1 && T.liste[0].mailles === 240*10 && Math.abs(T.liste[0].km2 - 600) < 1e-6 && ((T.liste[0].centre/240) | 0) === 75, "trous : une bande de 10 lignes au sud (600 km², centre ligne 75)");
 // candidats : toutes les lignes couvertes, aucun hors de la grille
 const cd = MR.candidats(Rr, 800), js = [...cd.cands].map(c => (c/240) | 0);
 ok(cd.cands.length > 600 && Math.max(...js) >= 75 && cd.cands.every(c => c < N), "candidats : " + cd.cands.length + " emplacements jusqu'à la ligne " + Math.max(...js) + ", tous dans la grille");
 // distance à la zone surveillée : chanfrein comparé au calcul direct (erreur < 8 %)
 const rad = [{pl:new Float32Array(N).fill(Infinity)}]; for (let j = 30; j < 40; j++) for (let i = 100; i < 110; i++) rad[0].pl[j*240 + i] = 0;
 const dS = MR.distanceSurveillee(Rr, rad); let ecart = 0;
 for (const c of [0, 239, 79*240, 79*240 + 239, 60*240 + 30]) { const i = c % 240, j = (c/240) | 0, dx = Math.max(0, 100 - i, i - 109), dy = Math.max(0, 30 - j, j - 39), vrai = Math.hypot(dx, dy)*500; ecart = Math.max(ecart, Math.abs(dS[c] - vrai)/vrai); }
 ok(dS.length === N && ecart < 0.08, "distance à la zone surveillée aux quatre coins du rectangle : écart maximal " + (ecart*100).toFixed(1) + " % au calcul direct");
 // enveloppe d'un radar au sud : points du cercle hors de la grille écartés
 const pts = MR.pointsIncertitude(Rr, 78*240 + 120, 3000);
 ok(pts.every(c => c >= 0 && c < N) && pts.length > 8, "position incertaine au bord sud : " + pts.length + " points, tous dans la grille");
 // graphe simplifié : coin nord-ouest → coin sud-est, coordonnées dans l'emprise
 const g = MR.grapheGrille(Rr, {kmh:20, pente_max_pct:60}), ll = g.ll(N - 1);
 ok(ll[0] < Rr.b.e && ll[0] > Rr.b.e - 0.01 && ll[1] > Rr.b.s && ll[1] < Rr.b.s + 0.005, "graphe : la dernière maille est au coin sud-est de l'emprise");
 const it = MR.itineraires(g, 0, N - 1, new Uint8Array(N), {penalite:1, n:240, ny:80});
 ok(!it.manque && it.rapide.longueur_km > 120 && it.rapide.longueur_km < 140, "itinéraire d'un coin à l'autre : " + (it.rapide.longueur_km || 0).toFixed(1) + " km (diagonale 126 km)");
 // contre-batterie : toutes les mailles classées, surfaces = zone
 const pc = MR.boucher(MR.balayage(Rr, {c:40*240 + 120, min_m:0, max_m:50000, secteur_deg:360, orient_deg:0, antenne_m:4}, {k:4/3}), 240, 80);
 const cbr = MR.contreBatterie(Rr, [{pl:pc}], {v0:MR.v0Equivalente(70), angle:"bas", portee_min_m:15000, portee_max_m:70000, visee:{type:"azimut", az_deg:0, portee_m:30000}, duree_min_s:3, tir:Rr.tir});
 const k = cbr.km2, tot = k.sans + k.non + k.peu + k.vu + k.hors;
 ok(cbr.pas === 1 && cbr.evaluees === N && Math.abs(tot - 4800) < 1e-6 && k.vu > 0 && k.non > 0, "contre-batterie : 19 200 positions évaluées, surfaces = 4 800 km² (repérable " + Math.round(k.vu) + ", non " + Math.round(k.non) + ")");
}

/* ---------- démonstration Division : moteur terrain et moteur radar dans un même contexte ---------- */
const ctx = vm.createContext({console, atob, btoa, performance, setTimeout});
vm.runInContext("var G = null, P = null;", ctx);
for (const f of ["moteur-terrain.js", "doctrine.js", "moteur-ennemi.js", "moteur-radar.js"]) vm.runInContext(fs.readFileSync(path.join(ROOT, f), "utf8"), ctx, {filename:f});
const X = k => vm.runInContext(k, ctx);
const txt = fs.readFileSync(path.join(ROOT, "terrain-div-demo.json"), "utf8");
ctx.demo = JSON.parse(txt); X("chargerTerrain(demo)");
// calculs radar par le module chargé normalement (un module exécuté dans le contexte vm est environ huit fois plus lent : mesures de temps
// faussées) ; graphe de mobilité et zone ouverte (G) par le contexte vm (globales de moteur-terrain.js)
const G = X("G"), MV = X("MR"), M = MR, n = G.n, ny = G.ny, N = n*ny;
const Zd = M.grilleTerrain(G, {hauteur_foret_m:15, hauteur_bati_m:8});
const cellXY = (x, y) => Math.min(ny - 1, Math.floor((40 - y)/0.5))*n + Math.min(n - 1, Math.floor(x/0.5));   // repère de la démonstration (km)

section("démonstration Division : grille de calcul (relief, forêts et bâti)");
{
 ok(Zd.n === 240 && Zd.ny === 80 && Zd.cell === 500 && Zd.el.length === N && Zd.echelon === "DIV" && Zd.kind === "terrain", "grille 240 × 80 de 500 m, échelon Division");
 let nf = 0, nb2 = 0, ne = 0; for (let c = 0; c < N; c++) { if (Zd.couv[c] === 15) nf++; else if (Zd.couv[c] === 8) nb2++; if (!Zd.tir(c)) ne++; }
 ok(nf > 1000 && nb2 > 50 && ne > 40, "forêts (" + nf*0.25 + " km²), bâti (" + nb2*0.25 + " km²) à hauteur forfaitaire, eau exclue des positions de tir (" + ne*0.25 + " km²)");
 const forets = []; for (let c = 0; c < N; c++) if (Zd.couv[c] === 15) forets.push(c);
 ok(forets.every(c => !Zd.ok(c)) && forets.every(c => Zd.H[c] === Math.fround(Zd.el[c] + 15)), "pas de radar en forêt ; masque = sol + 15 m");
 // GTIA : la même fonction sur terrain-demo.json donne la grille d'avant (ny = n, sans échelon)
 const c2 = vm.createContext({console, atob, btoa, performance, setTimeout}); vm.runInContext("var G = null, P = null;", c2);
 for (const f of ["moteur-terrain.js", "moteur-radar.js"]) vm.runInContext(fs.readFileSync(path.join(ROOT, f), "utf8"), c2, {filename:f});
 c2.demo = JSON.parse(fs.readFileSync(path.join(ROOT, "terrain-demo.json"), "utf8")); vm.runInContext("chargerTerrain(demo)", c2);
 const g2 = vm.runInContext("G", c2), z2 = vm.runInContext("MR.grilleTerrain(G, {hauteur_foret_m:15, hauteur_bati_m:8})", c2), L = g2.L; let diff = 0;
 for (let c = 0; c < g2.n*g2.n; c++) { const fo = L.foret[c] >= 0.5 ? 15 : L.bati[c] >= 0.5 ? 8 : 0; if (z2.couv[c] !== fo || z2.H[c] !== Math.fround(g2.el[c] + fo) || z2.ok(c) !== (L.eau[c] < 0.5 && L.foret[c] < 0.5 && L.bati[c] < 0.5)) diff++; }
 ok(z2.ny === z2.n && !("echelon" in z2) && diff === 0, "zone GTIA : grille identique à celle que construisait la page (couvert, masque, emplacements)");
 const ref = vm.runInContext("MR.refTerrain(G)", c2);
 ok(JSON.stringify(Object.keys(ref)) === JSON.stringify(["id", "nom", "date", "empreinte", "bbox", "n", "maille_m"]), "zone GTIA : référence d'export inchangée (mêmes champs, même ordre)");
}

section("démonstration Division, mode Ami : radars longue portée, couverture cumulée, trous, plan à 8");
{
 const B = M.completerBib(null), gir = M.fiche(B, "giraffe1x"), gm = M.fiche(B, "gm400a"), cible = M.cible(B, "drone150");
 const sites = [[30, 33], [90, 33]].map(([x, y]) => M.site(gir, {orient_deg:0}, "drone150", cellXY(x, y)));
 let gel = 0; const pls = sites.map(s => { const t0 = performance.now(), pl = M.boucher(M.balayage(Zd, s, {k:4/3, couvert:true}), Zd.n, Zd.ny); gel = Math.max(gel, ms(t0)); return pl; });
 const R = M.reseau(Zd, pls, cible.h_m), T = M.trous(Zd, R, 2), v = pls.map(p => { let k = 0; for (let c = 0; c < N; c++) if (p[c] <= cible.h_m) k++; return k*0.25; });
 ok(R.vuKm2 > Math.max(...v) && R.vuKm2 <= v[0] + v[1] && R.zoneKm2 === 4800, "deux Giraffe 1X sur la crête nord : " + v.map(Math.round).join(" et ") + " km², ensemble " + Math.round(R.vuKm2) + " km² sur 4 800 (" + Math.round(R.vuPct) + " %)");
 ok(T.liste.length >= 1 && R.trousKm2 > 0, "trous du réseau : " + Math.round(R.trousKm2) + " km² en " + T.liste.length + " trous (le plus grand " + (T.liste[0] ? Math.round(T.liste[0].km2) : 0) + " km²)");
 // GM400α (515 km) : portée bornée à 1,5 fois la grande dimension de la zone, pas d'erreur
 let haut = 0; for (let c = 0; c < N; c++) if (Zd.ok(c) && Zd.el[c] > Zd.el[haut]) haut = c;
 const sg = M.site(gm, {}, "aeronef", haut), t1 = performance.now(), pg = M.balayage(Zd, sg, {k:4/3}); gel = Math.max(gel, ms(t1));
 let vg = 0, inf = 0; for (let c = 0; c < N; c++) { if (pg[c] <= 500) vg++; if (pg[c] === Infinity) inf++; }
 ok(inf === 0 && vg > 0.2*N && vg < N, "GM400α (515 km) au point le plus haut : toute la zone dans sa portée (aucune maille hors portée), aéronef à 500 m vu sur " + Math.round(vg/N*100) + " % de la zone (la crête et le col masquent le reste)");
 ok(gel < 1000, "un balayage longue portée (plus long bloc de calcul) : " + gel + " ms (< 1 s)");
 // plan à 8 Giraffe en complément des 2 posés : gain décroissant, cumul croissant
 const deja = new Uint32Array((N + 31) >> 5); for (let c = 0; c < N; c++) if (R.cnt[c]) deja[c >> 5] |= 1 << (c & 31);
 const gab = Object.assign({}, sites[0]); delete gab.c; let t = performance.now(), max = 0, r;
 const gen = M.rechercheEtapes(Zd, gab, cible.h_m, {k:4/3, couvert:true, nb:8, deja}), t0 = performance.now();
 while (!(r = gen.next()).done) { const u = performance.now(); max = Math.max(max, u - t); t = u; }
 const rc = r.value, tot = ms(t0);
 ok(rc.plan.length >= 2 && rc.plan.every((p, i) => !i || (p.cumKm2 > rc.plan[i - 1].cumKm2 && p.gainKm2 <= rc.plan[i - 1].gainKm2 + 1e-9)), "plan à 8 radars demandé : " + rc.plan.length + " retenus (les suivants n'ajoutent rien), gains " + rc.plan.map(p => Math.round(p.gainKm2)).join(", ") + " km² (décroissants), cumul " + Math.round(rc.plan[rc.plan.length - 1].cumKm2) + " km²");
 ok(rc.tops.length >= 3 && rc.tops.every(o => Zd.ok(o.c) && o.c < N), "meilleurs emplacements : " + rc.tops.length + ", hors forêt, bâti et eau");
 ok(max < 1000, "recherche (" + rc.cands.length + " emplacements) en " + tot + " ms, plus long bloc sans rendre la main " + Math.round(max) + " ms (< 1 s)");
}

section("démonstration Division, mode Ennemi : zones défilées, itinéraires défilés sur 120 km (trois classes)");
{
 const B = M.completerBib(null), kr = M.fiche(B, "kredom1");
 const pls = [[25, 34], [60, 34], [95, 34]].map(([x, y]) => M.boucher(M.balayage(Zd, M.site(kr, {}, "vehicule", cellXY(x, y)), {k:4/3, couvert:true}), Zd.n, Zd.ny));
 const R = M.reseau(Zd, pls, 2.5), D = M.defilement(Zd, R), T = M.trous(Zd, R, 2);
 ok(D.vuKm2 > 0 && D.defileKm2 > 0 && D.horsKm2 > 0 && Math.abs(D.vuKm2 + D.defileKm2 + D.horsKm2 - 4800) < 1e-6, "trois Kredo-M1 sur la crête : vu " + Math.round(D.vuKm2) + ", défilé " + Math.round(D.defileKm2) + ", hors de portée " + Math.round(D.horsKm2) + " km²");
 ok(T.liste.length >= 1 && T.liste.every(t => t.centre < N), "plus grandes zones défilées : " + T.liste.length);
 ok(JSON.stringify(X("armes()")) === JSON.stringify(["chenille", "roue", "logistique"]), "mobilité Division : chenillé, roue, logistique (pas de fantassin)");
 // A au sud-ouest, B au nord-est, à 6 km du radar est : près de 100 km de front ; plus rapide et plus défilé pour chaque classe
 const a = cellXY(3, 4), b = cellXY(100, 38), res = {};
 for (const k of ["chenille", "roue", "logistique"]) { let t = performance.now(), max = 0, r; const t0 = performance.now();
  const gen = M.itinerairesEtapes(MV.grapheTerrain(k), a, b, R.cnt, {penalite:20, n, ny, rmax:3});
  while (!(r = gen.next()).done) { const u = performance.now(); max = Math.max(max, u - t); t = u; }
  res[k] = {it:r.value, tot:ms(t0), gel:Math.round(max)}; }
 ok(Object.values(res).every(x => !x.it.manque && x.it.rapide.longueur_km > 100 && x.it.defile.vu_min <= x.it.rapide.vu_min + 1e-9), "itinéraires A → B pour les trois classes : " + Object.entries(res).map(([k, x]) => k + " " + (x.it.rapide.longueur_km || 0).toFixed(0) + " km, " + Math.round(x.it.rapide.temps_min || 0) + " min, vu " + (x.it.rapide.vu_km || 0).toFixed(1) + " → " + (x.it.defile.vu_km || 0).toFixed(1) + " km").join(" ; "));
 ok(Object.values(res).some(x => x.it.rapide.vu_km > 0) && Object.values(res).every(x => x.it.defile.vu_km <= x.it.rapide.vu_km + 1e-9), "le plus rapide passe sous la vue d'un radar ennemi, le plus défilé moins ou autant");
 ok(Object.values(res).every(x => x.gel < 1000), "itinéraires : plus long bloc sans rendre la main " + Math.max(...Object.values(res).map(x => x.gel)) + " ms (< 1 s), total " + Object.values(res).reduce((s, x) => s + x.tot, 0) + " ms");
 // les quatre ponts de la rivière détruits : plus de passage du sud au nord
 const riv = G.rivs.find(r => r.nm === "Rivière de démonstration"), ponts = G.feats.filter(x => x.type === "pont" && X("distTrace")([x.lon, x.lat], riv.g) < 300);
 G.coupures = ponts.map((x, q) => ({ouvrage:x.id, type:"pont", etat:"detruit", lon:x.lon, lat:x.lat, t:q})); X("recalcReseau()");
 const sud = cellXY(60, 4), nord = cellXY(60, 36), it2 = M.itineraires(MV.grapheTerrain("roue"), sud, nord, R.cnt, {penalite:20, n, ny, rmax:3});
 ok(!!it2.manque && /Aucun passage/.test(it2.manque), "ponts de la rivière détruits (" + ponts.length + ") : pas d'itinéraire du sud au nord, expliqué");
 G.coupures = []; X("recalcReseau()");
}

section("démonstration Division, mode Contre-batterie : systèmes longue portée, calcul allégé annoncé");
{
 const B = M.completerBib(null), zp = M.fiche(B, "zoopark"), out = {};
 const pl = M.boucher(M.balayage(Zd, M.site(zp, {orient_deg:180}, "roquette", cellXY(60, 35)), {k:4/3}), Zd.n, Zd.ny);
 for (const id of ["lru", "caesar", "grad"]) { const sy = M.systeme(id), rmin = M.val(sy.portee_min_km), rmax = M.val(sy.portee_max_km), cp = M.cibleProjectile(zp, sy.projectile);
  const plp = cp.id === "roquette" ? pl : M.boucher(M.balayage(Zd, M.site(zp, {orient_deg:180}, cp.id, cellXY(60, 35)), {k:4/3}), Zd.n, Zd.ny);
  let t = performance.now(), max = 0, r; const t0 = performance.now();
  const gen = M.contreBatterieEtapes(Zd, [{pl:plp}], {v0:M.v0Equivalente(rmax), angle:sy.angle, portee_min_m:rmin*1000, portee_max_m:rmax*1000, visee:{type:"point", fi:120, fj:2}, duree_min_s:3, tir:Zd.tir});
  while (!(r = gen.next()).done) { const u = performance.now(); max = Math.max(max, u - t); t = u; }
  out[id] = {r:r.value, tot:ms(t0), gel:Math.round(max)}; }
 const k = x => x.r.km2, sum = x => k(x).sans + k(x).non + k(x).peu + k(x).vu + k(x).hors;
 ok(Object.values(out).every(x => Math.abs(sum(x) - 4800) < 1e-6 && x.r.pas === 1), "LRU, CAESAR, BM-21 : toute la zone évaluée maille par maille (" + Object.entries(out).map(([id, x]) => id + " " + x.r.evaluees + " positions, " + x.tot + " ms").join(" ; ") + ")");
 ok(k(out.lru).hors < k(out.grad).hors && k(out.grad).hors > 0, "portée : objectif hors de portée sur " + Math.round(k(out.lru).hors) + " km² (LRU, 70 km) contre " + Math.round(k(out.grad).hors) + " km² (BM-21, 20 km)");
 ok(Object.values(out).every(x => x.r.tops.length >= 3) && out.lru.r.tops[0].classe === M.CB.NON, "meilleures positions trouvées, LRU : la première non repérable");
 ok(Object.values(out).every(x => x.gel < 1000), "plus long bloc sans rendre la main : " + Math.max(...Object.values(out).map(x => x.gel)) + " ms (< 1 s)");
 // réseau ennemi dense (25 radars) : charge au-delà du budget, une maille sur « pas » (annoncé par la page : « calcul allégé »)
 const sy = M.systeme("lru"), radars = Array.from({length:25}, () => ({pl}));
 const r25 = M.contreBatterie(Zd, radars, {v0:M.v0Equivalente(70), angle:"bas", portee_min_m:15000, portee_max_m:70000, visee:{type:"point", fi:120, fj:2}, duree_min_s:3, tir:Zd.tir});
 const sum25 = r25.km2.sans + r25.km2.non + r25.km2.peu + r25.km2.vu + r25.km2.hors;
 ok(r25.pas >= 2 && r25.evaluees < N/3 && Math.abs(sum25 - 4800) < 1e-6, "25 radars : calcul allégé, une maille sur " + r25.pas + " (" + r25.evaluees + " positions), toute la zone classée");
 ok(sy.portee_max_km.fiab === "forte" && /defense\.gouv\.fr/.test(sy.portee_max_km.src), "LRU : portée de source officielle (defense.gouv.fr)");
}

section("export « radars-gtia » : référence à la zone Division, aller-retour");
{
 const ref = MV.refTerrain(G), e = X("ME.empreinteTerrain(G)");   // empreinte : globales P et withDefaultsTerrain du contexte vm
 ok(ref.echelon === "DIV" && ref.nx === 240 && ref.ny === 80 && ref.n === 240 && ref.maille_m === 500 && ref.id === G.id && ref.empreinte === e && ref.empreinte === MV.empreinteTerrain(ctx.demo), "référence : échelon, nx × ny, maille, identifiant, empreinte (= outil Ennemi, = document)");
 const et = M.etatVide(); et.ami.radars.push({id:"r1", type:"giraffe1x", camp:"ami", ll:[4.4, 49.1], orient_deg:0, antenne_m:null, nom:""});
 et.ennemi.radars.push({id:"r2", type:"kredom1", camp:"ennemi", ll:[4.5, 49.1], orient_deg:0, antenne_m:null, nom:"", statut:"suppose", incert_m:5000});
 const pl = M.plancherCompact(new Float32Array(N).fill(Infinity));
 const doc = M.exporter({nom:G.nom, date:"01/12/2026", t:1, bib:M.completerBib(null), reglages:{refraction_k:1.3333, couvert:true, hauteur_foret_m:15, hauteur_bati_m:8}, zone:{type:"terrain", terrain:ref}, mode:"ennemi", cible:"vehicule", et,
  resultats:{ami:{rasters:{plancher_m:M.enc(pl)}}}});
 const back = M.importer(JSON.parse(JSON.stringify(doc)));
 ok(doc.version === 1 && doc.zone.terrain.echelon === "DIV" && doc.zone.terrain.ny === 80 && M.dec(doc.resultats.ami.rasters.plancher_m).length === 240*80, "export : version 1, zone Division (nx, ny), rasters de nx × ny valeurs");
 ok(JSON.stringify(back.etat.zone.terrain) === JSON.stringify(ref) && back.etat.mode === "ennemi" && back.etat.et.ennemi.radars[0].incert_m === 5000 && !back.avert.length, "import : référence Division, mode, radars et incertitude retrouvés");
}

console.log(`${nb} vérifications, ${ko} échec(s)`);
process.exit(ko ? 1 : 0);
