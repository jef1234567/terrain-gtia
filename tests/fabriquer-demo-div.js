/* Fabrique terrain-div-demo.json : démonstration de l'échelon Division (contrat terrain-gtia v4, 120 × 40 km, maille 500 m, 240 × 80 mailles).
     node tests/fabriquer-demo-div.js            # écrit terrain-div-demo.json (≈ 10 s, Chromium)
     node tests/fabriquer-demo-div.js --verifier # vérifie seulement que terrain-div-demo.json est à jour (code 1 sinon)

   Terrain ENTIÈREMENT SYNTHÉTIQUE (aucune donnée réelle, noms inventés), posé en Champagne pour avoir un fond de carte :
   les objets ne correspondent pas au terrain réel du fond. Il est fabriqué, et non écrit à la main, par le chemin réel de l'analyse Division :
   objets OpenStreetMap synthétiques au format Overpass (« out geom ») du profil structurant, relief synthétique, puis faitsZoneEtapes
   (donnees-osm.js : pentes, rastérisation sur canevas, obstacles), nouvelleZone, buildNetwork, computeEtapes et documentTerrain
   (moteur-terrain.js), dans Chromium (la rastérisation demande un canevas).

   Contenu (x de 0 à 120 km d'ouest en est, y de 0 à 40 km du sud au nord) :
   - relief : plaine de 110 à 140 m, plateau nord plus haut de 35 m (talus au nord de la rivière), LIGNE DE HAUTEURS ouest-est vers y = 32 km
     (crête à environ +260 m, flancs jusqu'à 15 % environ), avec un col vers x = 57 km ;
   - GRANDE COUPURE HUMIDE : « Rivière de démonstration », ouest-est, sinueuse (y = 15 ± 2,5 km), 120 m de large et 4 m de profondeur
     (étiquettes OSM), dessinée aussi en surface (largeur mesurée) ; QUATRE PONTS routiers (N1, N2 à Ville-Centre, A2, D1) et un pont ferroviaire ;
     un affluent nord-sud (x = 70 km, 20 m, 0,8 m : guéable par le chenillé et la roue, pas par la logistique) ; un grand plan d'eau (≈ 7 × 2,5 km) ;
   - DEUX MASSIFS FORESTIERS : forêt de l'Ouest sur la ligne de hauteurs (chemin fermé) et forêt de l'Est au sud-est (relation multipolygone) ;
   - TROIS VILLES : Ville-Ouest (nord-ouest), Ville-Centre (à cheval sur la rivière, avec une zone industrielle), Ville-Est (nord-est) ;
   - RÉSEAU : autoroute A1 ouest-est au sud de la rivière, autoroute A2 vers le nord depuis l'échangeur central, échangeurs (bretelles et nœuds
     motorway_junction), routes principales N1, N2 (par le col), N3 (ouest-est au nord), routes secondaires D1 et D2, voie ferrée ouest-est
     au nord de la rivière et embranchement nord-sud ; passages dénivelés au-dessus de l'autoroute et viaducs au-dessus de la voie ferrée ;
   - FAITS COMPLÉMENTAIRES DE L'ÉCHELON DIVISION (objets du profil structurant, faits.objets_div) : littoral au nord-est (trait de côte, mer
     d'environ 20 km², delta à trois bras d'un fleuve côtier, marais du delta, lagune, port), gares de Ville-Ouest, Ville-Centre et Ville-Est,
     triage de quatre voies près de la bifurcation, deux aérodromes (piste revêtue de 2,5 km, piste en herbe de 0,9 km), barrage et retenue
     sur l'affluent, seuil sur la rivière, digue à Ville-Centre, lignes électriques de 400 kV et 225 kV, localités (nœuds place=*), un village
     au col, un gué sur l'affluent. */
"use strict";
const fs = require("fs"), path = require("path");
const ROOT = path.resolve(__dirname, "..");
const CIBLE = path.join(ROOT, "terrain-div-demo.json");
const CENTRE = {lng:4.45, lat:48.95};   // centre de la zone (Champagne) ; emprise = bboxDivision(CENTRE)
const DIMS = {n:240, ny:80, cell:500, S:+process.env.DIV_S || 4};   // DIV_S : essai d'un autre sur-échantillonnage (mesure, voir CADRAGE.md)
const META = {id:"demo-div", t:Date.UTC(2026, 11, 1), nom:"Démonstration Division (terrain synthétique)", date:"01/12/2026", echelon:"DIV", profil_osm:"structurant"};

// cours de la rivière principale : y (km) en fonction de x (km)
const yr = x => 15 + 2.5*Math.sin(2*Math.PI*x/40);
/* Relief synthétique, en source JavaScript : évalué tel quel dans Chromium (fabrication) et en Node (tests).
   (b) => (lon, lat) => altitude en m. */
const RELIEF_SRC = `(function(b){
 const yr = x => 15 + 2.5*Math.sin(2*Math.PI*x/40);
 return (lon, lat) => {
  const x = (lon - b.w)/(b.e - b.w)*120, y = (lat - b.s)/(b.n - b.s)*40;
  let z = 110 + 15*Math.sin(x/17) + 10*Math.cos(y/7);
  const dv = y - yr(x);
  z += -20*Math.exp(-(dv/1.5)*(dv/1.5));                       // vallée
  z += 35/(1 + Math.exp(-(dv - 1.2)/0.25));                    // talus nord : plateau plus haut de 35 m
  const col = 1 - 0.85*Math.exp(-((x - 57)/3.5)*((x - 57)/3.5)); // col de la ligne de hauteurs
  const yc = 32 + 1.5*Math.sin(x/13), dc = (y - yc)/1.3;
  z += 260*col*Math.exp(-dc*dc);                                // ligne de hauteurs
  // littoral au nord-est : le terrain descend vers la mer sur 4 km (sd > 0 : côté mer du trait de côte de démonstration)
  const sd = (x - 122)*0.59 + (y - 33)*0.807, w = Math.max(0, Math.min(1, -sd/4));
  return w*z + (1 - w)*(sd > 0 ? -3 : 1);
 };
})`;

/* ---------- objets OpenStreetMap synthétiques (format Overpass « out geom ») ---------- */
function osmDemo(b){
 const yr = x => 15 + 2.5*Math.sin(2*Math.PI*x/40);   // (recopié : la fonction est aussi évaluée seule dans Chromium)
 const xa = y => 70 + 0.4*Math.sin(y/2);                // cours de l'affluent : x (km) en fonction de y (km)
 const lon = x => +(b.w + x/120*(b.e - b.w)).toFixed(7), lat = y => +(b.s + y/40*(b.n - b.s)).toFixed(7);
 const P = ([x, y]) => ({lat:lat(y), lon:lon(x)});
 let nid = 1000000, wid = 2000000, rid = 3000000;
 const hubs = new Map(), els = [];
 const hub = h => { if (!hubs.has(h)) hubs.set(h, nid++); return hubs.get(h); };
 const way = (tags, pts, ids) => { const w = {type:"way", id:wid++, tags, nodes:ids || pts.map(() => nid++), geometry:pts.map(P)}; els.push(w); return w; };
 const fermer = pts => pts.concat([pts[0]]);
 const cercle = (cx, cy, r, k) => Array.from({length:k}, (_, i) => [cx + r*Math.cos(2*Math.PI*i/k), cy + r*Math.sin(2*Math.PI*i/k)]);
 const surface = (tags, pts) => { const ids = pts.map(() => nid++); ids.push(ids[0]); return way(tags, fermer(pts), ids); };

 /* Voie (route ou fer) : points [x, y] (nœud propre), {h, p} (nœud partagé : carrefour, échangeur) ou {pont, p} (pont centré sur p, 300 m,
    dans l'axe de la voie). La voie est coupée en tronçons : avant le pont, le pont (bridge=yes), après ; tronçons densifiés tous les 400 m. */
 function voie(tags, spec){
  const pts = []; // {p, id, pont?}
  spec.forEach((s, q) => {
   if (Array.isArray(s)) pts.push({p:s, id:nid++});
   else if (s.h) pts.push({p:s.p, id:hub(s.h)});
   else {
    const a = spec[q-1], c = spec[q+1], pa = Array.isArray(a) ? a : a.p, pc = Array.isArray(c) ? c : c.p;
    const dx = pc[0] - pa[0], dy = pc[1] - pa[1], l = Math.hypot(dx, dy), ux = dx/l*0.15, uy = dy/l*0.15;
    pts.push({p:[s.p[0] - ux, s.p[1] - uy], id:nid++, debut:s.pont}, {p:[s.p[0] + ux, s.p[1] + uy], id:nid++, fin:1});
   }
  });
  let cur = [pts[0]];
  const sortir = (extra) => { if (cur.length > 1) { const d = densifier(cur); way(Object.assign({}, tags, extra || {}), d.map(x => x.p), d.map(x => x.id)); } };
  for (let q = 1; q < pts.length; q++) {
   const x = pts[q];
   if (x.debut) { cur.push(x); sortir(); cur = [x, pts[q+1]]; sortir({bridge:"yes", "bridge:name":x.debut}); cur = [pts[q+1]]; q++; }
   else cur.push(x);
  }
  sortir();
 }
 function densifier(l){
  const r = [l[0]];
  for (let q = 1; q < l.length; q++) { const a = l[q-1].p, c = l[q].p, k = Math.ceil(Math.hypot(c[0] - a[0], c[1] - a[1])/0.4);
   for (let s = 1; s < k; s++) r.push({p:[a[0] + (c[0] - a[0])*s/k, a[1] + (c[1] - a[1])*s/k], id:nid++});
   r.push(l[q]); }
  return r;
 }

 // grande coupure humide : ligne + surface (rives à ±60 m)
 const xs = Array.from({length:241}, (_, i) => i*0.5), nrm = x => { const d = 2.5*2*Math.PI/40*Math.cos(2*Math.PI*x/40), l = Math.hypot(1, d); return [-d/l, 1/l]; };
 way({waterway:"river", name:"Rivière de démonstration", width:"120", depth:"4"}, xs.map(x => [x, yr(x)]));
 const rive = s => xs.map(x => { const [nx, ny] = nrm(x); return [x + s*0.06*nx, yr(x) + s*0.06*ny]; });
 surface({natural:"water", water:"river", name:"Rivière de démonstration"}, rive(1).concat(rive(-1).reverse()));
 // affluent (largeur et profondeur renseignées : guéable par le chenillé et la roue, pas par la logistique)
 // (il s'arrête sur la rive nord de la rivière principale : prolongé jusqu'à son axe, sa largeur mesurée prendrait celle de la rivière, voir CADRAGE.md)
 way({waterway:"river", name:"Affluent de démonstration", width:"20", depth:"0.8"}, Array.from({length:38}, (_, i) => { const y = 31 - i*(31 - yr(70) - 0.07)/37; return [xa(y), y]; }));
 // grand plan d'eau
 surface({natural:"water", name:"Lac de démonstration"}, [[90, 18.2], [94, 17.9], [97.2, 18.8], [96.8, 20.4], [93, 20.6], [90.3, 19.8]]);
 // massifs forestiers : l'un en chemin fermé, l'autre en relation multipolygone (deux chemins extérieurs)
 surface({landuse:"forest", name:"Forêt de l'Ouest"}, [[24, 27.5], [33, 26.5], [43, 28.5], [44, 35], [36, 37.5], [26, 36]]);
 { const a = [[86, 0.8], [93, 0.4], [100, 0.5], [104, 4]], c = [[104, 4], [101, 7], [95, 7.2], [90, 7], [85, 4], [86, 0.8]];
   const ida = a.map(() => nid++), idc = c.map(() => nid++); idc[0] = ida[ida.length - 1]; idc[idc.length - 1] = ida[0];
   els.push({type:"relation", id:rid++, tags:{type:"multipolygon", natural:"wood", name:"Forêt de l'Est"}, members:[
    {type:"way", ref:wid++, role:"outer", geometry:a.map(P)}, {type:"way", ref:wid++, role:"outer", geometry:c.map(P)}]}); }
 // villes
 surface({landuse:"residential", name:"Ville-Ouest"}, cercle(15, 26, 2.2, 24));
 surface({landuse:"residential", name:"Ville-Centre"}, cercle(55, 16.8, 2.5, 28));
 surface({landuse:"industrial", name:"Zone industrielle de Ville-Centre"}, cercle(60.5, 14.2, 1.2, 16));
 surface({landuse:"residential", name:"Ville-Est"}, cercle(100, 26, 2, 24));

 // réseau routier
 const A = (ref, nom) => ({highway:"motorway", ref, name:nom}), R = (hw, ref) => ({highway:hw, ref});
 voie(A("A1", "Autoroute A1 (démonstration)"), [[0, 8], {h:"A1_P1", p:[16.8, 8]}, {pont:"Viaduc de l'A1 sur la voie ferrée", p:[35, 8]}, {h:"A1_P2", p:[53.8, 8]},
  {h:"JA", p:[82, 8]}, {h:"A1_S1", p:[106.8, 8]}, [120, 8]]);
 voie(A("A2", "Autoroute A2 (démonstration)"), [{h:"JA", p:[82, 8]}, {pont:"Pont de l'A2", p:[82, yr(82)]}, {pont:"Viaduc de l'A2 sur la voie ferrée", p:[82, 21]},
  {h:"A2_P3", p:[82, 24.2]}, [82, 40]]);
 for (const [m, r] of [["A1_P1", "P1_A1"], ["A1_P2", "P2_A1"], ["A1_S1", "S1_A1"], ["A2_P3", "P3_A2"]]) {
  const pm = {A1_P1:[16.8, 8], A1_P2:[53.8, 8], A1_S1:[106.8, 8], A2_P3:[82, 24.2]}[m], pr = {P1_A1:[18, 9.2], P2_A1:[55, 9.2], S1_A1:[108, 9.2], P3_A2:[83.2, 25.44]}[r];
  voie({highway:"motorway_link"}, [{h:m, p:pm}, {h:r, p:pr}]);
 }
 let sortie = 1;
 for (const h of ["A1_P1", "A1_P2", "JA", "A1_S1", "A2_P3"]) {
  const p = {A1_P1:[16.8, 8], A1_P2:[53.8, 8], JA:[82, 8], A1_S1:[106.8, 8], A2_P3:[82, 24.2]}[h];
  els.push({type:"node", id:hub(h), lat:lat(p[1]), lon:lon(p[0]), tags:{highway:"motorway_junction", ref:String(sortie++), name:h === "JA" ? "Échangeur central" : ""}});
 }
 voie(R("primary", "N1"), [[18, 0], {h:"X_P1_S2", p:[18, 3]}, {pont:"Passage de la N1 sur l'A1", p:[18, 8]}, {h:"P1_A1", p:[18, 9.2]},
  {pont:"Pont de la N1", p:[18, yr(18)]}, {h:"VO", p:[15, 26]}, [15, 40]]);
 voie(R("primary", "N2"), [[55, 0], {h:"X_P2_S2", p:[55, 3]}, {pont:"Passage de la N2 sur l'A1", p:[55, 8]}, {h:"P2_A1", p:[55, 9.2]},
  {pont:"Pont de Ville-Centre", p:[55, yr(55)]}, {h:"X_P2_P3", p:[55, 24.5]}, [57, 32], [55, 40]]);
 voie(R("primary", "N3"), [[0, 26], {h:"VO", p:[15, 26]}, [40, 24], {h:"X_P2_P3", p:[55, 24.5]}, {pont:"Pont de la N3 sur l'affluent", p:[xa(25), 25]},
  {pont:"Passage de la N3 sur l'A2", p:[82, 25.4]}, {h:"P3_A2", p:[83.2, 25.44]}, {h:"VE", p:[100, 26]}, [120, 26]]);
 voie(R("secondary", "D1"), [[108, 0], {h:"X_S1_S2", p:[108, 3]}, {pont:"Passage de la D1 sur l'A1", p:[108, 8]}, {h:"S1_A1", p:[108, 9.2]},
  {pont:"Pont de la D1", p:[108, yr(108)]}, [105, 22], {h:"VE", p:[100, 26]}, [104, 33], [108, 40]]);
 voie(R("secondary", "D2"), [[0, 3], {h:"X_P1_S2", p:[18, 3]}, {h:"X_P2_S2", p:[55, 3]}, [85, 3], {h:"X_S1_S2", p:[108, 3]}, [120, 3]]);
 // voie ferrée
 const F = {railway:"rail", name:"Voie ferrée de démonstration"};
 voie(F, [[35, 0], {pont:"Pont ferroviaire", p:[35, yr(35)]}, {h:"RJ", p:[35, 21]}]);
 voie(F, [[0, 21], {h:"RJ", p:[35, 21]}, {pont:"Pont ferroviaire sur l'affluent", p:[xa(21), 21]}, [120, 21]]);

 /* ---------- faits complémentaires de l'échelon Division (objets_div) ---------- */
 const noeud = (tags, p) => els.push({type:"node", id:nid++, lat:lat(p[1]), lon:lon(p[0]), tags});
 // gares et triage (voies service=yard, sans nœud commun avec la ligne)
 noeud({railway:"station", name:"Gare de Ville-Ouest"}, [15, 21]); noeud({railway:"station", name:"Gare de Ville-Centre"}, [55, 21]); noeud({railway:"station", name:"Gare de Ville-Est"}, [100, 21]);
 for (let k = 0; k < 4; k++) way({railway:"rail", service:"yard", name:"Triage de la bifurcation"}, [[36.4, 20.72 - 0.06*k], [39.2, 20.72 - 0.06*k]]);
 // aérodromes : piste revêtue de 2,5 km, piste en herbe de 0,9 km
 surface({aeroway:"aerodrome", name:"Aérodrome de démonstration", "aerodrome:type":"public"}, [[40.6, 9.6], [44.4, 9.6], [44.4, 11.4], [40.6, 11.4]]);
 way({aeroway:"runway", ref:"05/23", surface:"asphalt", width:"45"}, [[41.2, 10.2], [43.6, 10.8]]);
 surface({aeroway:"aerodrome", name:"Aérodrome du plateau"}, [[64.3, 28.2], [65.7, 28.2], [65.7, 28.9], [64.3, 28.9]]);
 way({aeroway:"runway", ref:"09/27", surface:"grass"}, [[64.55, 28.55], [65.45, 28.55]]);
 // barrage et retenue sur l'affluent, seuil sur la rivière, digue de Ville-Centre
 surface({natural:"water", water:"reservoir", name:"Retenue de démonstration"}, [[69.4, 28.05], [71.3, 28.05], [71.4, 29.4], [71, 30.5], [69.9, 30.5], [69.4, 29.3]]);
 way({waterway:"dam", name:"Barrage de démonstration", height:"25"}, [[69.3, 28], [71.4, 28]]);
 way({waterway:"weir", name:"Seuil de démonstration"}, [[45, yr(45) - 0.12], [45, yr(45) + 0.12]]);
 way({man_made:"dyke", name:"Digue de Ville-Centre"}, Array.from({length:17}, (_, i) => { const x = 51 + i*0.5; return [x, yr(x) - 0.3]; }));
 // lignes électriques (60 kV et plus : seules prises par le profil structurant)
 way({power:"line", voltage:"400000", name:"Ligne 400 kV de démonstration"}, Array.from({length:31}, (_, i) => [i*4, 12 + i*0.6]));
 way({power:"line", voltage:"225000;63000", ref:"225 kV démonstration"}, Array.from({length:21}, (_, i) => [55 + i*0.25, i*2]));
 // localités (nœuds place=*) et un village au col
 noeud({place:"city", name:"Ville-Centre", population:"60000"}, [55, 16.8]); noeud({place:"town", name:"Ville-Ouest", population:"25000"}, [15, 26]);
 noeud({place:"town", name:"Ville-Est", population:"18000"}, [100, 26]); noeud({place:"village", name:"Village-du-Col"}, [55.6, 35.6]);
 surface({landuse:"residential", name:"Village-du-Col"}, cercle(55.6, 35.6, 0.7, 16));
 noeud({place:"village", name:"Port-Est"}, [118.4, 33.4]); surface({landuse:"residential"}, cercle(118.4, 33.4, 0.6, 14));
 // gué sur l'affluent
 noeud({ford:"yes", name:"Gué de démonstration"}, [xa(22.6), 22.6]);
 // littoral au nord-est : trait de côte (terre à gauche, mer à droite), delta à trois bras d'un fleuve côtier, marais, lagune, port
 way({natural:"coastline"}, Array.from({length:14}, (_, i) => { const t = i/13; return [122 - 13*t, 33 + 9.5*t]; }));
 way({waterway:"river", name:"Fleuve côtier de démonstration", width:"40", depth:"2"}, [[109.6, 33.6], [110.8, 34.6], [112, 35.6], [112.9, 36.6]]);
 for (const [nb, fin] of [["bras nord", [113.25, 39.6]], ["bras central", [114.6, 38.6]], ["bras sud", [115.8, 37.65]]])
  way({waterway:"river", name:"Fleuve côtier de démonstration", width:"25", depth:"1.5"}, [[112.9, 36.6], [(112.9 + fin[0])/2 + (nb === "bras central" ? 0 : 0.2), (36.6 + fin[1])/2], fin]);
 surface({natural:"wetland", wetland:"marsh", name:"Marais du delta"}, [[112.4, 36.3], [113.6, 36.0], [115.6, 36.9], [116.3, 37.2], [114.4, 38.6], [113.0, 39.5], [112.3, 38.4]]);
 surface({natural:"wetland", wetland:"reedbed"}, [[110.5, 34.9], [111.5, 34.7], [111.8, 35.4], [110.9, 35.6]]);
 surface({natural:"water", water:"lagoon", name:"Lagune de démonstration"}, [[116.2, 34.7], [118.0, 34.9], [118.0, 35.6], [116.6, 35.5]]);
 surface({landuse:"port", name:"Port de démonstration"}, [[118.8, 33.9], [119.8, 33.9], [119.8, 34.4], [118.8, 34.4]]);
 noeud({harbour:"yes", name:"Port de démonstration"}, [119.4, 34.5]);
 return els;
}

/* ---------- fabrication dans Chromium ---------- */
async function fabriquer(){
 const H = require("./helpers");
 const {server, base} = await H.serveur(), nav = await H.navigateur();
 try {
  const page = await (await nav.newContext()).newPage();
  const erreurs = []; page.on("pageerror", e => erreurs.push(e.message));
  await page.route("**/__banc-div.html", r => r.fulfill({status:200, contentType:"text/html; charset=utf-8",
   body:'<!doctype html><meta charset="utf-8"><script>var G = null, P = null;</script><script src="moteur-terrain.js"></script><script src="donnees-osm.js"></script>'}));
  await page.goto(base + "__banc-div.html");
  const doc = await page.evaluate(({CENTRE, DIMS, META, RELIEF_SRC, osmSrc}) => {
   const b = bboxDivision(CENTRE), elev = eval(RELIEF_SRC)(b), els = eval("(" + osmSrc + ")")(b);
   const f = finir(faitsZoneEtapes(els, elev, b, DIMS));
   nouvelleZone(b, f, META);
   P = withDefaultsTerrain({}, "DIV");
   buildNetwork(); finir(computeEtapes()); finirTerrain();
   return JSON.stringify(documentTerrain());
  }, {CENTRE, DIMS, META, RELIEF_SRC, osmSrc:osmDemo.toString().replace(/^function osmDemo/, "function")});
  if (erreurs.length) throw new Error("erreurs dans la page : " + erreurs.join(" ; "));
  return doc;
 } finally { await nav.close(); server.close(); }
}

module.exports = {CENTRE, DIMS, META, RELIEF_SRC, osmDemo, yr, CIBLE};
if (require.main === module) {
 fabriquer().then(doc => {
  if (process.argv.includes("--verifier")) {
   const ok = fs.existsSync(CIBLE) && fs.readFileSync(CIBLE, "utf8") === doc;
   console.log(ok ? "terrain-div-demo.json à jour" : "terrain-div-demo.json différent de ce que produit tests/fabriquer-demo-div.js");
   process.exit(ok ? 0 : 1);
  }
  fs.writeFileSync(CIBLE, doc);
  console.log("terrain-div-demo.json écrit (" + Math.round(doc.length/1024) + " Ko, contrat v4, échelon Division)");
 }).catch(e => { console.error(e); process.exit(1); });
}
