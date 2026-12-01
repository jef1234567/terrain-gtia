/* Mesure du gel d'interface de l'échelon Division dans Chromium (socle du 01/12/2026) :  node tests/perf-div.js
   Grille de 240 × 80 mailles (120 × 40 km, maille 500 m) et un jeu OpenStreetMap synthétique LOURD, plus dense qu'un vrai réseau structurant :
   quadrillage de routes secondaires tous les MAILLAGE km (défaut 1,5 km) dans les deux sens, nœud tous les 30 m (≈ 210 000 nœuds routiers),
   ponts sur une rivière ouest-est, 2 000 bois et 600 zones bâties polygonaux. Relief de la démonstration Division.
   Mesure, dans la page et par le vrai chemin de l'analyse Division (faitsZoneEtapes, buildNetwork, computeEtapes, documentTerrain) :
   le temps total de chaque étape et le PLUS LONG BLOC sans rendre la main (= gel de l'interface) quand les générateurs passent par enSequences.
   Seuil vérifié : gel < 1 s (exigence du cadrage Division, PC). Ce n'est pas un test de non-régression : il sert à choisir entre séquences et Web Worker.
   Variables : MAILLAGE (km, défaut 1.5), PLAYWRIGHT_MODULE, CHROMIUM (voir tests/README.md). */
"use strict";
const H = require("./helpers"), D = require("./fabriquer-demo-div");
const MAILLAGE = +process.env.MAILLAGE || 1.5;

function osmLourd(b, pasKm){
 const lon = x => b.w + x/120*(b.e - b.w), lat = y => b.s + y/40*(b.n - b.s), P = ([x, y]) => ({lat:lat(y), lon:lon(x)});
 const yr = x => 15 + 2.5*Math.sin(2*Math.PI*x/40);
 let nid = 1, wid = 1; const els = [], hubs = new Map(), hub = k => { if (!hubs.has(k)) hubs.set(k, nid++); return hubs.get(k); };
 const ligne = (tags, a, c, ka, kc) => { const l = Math.hypot(c[0] - a[0], c[1] - a[1]), k = Math.max(1, Math.ceil(l/0.03)), pts = [], ids = [];
  for (let s = 0; s <= k; s++) { pts.push([a[0] + (c[0] - a[0])*s/k, a[1] + (c[1] - a[1])*s/k]); ids.push(s === 0 ? hub(ka) : s === k ? hub(kc) : nid++); }
  els.push({type:"way", id:wid++, tags, nodes:ids, geometry:pts.map(P)}); };
 els.push({type:"way", id:wid++, tags:{waterway:"river", name:"Rivière", width:"120", depth:"4"}, nodes:[], geometry:Array.from({length:241}, (_, i) => P([i/2, yr(i/2)]))});
 // routes nord-sud (avec un pont sur la rivière) et ouest-est, carrefours aux croisements
 for (let x = pasKm/2; x < 120; x += pasKm) {
  const ys = []; for (let y = 0; y <= 40 + 1e-9; y += pasKm) ys.push(Math.min(40, y));
  for (let q = 1; q < ys.length; q++) {
   const y0 = ys[q-1], y1 = ys[q], r = yr(x);
   if (y0 < r && y1 > r) { ligne({highway:"secondary"}, [x, y0], [x, r - 0.15], x + "," + y0, x + ",a"); ligne({highway:"secondary", bridge:"yes"}, [x, r - 0.15], [x, r + 0.15], x + ",a", x + ",b"); ligne({highway:"secondary"}, [x, r + 0.15], [x, y1], x + ",b", x + "," + y1); }
   else ligne({highway:"secondary"}, [x, y0], [x, y1], x + "," + y0, x + "," + y1);
  }
 }
 for (let y = 0; y <= 40 + 1e-9; y += pasKm) { const xs = []; for (let x = pasKm/2; x < 120; x += pasKm) xs.push(x);
  for (let q = 1; q < xs.length; q++) { const yy = Math.min(40, y); if (Math.abs(yy - yr(xs[q])) < 0.4 || Math.abs(yy - yr(xs[q-1])) < 0.4) continue; ligne({highway:"secondary"}, [xs[q-1], yy], [xs[q], yy], xs[q-1] + "," + yy, xs[q] + "," + yy); } }
 // polygones : bois et zones bâties (pseudo-aléatoires, reproductibles)
 let g = 12345; const alea = () => (g = (g*1103515245 + 12345) & 0x7fffffff)/0x7fffffff;
 const poly = (tags, cx, cy, r, k) => { const pts = Array.from({length:k}, (_, i) => [cx + r*(0.7 + 0.3*alea())*Math.cos(2*Math.PI*i/k), cy + r*(0.7 + 0.3*alea())*Math.sin(2*Math.PI*i/k)]); pts.push(pts[0]);
  els.push({type:"way", id:wid++, tags, nodes:pts.map(() => nid++), geometry:pts.map(P)}); };
 for (let q = 0; q < 2000; q++) poly({landuse:"forest"}, alea()*120, alea()*40, 0.2 + alea()*1.2, 60);
 for (let q = 0; q < 600; q++) poly({landuse:"residential"}, alea()*120, alea()*40, 0.2 + alea()*0.8, 40);
 return els;
}

(async () => {
 const {server, base} = await H.serveur(), nav = await H.navigateur();
 try {
  const page = await (await nav.newContext()).newPage();
  const err = []; page.on("pageerror", e => err.push(e.message));
  await page.route("**/__banc-perf-div.html", r => r.fulfill({status:200, contentType:"text/html; charset=utf-8",
   body:'<!doctype html><meta charset="utf-8"><script>var G = null, P = null;</script><script src="moteur-terrain.js"></script><script src="donnees-osm.js"></script>'}));
  await page.goto(base + "__banc-perf-div.html");
  const r = await page.evaluate(async ({CENTRE, DIMS, RELIEF_SRC, src, pas}) => {
   const b = bboxDivision(CENTRE), elev = eval(RELIEF_SRC)(b), els = eval("(" + src + ")")(b, pas);
   const res = {objets:els.length};
   // plus long bloc entre deux « yield » d'un générateur exécuté par enSequences (rend la main toutes les ~40 ms)
   const mesure = async (nom, gen) => { let t = performance.now(), max = 0, lbl = "";
    const g2 = (function*(){ let x; while (!(x = gen.next()).done) { const u = performance.now(); if (u - t > max) { max = u - t; lbl = x.value[0]; } yield x.value; t = performance.now(); } const u = performance.now(); if (u - t > max) { max = u - t; lbl = "(fin)"; } return x.value; })();
    const t0 = performance.now(), v = await enSequences(g2, null); res[nom] = {total_ms:Math.round(performance.now() - t0), gel_ms:Math.round(max), etape:lbl}; return v; };
   const seul = (nom, f) => { const t0 = performance.now(), v = f(); res[nom] = {total_ms:Math.round(performance.now() - t0), gel_ms:Math.round(performance.now() - t0), etape:"d'un trait"}; return v; };
   const f = await mesure("faits", faitsZoneEtapes(els, elev, b, DIMS));
   nouvelleZone(b, f, {nom:"perf", echelon:"DIV", profil_osm:"structurant"}); P = withDefaultsTerrain({}, "DIV");
   seul("reseau", () => buildNetwork());
   res.noeuds_routiers = G.R.lon.length; res.ouvrages = G.feats.length;
   await mesure("calcul", computeEtapes()); finirTerrain();
   const doc = seul("document", () => JSON.stringify(documentTerrain()));
   res.document_ko = Math.round(doc.length/1024);
   await mesure("ouverture", ouvrirTerrainEtapes(JSON.parse(doc)));
   return res;
  }, {CENTRE:D.CENTRE, DIMS:D.DIMS, RELIEF_SRC:D.RELIEF_SRC, src:osmLourd.toString().replace(/^function osmLourd/, "function"), pas:MAILLAGE});
  if (err.length) throw new Error(err.join(" ; "));
  console.log(`Division 240 × 80, jeu lourd (routes tous les ${MAILLAGE} km) : ${r.objets} objets OSM, ${r.noeuds_routiers} nœuds routiers, ${r.ouvrages} ouvrages, document ${r.document_ko} Ko`);
  let pire = 0;
  for (const k of ["faits", "reseau", "calcul", "document", "ouverture"]) { const x = r[k]; pire = Math.max(pire, x.gel_ms); console.log(`  ${k.padEnd(10)} total ${String(x.total_ms).padStart(6)} ms · plus long bloc ${String(x.gel_ms).padStart(5)} ms (${x.etape})`); }
  console.log(pire < 1000 ? `gel maximal ${pire} ms < 1 s : OK` : `gel maximal ${pire} ms ≥ 1 s : TROP LONG`);
  process.exitCode = pire < 1000 ? 0 : 1;
 } finally { await nav.close(); server.close(); }
})().catch(e => { console.error(e); process.exit(1); });
