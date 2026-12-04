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

// natures et routes (valeurs BD TOPO observées sur le WFS)
verif(["Ecoulement naturel", "Ecoulement canalisé", "Canal"].every(n => MB.estEcoulement({nature:n})), "écoulements gardés");
verif(["Retenue", "Réservoir-bassin", "Mare", "Marais", "Lagune", "Plan d'eau de gravière", "Retenue-bassin portuaire"].every(n => !MB.estEcoulement({nature:n})), "plans d'eau écartés (liste blanche)");
verif(!MB.estEcoulement({nature:"Ecoulement naturel", persistance:"Intermittent"}), "écoulement intermittent écarté");
verif(MB.estRoute({nature:"Route à 1 chaussée", importance:"5"}) && !MB.estRoute({nature:"Chemin", importance:"6"}) && !MB.estRoute({nature:"Sentier", importance:"5"}) && !MB.estRoute({nature:"Route à 1 chaussée", importance:"4", fictif:true}), "routes : importance 6, sentiers et tronçons fictifs écartés");
verif(MB.polygones([{geometry:{type:"Polygon", coordinates:[[[55.4, -21.1, 3], [55.5, -21.1, 3], [55.5, -21.0, 3], [55.4, -21.1, 3]]]}}])[0][0][0][0] === 55.4, "La Réunion : lon, lat gardés (pas d'inversion), altitude ignorée");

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
verif(vO.v === "non" && vO.motifs.some(m => /marche de 4/.test(m)), "PFM refusé à l'ouest : marche de 4 m (" + vO.motifs.join(" ; ") + ")");
verif(vE.v === "prov", "PFM favorable à l'est, avec seuils provisoires (" + vE.v + ")");
const vS = MB.verdict(sprat, etroits[0], eau), vS2 = MB.verdict(sprat, fEst, eau);
verif(vS.v !== "non", "SPRAT possible au passage de 20 m (" + vS.v + " " + vS.motifs.join(";") + ")");
verif(vS2.v === "non" && vS2.motifs.some(m => /largeur/.test(m)), "SPRAT refusé sur 100 m");
verif(MB.verdict(pfm, fEst, {dh:0, prof:1.5, courant:3.4}).v === "non", "PFM refusé au-delà de 3 m/s");
{ const vC = MB.verdict(pfm, fOuest, {dh:2.5, prof:1.5, courant:1}); verif(!vC.motifs.some(m => /marche/.test(m)) && vC.motifs.some(m => /noyée/.test(m)), "crue de 2,5 m : la marche de 4 m n'est plus un motif, mais la rive basse d'en face est noyée (" + vC.motifs.join(" ; ") + ")"); }
verif(MB.verdict(pmp, fEst, eau).v === "prov", "PMP : favorable, seuils provisoires");
const gue = MB.BIBLIO.find(m => m.id === "gue-roue");
const vg = MB.verdict(gue, fEst, {dh:0, prof:1.5, courant:1});
verif(vg.v !== "non" && vg.controles.some(c => c.cle === "profMax" && c.ok === null && /dépasse/.test(c.lib)), "gué : profondeur supposée jamais motif de refus, mais signalée");

// crue qui noie une rive basse sur 30 m : refus « rive noyée »
const fBas = F.find(f => (f.ax[0] + f.bx[0]) / 2 > 2600);
verif(MB.verdict(pfm, fBas, {dh:3, prof:1.5, courant:1}).motifs.some(m => /noyée/.test(m)), "crue de 3 m sur rive basse : rive noyée, refus");
const vc = MB.verdict(pfm, fBas, {dh:0.5, prof:1.5, courant:1});
verif(vc.largeur > fBas.largeur, "crue de 0,5 m : la largeur augmente (" + fBas.largeur + " → " + vc.largeur + " m)");

// îles : bras de 300 m avec une île de 100 m au milieu
{ const b2 = [-0.50, 47.40, -0.48, 47.41], P2 = MB.proj(b2);
  const riv = [[0, 300], [P2.w, 300], [P2.w, 600], [0, 600], [0, 300]].map(([x, y]) => P2.ll(x, y));
  const ile = [[300, 400], [1200, 400], [1200, 500], [300, 500], [300, 400]].map(([x, y]) => P2.ll(x, y));
  const M2 = MB.masque(b2, MB.polygones([{geometry:{type:"Polygon", coordinates:[riv, ile]}}]), 5), F3 = MB.franchissements(M2, {pas:50});
  const surIle = F3.filter(f => f.ile.a || f.ile.b), libres = F3.filter(f => !f.ile.a && !f.ile.b);
  verif(surIle.length > 10 && surIle.filter(f => Math.abs(f.largeur - 100) <= 2).length >= 0.8 * surIle.length, "îles : traversées qui aboutissent sur l'île marquées (" + surIle.length + ")");
  verif(libres.length > 5 && libres.every(f => Math.abs(f.largeur - 300) <= 3), "hors île : 300 m de rive à rive, sans marque");
  // largeur exacte, quel que soit le calage de la grille : rivière de 22 m
  const ws = [0, 1.3, 2.6, 3.9].map(dec => { const r = [[0, 300 + dec], [P2.w, 300 + dec], [P2.w, 322 + dec], [0, 322 + dec], [0, 300 + dec]].map(([x, y]) => P2.ll(x, y));
   return MB.franchissements(MB.masque(b2, MB.polygones([{geometry:{type:"Polygon", coordinates:[r]}}]), 5), {pas:50}).map(f => f.largeur); }).flat();
  verif(ws.length && ws.every(L => Math.abs(L - 22) <= 1), "largeur exacte (rivière de 22 m, grille décalée) : " + [...new Set(ws)].join(", ") + " m");
}
// banc de sable sous un point « eau » : niveau non relevé
{ const fb = JSON.parse(JSON.stringify(F.slice(0, 1)))[0];
  const ptsB = MB.pointsProfil([fb], M).map(p => Object.assign(p, {z:p.t === "eau" && p.cote === "a" ? 21.2 : z(p.ll)}));
  MB.mesurer([fb], ptsB, routes, M);
  verif(fb.zEau === 20, "banc de sable à 1,2 m sous un point eau : niveau gardé à 20 m (" + fb.zEau + ")"); }

// cadre orienté
{ const c = {centre:[-0.43, 47.42], L:10000, H:4000, az:30};
  const k = MB.coinsCadre(c), Pc = MB.proj(MB.bboxCadre(c));
  const cote = (a, b) => { const kx = 111320 * Math.cos(47.42 * Math.PI / 180); return Math.hypot((b[0] - a[0]) * kx, (b[1] - a[1]) * 110540); };
  verif(Math.abs(cote(k[0], k[1]) - 10000) < 30 && Math.abs(cote(k[1], k[2]) - 4000) < 30, "cadre orienté : côtés de 10 et 4 km");
  verif(MB.dansCadre(c, -0.43, 47.42) && !MB.dansCadre(c, k[0][0] - 0.01, k[0][1]), "point dans / hors du cadre");
  verif(Pc.w > 10000 && Pc.h > 4000, "emprise englobante plus grande que le cadre tourné");
  const u = MB.local(c, ...MB.depuisLocal(c, 1234, -567)); verif(Math.abs(u[0] - 1234) < 0.5 && Math.abs(u[1] + 567) < 0.5, "repère local aller-retour");
  verif(MB.controleCadre({centre:[-0.4, 47.4], L:30000, H:15000, az:45}) !== null && MB.controleCadre({centre:[-0.4, 47.4], L:30000, H:15000, az:0}) === null && MB.controleCadre({centre:[-0.4, 47.4], L:40000, H:5000, az:0}) !== null, "taille et emprise du cadre contrôlées"); }

// sans route : accès refusé
const F2 = MB.franchissements(M, {pas:50}); MB.mesurer(F2, MB.pointsProfil(F2, M).map(p => Object.assign(p, {z:z(p.ll)})), [], M);
verif(MB.verdict(pfm, F2[0], eau).motifs.some(m => /route à plus de 2 km/.test(m)), "pas de route : motif « route à plus de 2 km »");

// classement, courant, export / import
const cl = MB.classer(F, pfm, eau);
verif(cl[0].r.v !== "non" && cl[cl.length - 1].r.v === "non", "classement : favorables d'abord");
verif(MB.courantEstime(500, 100, 2) === 3.75, "courant estimé Q / (L × h) × 1,5 (facteur de planification)");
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
