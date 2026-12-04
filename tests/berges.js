/* Tests de calcul de l'outil Berges (moteur-berges.js), en Node pur : node tests/berges.js
   Rivière synthétique orientée ouest-est : 100 m de large, rétrécie à 20 m sur 300 m ; rive nord haute (4 m) à l'ouest, basse ailleurs. */
"use strict";
const MB = require("../moteur-berges.js");
let ok = 0, ko = 0;
const verif = (c, msg) => { if (c) { ok++; if (process.env.VERBEUX) console.log("  ok  " + msg); } else { ko++; console.log("ÉCHEC " + msg); } };

const bbox = [-0.50, 47.40, -0.46, 47.42];   // ≈ 3 km × 2,2 km
const P = MB.proj(bbox);
// rivière : bande y ∈ [1050, 1150] m, sauf x ∈ [2000, 2300] où y ∈ [1090, 1110]
const ring = [[0, 1050], [2000, 1050], [2000, 1090], [2300, 1090], [2300, 1050], [P.w, 1050], [P.w, 1150], [2300, 1150], [2300, 1110], [2000, 1110], [2000, 1150], [0, 1150], [0, 1050]]
 .map(([x, y]) => P.ll(x, y));
const feats = [{type:"Feature", properties:{nature:"Ecoulement naturel"}, geometry:{type:"Polygon", coordinates:[ring]}},
 {type:"Feature", properties:{nature:"Plan d'eau de gravière"}, geometry:{type:"Polygon", coordinates:[[P.ll(500, 300), P.ll(600, 300), P.ll(600, 400), P.ll(500, 400), P.ll(500, 300)]]}}];
const polys = MB.polygones(feats.filter(f => MB.estEcoulement(f.properties)));
verif(polys.length === 1, "la gravière est écartée, la rivière gardée");

// service rendant lat, lon : l'ordre est corrigé
const inv = MB.polygones([{geometry:{type:"Polygon", coordinates:[ring.map(c => [c[1], c[0]])]}}]);
verif(Math.abs(inv[0][0][0][0] - ring[0][0]) < 1e-9, "coordonnées lat, lon remises en lon, lat");

const M = MB.masque(bbox, polys, 5);
const F = MB.franchissements(M, {pas:50});
verif(F.length > 20, "franchissements trouvés : " + F.length);
const larges = F.filter(f => { const mx = (f.ax[0] + f.bx[0]) / 2; return mx < 1800 || mx > 2500; });
const etroits = F.filter(f => { const mx = (f.ax[0] + f.bx[0]) / 2; return mx > 2050 && mx < 2250; });
verif(larges.length > 10 && larges.every(f => Math.abs(f.largeur - 100) <= 10), "bras large mesuré à 100 m ± 10 (" + [...new Set(larges.map(f => f.largeur))].join(", ") + ")");
verif(etroits.length >= 2 && etroits.every(f => Math.abs(f.largeur - 20) <= 6), "passage étroit mesuré à 20 m ± 6 (" + etroits.map(f => f.largeur).join(", ") + ")");
verif(F.every(f => f.oblique <= 50), "aucune traversée trop oblique");

// relief : eau à 20 m ; rive nord (y > 1150) à 24 m pour x < 1000, sinon 21 m ; rive sud 20,5 m puis montée douce
const pts = MB.pointsProfil(F, M);
const z = (ll) => { const [x, y] = P.xy(ll[0], ll[1]);
 const etroit = x >= 2000 && x <= 2300, yN = etroit ? 1110 : 1150, yS = etroit ? 1090 : 1050;
 if (y >= yS && y <= yN) return 20;
 if (y > yN) return (x < 1000 && !etroit) ? 24 : 20.2 + (y - yN) * 0.05;
 return 20.2 + (yS - y) * 0.02; };
pts.forEach(p => { p.z = z(p.ll); });
const routes = [[P.ll(0, 1200), P.ll(P.w, 1200)], [P.ll(0, 1000), P.ll(P.w, 1000)]];   // une route le long de chaque rive, à 50 m
MB.mesurer(F, pts, routes, M);
verif(F.every(f => f.donnees), "toutes les mesures ont des données");
verif(F.every(f => f.zEau === 20), "niveau d'eau lu à 20 m");
const fOuest = F.find(f => (f.ax[0] + f.bx[0]) / 2 < 900), fEst = F.find(f => (f.ax[0] + f.bx[0]) / 2 > 2600);
const nordO = fOuest.rives[MB.riveDepart(fOuest, "nord")];
verif(Math.abs(nordO.zBerge - 24) < 0.01, "berge nord ouest à 24 m");
verif(nordO.route != null && nordO.route < 40, "route nord à moins de 40 m du bout du profil (" + nordO.route + ")");

const eau = {dh:0, prof:1.5, courant:1.2};
const pfm = MB.BIBLIO.find(m => m.id === "pfm-pont"), sprat = MB.BIBLIO.find(m => m.id === "sprat"), pmp = MB.BIBLIO.find(m => m.id === "pmp");
const vO = MB.verdict(pfm, fOuest, eau), vE = MB.verdict(pfm, fEst, eau);
verif(vO.v === "non" && vO.motifs.some(m => /berge de 4/.test(m)), "PFM refusé à l'ouest : berge de 4 m (" + vO.motifs.join(" ; ") + ")");
verif(vE.v === "prov", "PFM favorable à l'est, avec seuils provisoires (" + vE.v + ")");
const vS = MB.verdict(sprat, etroits[0], eau), vS2 = MB.verdict(sprat, fEst, eau);
verif(vS.v !== "non", "SPRAT possible au passage de 20 m (" + vS.v + " " + vS.motifs.join(";") + ")");
verif(vS2.v === "non" && vS2.motifs.some(m => /largeur/.test(m)), "SPRAT refusé sur 100 m");
verif(MB.verdict(pfm, fEst, {dh:0, prof:1.5, courant:3.4}).v === "non", "PFM refusé au-delà de 3 m/s");
verif(MB.verdict(pfm, fOuest, {dh:2, prof:1.5, courant:1}).v !== "non", "crue de 2 m : la berge de 4 m redevient franchissable par le PFM");
verif(MB.verdict(pmp, fEst, eau).v === "prov", "PMP : favorable, seuils provisoires");
const gue = MB.BIBLIO.find(m => m.id === "gue-roue");
verif(MB.verdict(gue, fEst, {dh:0, prof:1.5, courant:1}).v === "non", "gué roues refusé à 1,5 m de profondeur supposée");

// sans route : accès refusé
const F2 = MB.franchissements(M, {pas:50}); MB.mesurer(F2, MB.pointsProfil(F2, M).map(p => Object.assign(p, {z:z(p.ll)})), [], M);
verif(MB.verdict(pfm, F2[0], eau).motifs.some(m => /route à plus de 2 km/.test(m)), "pas de route : motif « route à plus de 2 km »");

// classement, courant, export / import
const cl = MB.classer(F, pfm, eau);
verif(cl[0].r.v !== "non" && cl[cl.length - 1].r.v === "non", "classement : favorables d'abord");
verif(MB.courantEstime(500, 100, 2) === 2.5, "courant estimé Q / (L × h)");
const ex = MB.exporter({bbox, F, eau, nom:"test"});
const js = JSON.parse(JSON.stringify(ex));
verif(js.type === "berges-gtia" && js.franchissements.length === F.length, "export berges-gtia");
const im = MB.importer(js);
const same = im.F.every((f, k) => MB.verdict(pfm, f, eau).v === MB.verdict(pfm, F[k], eau).v);
verif(same, "import : mêmes verdicts qu'avant l'export");
let err = null; try { MB.importer({type:"autre"}); } catch(e) { err = e.message; }
verif(/berges-gtia/.test(err || ""), "fichier d'un autre type refusé");
verif(MB.BIBLIO.every(m => Object.values(m.s).every(t => t.prov || t.src)), "chaque seuil a une source ou est marqué provisoire");

console.log((ko ? "ÉCHEC" : "OK") + " – " + ok + " vérifications réussies, " + ko + " en échec");
process.exit(ko ? 1 : 0);
