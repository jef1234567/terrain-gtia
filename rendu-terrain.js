"use strict";
/* Rendu carte de l'outil Terrain (index.html) : couleurs et styles, légende, couches d'analyse, cours d'eau en lignes, rendu lissé.
   Script classique chargé avant le script principal d'index.html : même portée globale. */
/* ---------- qui passe où ---------- */
const QPO_GTIA = [
 {m:15, c:[0,120,50],   t:"Chenillé, roue, logistique et fantassin"},
 {m:11, c:[110,190,30], t:"Chenillé, roue et fantassin"},
 {m:9,  c:[250,205,0],  t:"Chenillé et fantassin"},
 {m:8,  c:[255,110,0],  t:"Fantassin seul"},
 {m:-1, c:[140,120,200],t:"Autre combinaison (voir la maille)"}
];
// échelon Division : trois classes (chenillé 1, roue 2, logistique 4), pas de fantassin
const QPO_DIV = [
 {m:7,  c:[0,120,50],   t:"Chenillé, roue et logistique"},
 {m:3,  c:[110,190,30], t:"Chenillé et roue"},
 {m:1,  c:[250,205,0],  t:"Chenillé seul"},
 {m:-1, c:[140,120,200],t:"Autre combinaison (voir la maille)"}
];
let QPO = QPO_GTIA;
const majQPO = () => { QPO = typeof G !== "undefined" && G && G.echelon === "DIV" ? QPO_DIV : QPO_GTIA; };
// couleurs (COL, ALPHA_GO, ALPHA_PLEIN) et rendu lissé (tailleLisse, adoucir, poids, plusFort, champsDe, contours) : rendu-lisse.js
// (espace de noms RT, partagé avec l'outil Ennemi), repris ici sous leurs noms habituels : rien ne change pour index.html.
const {COL, ALPHA_GO, ALPHA_PLEIN, tailleLisse, adoucir, poids, plusFort, champsDe, contours} = RT;
// couches raster de l'analyse : sous les cours d'eau en lignes, les contours et les routes
const SOUS = () => map.getLayer("rusv") ? "rusv" : "roads-casing";
const rgb = c => `rgb(${c[0]},${c[1]},${c[2]})`;
// vue « vitesse relative » : dégradé lent (rouge NO-GO) → moyen (jaune) → rapide (vert GO)
const colScore = v => v < 0.5 ? [214, 24 + 400*v, 32] : [214 - 428*(v-0.5), 224 - 148*(v-0.5), 32 + 56*(v-0.5)];
const VUE_COURTE = {arme:"GO / SLOW-GO / NO-GO", qpo:"qui passe où", score:"vitesse relative"};

function legend(){
 majQPO();
 const m = $("mode").value, sw = (c, t) => `<span><span class="sw" style="background:${c}"></span>${t}</span>`;
 let h;
 const div = typeof G !== "undefined" && G && G.echelon === "DIV", go = div ? `rgba(${COL.go.join(",")},${ALPHA_GO_DIV/255})` : rgb(COL.go);
 if (m === "arme") h = sw(go, div ? "GO (presque transparent)" : "GO") + sw(rgb(COL.slow), "SLOW-GO") + sw(rgb(COL.no), "NO-GO");
 else if (m === "qpo") h = QPO.map(q => sw(rgb(q.c), q.t)).join("") + `<span>Sans couleur : personne en GO</span>`;
 else h = `<span><span class="sw" style="width:40px;background:linear-gradient(90deg,${rgb(colScore(0))},${rgb(colScore(0.5))},${rgb(colScore(1))})"></span>lent → rapide</span>`;
 $("leg").innerHTML = h + sw(rgb(COL.eau), "Eau");
}

/* ---------- rendu ---------- */
function setImage(id, canvas, opacity, before){
 const b = G.b, coords = [[b.w,b.n],[b.e,b.n],[b.e,b.s],[b.w,b.s]], url = canvas.toDataURL();
 const src = map.getSource(id);
 if (src) src.updateImage({url, coordinates:coords});
 else { map.addSource(id, {type:"image", url, coordinates:coords});
  map.addLayer({id, type:"raster", source:id, paint:{"raster-opacity":opacity, "raster-resampling":"nearest", "raster-fade-duration":0}}, before === "roads-casing" ? SOUS() : before); }
 map.setPaintProperty(id, "raster-resampling", lisse() ? "linear" : "nearest");
}
// canevas de w × h pixels (h = w par défaut : zone carrée) ; zone Division : h = w × ny / nx
function canvasImg(w, h){ h = h || w; const c = document.createElement("canvas"); c.width = w; c.height = h; const g = c.getContext("2d"); return {c, g, im:g.createImageData(w, h)}; }
/* Fond de mobilité à l'échelon Division (zone de 120 km, presque toute en GO) : un aplat vert uniforme n'apprend rien et masque le fond de
   carte. GO (et « tous passent ») y est presque transparent, SLOW-GO et NO-GO restent pleins : l'œil va aux zones difficiles. GTIA inchangé. */
const ALPHA_GO_DIV = 40;
const alphaGO = () => typeof G !== "undefined" && G && G.echelon === "DIV" ? ALPHA_GO_DIV : ALPHA_GO;
const qpoMask = c => armes().reduce((m, k) => m | (G.cls[k][c] === 3 ? ARM_BIT[k] : 0), 0);
const qpoEntry = m => QPO.find(q => q.m === m) || QPO[QPO.length-1];

/* ---------- rendu lissé ----------
   Purement visuel : le calcul reste à la maille. Chaque classe devient un champ 0/1, adouci (1-4-1),
   puis rééchantillonné en bilinéaire sur une image plus fine ; chaque pixel prend la classe la plus forte.
   Une ligne d'une seule maille de large reste continue (son centre garde la valeur la plus forte). */
const lisse = () => $("lay-liss").checked;
const masqueLisse = (mask, n, C, ny, Cy) => { ny = ny || n; const a = new Float32Array(n*ny); for (let c = 0; c < n*ny; c++) if (mask[c]) a[c] = 1; return plusFort([adoucir(a, n, ny)], n, C, 0.5, 0, ny, Cy); };   // 0 = dedans, 255 = dehors (grille n × ny, image C × Cy)
/* ---------- rendu lissé au zoom fort : la vue est recalculée à la résolution de l'écran ----------
   L'image de la zone entière a une résolution bornée (tailleLisse) : au zoom fort, chacun de ses pixels couvre plusieurs pixels
   d'écran et les bords redeviennent des marches. Quand un pixel de l'image dépasse 3 pixels d'écran, la partie visible
   (plus une marge) est recalculée à la demi-résolution de l'écran par le MÊME calcul (champs adoucis, interpolation bilinéaire,
   classe la plus forte au seuil) : aplats nets aux bords lissés, aucune couleur intermédiaire entre GO et NO-GO.
   Coût indépendant de la taille de la zone (seule une fenêtre de mailles autour de la vue est adoucie).
   Couche « <id>z » (source canevas) juste au-dessus de la couche <id> ; pendant un déplacement qui sort de la partie calculée,
   l'image de la zone entière reprend la main jusqu'à l'arrêt de la carte. */
const VUEZ = {};   // id → {n, ny, lab, K, mini, debut, prep(champs, mw, mh), coul(k, gx, gy) → [r, g, b, a] | null, C} ; null = inactif (ny = n si absent)
const VUEZ_ON = {};   // id → bornes couvertes {w, e, s, n, z} quand la couche « z » est affichée
const VUEZ_CV = {};   // id → canevas de la source « z »
const mercY = lat => Math.log(Math.tan(Math.PI/4 + lat*Math.PI/360));
const latMerc = y => (2*Math.atan(Math.exp(y)) - Math.PI/2)*180/Math.PI;
function vueZPossible(id){
 const e = VUEZ[id]; if (!e || !G || !mapReady || !lisse() || !map.getLayer(id) || !$(id === "ov" ? "lay-ov" : "lay-obs").checked) return false;
 const b = G.b, mppE = 78271.517*Math.cos((b.n + b.s)/2*Math.PI/180)/2**map.getZoom(), mppI = G.n*G.cell/e.C;
 return mppI/mppE > 3;
}
function cacherZ(id){ delete VUEZ_ON[id]; if (map.getLayer(id + "z")) map.setLayoutProperty(id + "z", "visibility", "none"); majVisZ(id); return false; }
function majVisZ(id){   // la couche de base est masquée quand sa version « z » la recouvre (sinon double transparence)
 const on = id === "ov" ? $("lay-ov").checked : $("lay-obs").checked;
 if (map.getLayer(id)) map.setLayoutProperty(id, "visibility", on && !VUEZ_ON[id] ? "visible" : "none");
 if (map.getLayer(id + "z")) map.setLayoutProperty(id + "z", "visibility", on && VUEZ_ON[id] ? "visible" : "none");
}
function vueZ(id){
 if (!vueZPossible(id)) return cacherZ(id);
 const e = VUEZ[id], b = G.b, n = e.n, ny = e.ny || n, vb = map.getBounds(), z = map.getZoom();
 // vue + marge de 20 % de chaque côté, limitée à la zone
 const mx = (vb.getEast() - vb.getWest())*0.2, my = (vb.getNorth() - vb.getSouth())*0.2;
 const w = Math.max(b.w, vb.getWest() - mx), ea = Math.min(b.e, vb.getEast() + mx), s = Math.max(b.s, vb.getSouth() - my), no = Math.min(b.n, vb.getNorth() + my);
 if (!(ea > w && no > s)) return cacherZ(id);
 // résolution : un pixel d'image pour 2 pixels d'écran (marche invisible, rééchantillonnage linéaire ; 4 fois moins de calcul
 // qu'à pleine résolution), au plus 2 millions de pixels. Tuiles de 512 px : 78 271 m/px au zoom 0 à l'équateur.
 const mppE = 2*78271.517*Math.cos((b.n + b.s)/2*Math.PI/180)/2**z, kx = 111320*Math.cos((b.n + b.s)/2*Math.PI/180);
 let cw = (ea - w)*kx/mppE, ch = (mercY(no) - mercY(s))*6378137*Math.cos((b.n + b.s)/2*Math.PI/180)/mppE;
 const r = Math.min(1, Math.sqrt(2e6/(cw*ch))); cw = Math.max(2, Math.round(cw*r)); ch = Math.max(2, Math.round(ch*r));
 // coordonnées de grille (comme l'image de la zone : linéaire en longitude et en ordonnée Mercator)
 const yN = mercY(b.n), yS = mercY(b.s), y0 = mercY(no), y1 = mercY(s), cl = (f, t) => f < 0 ? 0 : f > t - 1 ? t - 1 : f;
 const gxs = new Float32Array(cw), gys = new Float32Array(ch);
 for (let p = 0; p < cw; p++) gxs[p] = cl((w + (p + 0.5)/cw*(ea - w) - b.w)/(b.e - b.w)*n - 0.5, n);
 for (let q = 0; q < ch; q++) gys[q] = cl(((y0 + (q + 0.5)/ch*(y1 - y0)) - yN)/(yS - yN)*ny - 0.5, ny);
 // fenêtre de mailles autour de la partie calculée (marge de 3 mailles : adoucissement et interpolation identiques à la zone entière) ;
 // carrée sur une zone carrée (comme avant), bornée à la hauteur de la grille sur une zone Division
 const m = Math.max(Math.ceil(gxs[cw-1]) - Math.floor(gxs[0]), Math.ceil(gys[ch-1]) - Math.floor(gys[0])) + 7, mw = Math.min(n, m), mh = Math.min(ny, m);
 const i0 = Math.max(0, Math.min(n - mw, Math.floor(gxs[0]) - 3)), j0 = Math.max(0, Math.min(ny - mh, Math.floor(gys[0]) - 3));
 // champs 0/1 de la fenêtre, seulement pour les classes candidates présentes (les autres restent nuls : ignorés)
 const champs = new Array(e.K).fill(null);
 for (let j = 0; j < mh; j++) { const r = (j0 + j)*n + i0; for (let i = 0; i < mw; i++) { const k = e.lab[r + i]; if (k < e.debut || k >= e.K) continue;
  (champs[k] || (champs[k] = new Float32Array(mw*mh)))[j*mw + i] = 1; } }
 e.prep(champs, mw, mh);
 const ix = new Int32Array(cw), tx = new Float32Array(cw);
 for (let p = 0; p < cw; p++) { const f = gxs[p] - i0, i = Math.max(0, Math.min(mw - 2, Math.floor(f))); ix[p] = i; tx[p] = f - i; }
 const cv = VUEZ_CV[id] || (VUEZ_CV[id] = document.createElement("canvas"));
 if (cv.width !== cw || cv.height !== ch) { cv.width = cw; cv.height = ch; }
 const g = cv.getContext("2d"), im = g.createImageData(cw, ch), d = im.data, K = champs.length;
 for (let q = 0; q < ch; q++) { const fy = gys[q] - j0, jj = Math.max(0, Math.min(mh - 2, Math.floor(fy))), v = fy - jj, v1 = 1 - v, rj = jj*mw;
  for (let p = 0; p < cw; p++) { const k0 = rj + ix[p], u = tx[p], u1 = 1 - u; let bk = 255, bv = e.mini;
   for (let k = e.debut; k < K; k++) { const a = champs[k]; if (!a) continue; const sv = (a[k0]*u1 + a[k0+1]*u)*v1 + (a[k0+mw]*u1 + a[k0+mw+1]*u)*v; if (sv > bv) { bv = sv; bk = k; } }
   if (bk === 255) continue;
   const c = e.coul(bk, gxs[p], gys[q]); if (!c) continue;
   const o = (q*cw + p)*4; d[o] = c[0]; d[o+1] = c[1]; d[o+2] = c[2]; d[o+3] = c[3]; } }
 g.putImageData(im, 0, 0);
 const coords = [[w, no], [ea, no], [ea, s], [w, s]], zid = id + "z", src = map.getSource(zid);
 if (!src) {
  const st = map.getStyle().layers, k = st.findIndex(l => l.id === id), avant = k >= 0 && st[k + 1] ? st[k + 1].id : undefined;
  map.addSource(zid, {type:"canvas", canvas:cv, coordinates:coords, animate:false});
  map.addLayer({id:zid, type:"raster", source:zid, paint:{"raster-opacity":id === "ov" ? +$("op").value : 0.9, "raster-resampling":"linear", "raster-fade-duration":0}}, avant);
 } else { src.setCoordinates(coords); src.play(); map.once("render", () => src.pause()); }
 VUEZ_ON[id] = {w, e:ea, s, n:no, z};
 majVisZ(id);
 return true;
}
// déplacement en cours : si la vue sort de la partie calculée, l'image de la zone entière reprend la main
function vueZBouge(){
 if (!G) return;
 for (const id in VUEZ_ON) { const c = VUEZ_ON[id], vb = map.getBounds();
  if (vb.getWest() < c.w - 1e-9 && c.w > G.b.w || vb.getEast() > c.e + 1e-9 && c.e < G.b.e || vb.getSouth() < c.s - 1e-9 && c.s > G.b.s || vb.getNorth() > c.n + 1e-9 && c.n < G.b.n || map.getZoom() < c.z - 1) cacherZ(id); }
}
let VUEZ_T = 0;
function vueZArret(){ clearTimeout(VUEZ_T); VUEZ_T = setTimeout(() => { if (!G || BUSY) return; vueZ("ov"); vueZ("obs"); }, 60); }
let EAUV_ID = null;
function majEauV(){   // cours d'eau en vraies lignes : rivières et canaux (largeur OSM ou EAU_TRACE_M), ruisseaux et fossés
 if (!G || !map.getSource("eauv") || EAUV_ID === G.id) return;
 EAUV_ID = G.id;
 const f = [];
 const b = G.b, dans = p => p[0] >= b.w && p[0] <= b.e && p[1] >= b.s && p[1] <= b.n;
 const ajoute = (g, properties) => {   // seulement les tronçons qui touchent la zone (les tracés OSM débordent du cadre)
  if (G.cadre) { for (const r of couperLignePoly(g, anneauZone(G))) f.push({type:"Feature", properties, geometry:{type:"LineString", coordinates:r}}); return; }   // rectangle orienté : coupés au rectangle
  if (G.echelon === "DIV") { for (const r of AD.couperAuCadre(g, b)) f.push({type:"Feature", properties, geometry:{type:"LineString", coordinates:r}}); return; }   // Division : coupés au bord
  let run = [];
  const fin = () => { if (run.length > 1) f.push({type:"Feature", properties, geometry:{type:"LineString", coordinates:run}}); run = []; };
  for (let q = 1; q < g.length; q++) { if (dans(g[q-1]) || dans(g[q])) { if (!run.length) run.push(g[q-1]); run.push(g[q]); } else fin(); }
  fin(); };
 (G.rivs || []).forEach((r, ri) => ajoute(r.g, {k:r.k, w:r.w || EAU_TRACE_M[r.k === "c" ? "c" : "r"], ri}));   // ri : tronçon (fiche de saisie)
 for (const g of G.rus || []) ajoute(g, {k:"s"});
 map.getSource("eauv").setData(FC(f));
 const mpp = z => 156543.03*Math.cos((G.b.n + G.b.s)/2*Math.PI/180)/2**z;   // mètres par pixel écran
 map.setPaintProperty("rivv", "line-width", ["interpolate", ["exponential", 2], ["zoom"], 11, 2, 13, ["max", 2.5, ["/", ["get","w"], mpp(13)]], 19, ["max", 2.5, ["/", ["get","w"], mpp(19)]]]);
}
/* légende toujours visible sur la carte (ordinateur) : vue affichée, puis seulement les couches cochées et présentes dans la zone */
let OBS_PRESENTS = null;   // [id de zone, bits d'obstacles présents]
/* Eau en trame qui n'est que le tracé d'une rivière déjà dessinée en ligne (bande étroite le long de la ligne) :
   retirée de la trame, sinon la bande crénelée de la trame déborde de la ligne. Les nappes et rivières larges (surfaces) restent. */
function eauDeRiviere(){
 if (!G.rivs || !G.rivs.length) return null;
 const {b, W, M} = G, Wy = G.Wy || W, px = G.cell/(G.S || S), X = lon => (lon - b.w)/(b.e - b.w)*W, Y = lat => (b.n - lat)/(b.n - b.s)*Wy;
 const pres = new Uint8Array(W*Wy), out = new Uint8Array(W*Wy); let any = false;
 for (const r of G.rivs) { const R = Math.ceil((r.w || EAU_TRACE_M[r.k === "c" ? "c" : "r"])/2/px + 1);
  for (let q = 1; q < r.g.length; q++) { const x0 = X(r.g[q-1][0]), y0 = Y(r.g[q-1][1]), x1 = X(r.g[q][0]), y1 = Y(r.g[q][1]), st = Math.max(1, Math.ceil(Math.hypot(x1-x0, y1-y0)*2));
   for (let t = 0; t <= st; t++) { const cx = Math.floor(x0 + (x1-x0)*t/st), cy = Math.floor(y0 + (y1-y0)*t/st);
    for (let dy = -R; dy <= R; dy++) for (let dx = -R; dx <= R; dx++) { const x = cx + dx, y = cy + dy; if (x >= 0 && y >= 0 && x < W && y < Wy && dx*dx + dy*dy <= R*R) pres[y*W + x] = 1; } } } }
 for (let y = 0; y < Wy; y++) for (let x = 0; x < W; x++) { const p = y*W + x; if (!pres[p] || !(M[p] & 1)) continue;
  let e = 0; for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) { const a = x + dx, c = y + dy; if (a >= 0 && c >= 0 && a < W && c < Wy && (M[c*W + a] & 1)) e++; }
  if (e < 18) { out[p] = 1; any = true; } }   // 5 × 5 pixels : moins de 18 en eau = bande étroite, pas une surface
 return any ? out : null;
}
/* légende sur la carte (ordinateur), compacte et repliable (.legc de theme.css) :
   en-tête toujours visible (arme, sol, vue + pastilles des classes) ; corps repliable avec toute la légende
   (vue affichée, puis seulement les couches cochées et présentes dans la zone). État replié mémorisé. */
const LEG_KEY = "terrain-gtia-legende-repliee";
function legCarteEl(){
 let d = $("mapLeg"); if (d && d.querySelector(".legc-b")) return d;
 if (!d) { d = document.createElement("div"); d.id = "mapLeg"; document.body.appendChild(d); }
 d.className = "legc"; d.innerHTML = '<div class="legc-h" role="button" tabindex="0" title="Replier / déplier la légende"></div><div class="legc-b"></div>';
 let ferme = false; try { ferme = localStorage.getItem(LEG_KEY) === "1"; } catch(e) {}
 d.classList.toggle("ferme", ferme);
 const bascule = () => { const f = d.classList.toggle("ferme"); try { localStorage.setItem(LEG_KEY, f ? "1" : "0"); } catch(e) {}
  if (typeof legendeBasculee === "function") legendeBasculee(!f); };   // page Terrain : zone Division recadrée à côté de la légende
 const h = d.firstChild; h.onclick = bascule; h.onkeydown = e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); bascule(); } };
 return d;
}
function majLegCarte(){
 const d = legCarteEl();
 if (!G) { d.style.display = "none"; return; }
 d.style.display = "";
 const sol = `sol ${P.sol_humide ? "humide" : "sec"}`, mode = $("mode").value, coche = id => $(id) && $(id).checked;
 const sw = (st, t) => `<span><span class="sw" style="${st}"></span>${t}</span>`, trait = (c, t, tir) => sw(`height:0;border-top:3px ${tir ? "dashed" : "solid"} ${c};vertical-align:3px;border-radius:0`, t);
 // en-tête : arme (ou « qui passe où ») et sol, puis rappel compact des classes (pastilles sans texte, info-bulle)
 const mini = (c, t) => `<i style="background:${c}" title="${t}"></i>`;
 const pastilles = mode === "arme" ? mini(rgb(COL.go), "GO") + mini(rgb(COL.slow), "SLOW-GO") + mini(rgb(COL.no), "NO-GO") + mini(rgb(COL.eau), "Eau")
  : `<em>${VUE_COURTE[mode]}</em>`;
 d.firstChild.innerHTML = (mode === "qpo" ? `<span class="lg-t"><b>Qui passe où (GO)</b> – ${sol}</span>` : `<span class="lg-t"><b>${ARM_LBL[cls]}</b> – ${sol}</span>`) + `<span class="lg-p">${pastilles}</span>`;
 let h = `<div class="leg">${$("leg").innerHTML}</div>`;
 const lig = [];
 if (coche("lay-obs")) {
  if (!OBS_PRESENTS || OBS_PRESENTS[0] !== G.id) { let m = 0; for (let p = 0; p < G.M.length; p++) m |= G.M[p]; OBS_PRESENTS = [G.id, m]; }
  const m = OBS_PRESENTS[1];
  [[2, "#1e96e6", "Ruisseau"], [4, "#141414", estDiv() ? "Autoroute (obstacle)" : "Autoroute"], [8, "#7a4f1e", "Voie ferrée (obstacle)"], [32, "#1e7d1e", "Haie"]].forEach(([b, c, t]) => { if (m & b) lig.push(trait(c, t)); });
 }
 const div = G.echelon === "DIV";   // échelon Division : ni couloirs ni axes (déductions tactiques) ; faits de terrain : legendeDiv
 if (!div && coche("lay-corr") && G.corr[cls].some(v => v)) lig.push(trait("#1446c8", "Couloir de mobilité"));
 if (!div && coche("lay-axe") && G.axm[cls].some(v => v)) lig.push(trait("#c45500", "Axe d'approche", true));
 if (coche("lay-cov") && G.cov[cls].some(v => v)) lig.push(sw("background:repeating-linear-gradient(45deg,#005a46 0 2px,transparent 2px 4px)", "Couvert accessible"));
 if (coche("lay-iso") && G.isoPct && G.isoPct[cls] > 0) lig.push(sw("background:repeating-linear-gradient(-45deg,#d50000 0 2px,transparent 2px 4px);border:1px solid #d50000", "Zone coupée"));
 if (coche("lay-cl") && G.cl && G.cl.some(c => c.ok)) lig.push(sw("background:rgba(106,27,154,.45);border:1px solid #6a1b9a", G.echelon === "DIV" ? "Itinéraire A→B" : "Couloir A→B"));   // Division : « itinéraire » (le mot « couloir » y désigne une déduction tactique)
 if (coche("lay-vue")) lig.push(sw("background:rgba(255,215,0,.6)", "Vu des points hauts"));
 if (coche("lay-vop") && G.obs.length) lig.push(sw("background:rgba(255,120,0,.6)", "Vu de mes observateurs"));
 if (coche("lay-vus") && G.vus.length) lig.push(sw("background:rgba(200,0,120,.55)", "D'où l'on voit mes points"));
 if (lig.length) h += `<div class="leg">${lig.join("")}</div>`;
 const ld = typeof legendeDiv === "function" ? legendeDiv(sw, trait) : []; if (ld.length) h += `<div class="leg leg-div">${ld.join("")}</div>`;   // une colonne : libellés entiers
 const pts = [...document.querySelectorAll(".ptt")].filter(c => c.checked).map(c => c.value).filter(k => G.feats && G.feats.some(f => f.type === k))
  .map(k => `<span><img class="ic" src="${iconeURL(k)}" alt="">${PT[k].court || PT[k].t}</span>`);
 if (coche("lay-gou") && G.gou && G.gou[cls].length) pts.push(`<span><span class="dot" style="background:none;box-shadow:0 0 0 2px #d50000;border-color:transparent"></span>Goulet unique</span>`);
 if (pts.length) h += `<div class="leg">${pts.join("")}</div>`;
 d.lastChild.innerHTML = h;
}
/* ---------- symboles des points de franchissement ----------
   Un pictogramme par type (forme et dessin différents, pas seulement la couleur), dessiné sur canevas :
   utilisable par la carte (addImage, sans serveur de polices) et dans le panneau (<img>). */
const ICO_PX = 22;   // taille à l'écran, en pixels CSS
function iconePT(type, ech){
 const r = ech || 2, D = ICO_PX, c = document.createElement("canvas"); c.width = c.height = D*r;
 const g = c.getContext("2d"); g.scale(r, r); g.translate(D/2, D/2);
 const coul = (typeof PT !== "undefined" && PT[type]) ? PT[type].c : "#333", R = D/2 - 1.5;
 g.lineJoin = g.lineCap = "round";
 // fond : rond (ouvrages sur l'eau), carré (route / voie ferrée), losange (échangeur)
 g.beginPath();
 if (type === "echangeur") { g.moveTo(0, -R - 0.5); g.lineTo(R + 0.5, 0); g.lineTo(0, R + 0.5); g.lineTo(-R - 0.5, 0); g.closePath(); }
 else if (type === "pont" || type === "gue") g.arc(0, 0, R, 0, 2*Math.PI);
 else { const q = R - 1.2; g.moveTo(-q + 3, -q); g.arcTo(q, -q, q, q, 3); g.arcTo(q, q, -q, q, 3); g.arcTo(-q, q, -q, -q, 3); g.arcTo(-q, -q, q, -q, 3); g.closePath(); }
 g.fillStyle = coul; g.fill(); g.lineWidth = 1.6; g.strokeStyle = "#fff"; g.stroke();
 g.strokeStyle = "#fff"; g.fillStyle = "#fff"; g.lineWidth = 1.8; g.beginPath();
 if (type === "pont") {          // deux traits aux extrémités évasées : signe conventionnel du pont
  g.moveTo(-6.5, -5.5); g.lineTo(-4, -3); g.lineTo(4, -3); g.lineTo(6.5, -5.5);
  g.moveTo(-6.5, 5.5); g.lineTo(-4, 3); g.lineTo(4, 3); g.lineTo(6.5, 5.5);
 } else if (type === "gue") {    // deux vagues
  for (const y of [-2.5, 3]) { g.moveTo(-6, y); g.bezierCurveTo(-3.5, y - 3, -1.5, y + 3, 0, y); g.bezierCurveTo(1.5, y - 3, 3.5, y + 3, 6, y); }
 } else if (type === "deniv") {  // une voie passe au-dessus d'une autre (trait coupé)
  g.moveTo(-6.5, 0); g.lineTo(6.5, 0); g.moveTo(0, -6.5); g.lineTo(0, -3); g.moveTo(0, 3); g.lineTo(0, 6.5);
 } else if (type === "tunnel") { // entrée de tunnel : arche
  g.moveTo(-5.5, 5.5); g.lineTo(-5.5, 0); g.arc(0, 0, 5.5, Math.PI, 0); g.lineTo(5.5, 5.5); g.moveTo(-7, 5.5); g.lineTo(7, 5.5);
 } else if (type === "echangeur") { // trèfle : croisement et bretelles
  g.moveTo(-6.5, 0); g.lineTo(6.5, 0); g.moveTo(0, -6.5); g.lineTo(0, 6.5); g.stroke(); g.beginPath(); g.lineWidth = 1.5;
  g.moveTo(3.6, 0); g.arc(0, 0, 3.6, 0, 2*Math.PI);
 } else {                         // voie ferrée : rail et traverses
  g.moveTo(-7, 0); g.lineTo(7, 0); for (const x of [-4.5, 0, 4.5]) { g.moveTo(x, -3.5); g.lineTo(x, 3.5); }
 }
 g.stroke();
 return c;
}
const ICO_URL = {};
const iconeURL = type => ICO_URL[type] || (ICO_URL[type] = iconePT(type, 2).toDataURL());
function ajouterIcones(){   // à appeler quand le style de la carte est prêt
 for (const k in PT) { const id = "pt-" + k; if (map.hasImage(id)) continue; const c = iconePT(k, 2);
  map.addImage(id, c.getContext("2d").getImageData(0, 0, c.width, c.height), {pixelRatio:2}); }
}
function renderOv(){
 if (!G || !mapReady || BUSY) return;
 majQPO(); legend();
 const n = G.n, ny = G.ny || n, N = n*ny, mode = $("mode").value, cl = G.cls[cls], rel = G.rel[cls];
 majLegCarte();
 if (!lisse()) {
  const A = canvasImg(n, ny), d = A.im.data;
  for (let c = 0; c < N; c++) {
   let col = null;
   if (cl[c] === HORS_ZONE) continue;   // rectangle orienté : maille hors zone non dessinée
   if (cl[c] === 0) col = COL.eau;
   else if (mode === "arme") col = cl[c] === 3 ? COL.go : cl[c] === 2 ? COL.slow : COL.no;
   else if (mode === "qpo") { const m = qpoMask(c); if (m) col = qpoEntry(m).c; }
   else col = colScore(Math.min(1, rel[c]));
   if (col) { d[c*4] = col[0]; d[c*4+1] = col[1]; d[c*4+2] = col[2]; d[c*4+3] = (col === COL.go || col === QPO[0].c) ? alphaGO() : ALPHA_PLEIN; }
  }
  A.g.putImageData(A.im, 0, 0); setImage("ov", A.c, +$("op").value, "roads-casing");
  VUEZ.ov = null; cacherZ("ov"); visibility(); return;
 }
 // image de C × Cy pixels (Cy = C sur une zone carrée ; zone Division : même nombre de pixels par maille dans les deux sens)
 const C = tailleLisse(n), Cy = C/n*ny, A = canvasImg(C, Cy), d = A.im.data, lab = new Uint8Array(N), aGO = alphaGO();
 let pal;   // étiquette 0 = eau ; en vue « qui passe où », 1 = personne en GO (sans couleur)
 if (mode === "qpo") { pal = [COL.eau, null, ...QPO.map(q => q.c)]; for (let c = 0; c < N; c++) { if (cl[c] === 0) continue; const m = qpoMask(c); lab[c] = m ? 2 + QPO.indexOf(qpoEntry(m)) : 1; } }
 else { pal = [COL.eau, COL.no, COL.slow, COL.go]; for (let c = 0; c < N; c++) lab[c] = cl[c] === 0 ? 0 : cl[c] === 3 ? 3 : cl[c] === 2 ? 2 : 1; }
 // rectangle orienté : étiquette « hors zone » sans couleur (dernière de la palette) ; zone sans orientation : palette inchangée
 if (G.masque) { const hz = pal.length; pal.push(null); for (let c = 0; c < N; c++) if (!G.masque[c]) lab[c] = hz; }
 const up = plusFort(champsDe(lab, n, pal.length, true, ny), n, C, 0, 0, ny, Cy);
 let sc = null, scG = null;
 if (mode === "score") { const {ix, tx} = poids(n, C), py = poids(ny, Cy), r = Float32Array.from(rel, v => Math.min(1, v));
  sc = (x, y) => { const k0 = py.ix[y]*n + ix[x], u = tx[x], v = py.tx[y]; return (r[k0]*(1-u) + r[k0+1]*u)*(1-v) + (r[k0+n]*(1-u) + r[k0+n+1]*u)*v; };
  scG = (gx, gy) => { const i = Math.min(n - 2, Math.floor(gx)), j = Math.min(ny - 2, Math.floor(gy)), u = gx - i, v = gy - j, k0 = j*n + i;   // même interpolation, en coordonnées de grille
   return (r[k0]*(1-u) + r[k0+1]*u)*(1-v) + (r[k0+n]*(1-u) + r[k0+n+1]*u)*v; }; }
 VUEZ.ov = {n, ny, lab, K:pal.length, mini:0, debut:0, C, prep:(ch, mw, mh) => { for (let k = 0; k < ch.length; k++) if (ch[k]) ch[k] = adoucir(ch[k], mw, mh); },
  coul:(k, gx, gy) => { const col = scG && k !== 0 && pal[k] ? colScore(scG(gx, gy)) : pal[k]; if (!col) return null;
   return [col[0], col[1], col[2], (!scG && (col === COL.go || col === QPO[0].c)) ? aGO : ALPHA_PLEIN]; }};
 for (let y = 0; y < Cy; y++) for (let x = 0; x < C; x++) { const p = y*C + x, k = up[p]; let col = pal[k];
  if (sc && k !== 0 && pal[k]) col = colScore(sc(x, y));
  if (col) { d[p*4] = col[0]; d[p*4+1] = col[1]; d[p*4+2] = col[2]; d[p*4+3] = (!sc && (col === COL.go || col === QPO[0].c)) ? aGO : ALPHA_PLEIN; } }
 A.g.putImageData(A.im, 0, 0); setImage("ov", A.c, +$("op").value, "roads-casing");
 vueZ("ov"); visibility();
}
const OBS_COL = [null, [0,70,180], [20,20,20], [122,79,30], [30,150,230], [30,125,30]];   // eau, autoroute, voie ferrée, ruisseau, haie
function renderObs(){
 if (!G || !mapReady) return;
 const {W, M} = G, Wy = G.Wy || W, Sg = G.S || S, Zm = G.masque;
 const hors = p => Zm && !Zm[(((p/W) | 0)/Sg | 0)*G.n + ((p % W)/Sg | 0)];   // rectangle orienté : pixel d'une maille hors zone, non dessiné
 if (!lisse()) {
  const A = canvasImg(W, Wy), d = A.im.data;
  for (let p = 0; p < W*Wy; p++) { const m = M[p]; if (!(m & BARRIER_BITS) || hors(p)) continue;
   const c = m & 1 ? OBS_COL[1] : m & 4 ? OBS_COL[2] : m & 8 ? OBS_COL[3] : m & 2 ? OBS_COL[4] : OBS_COL[5];
   d[p*4] = c[0]; d[p*4+1] = c[1]; d[p*4+2] = c[2]; d[p*4+3] = 255; }
  A.g.putImageData(A.im, 0, 0); setImage("obs", A.c, 0.9, "roads-casing"); VUEZ.obs = null; cacherZ("obs"); return;
 }
 majEauV();
 // rivières et ruisseaux dont le tracé est connu : en vraies lignes ; il reste en trame les nappes d'eau et les autres obstacles
 const rus = !G.rus, f = Math.max(1, Math.min(3, Math.floor(2400 / W))), C = W*f, Cy = Wy*f;
 const lab = new Uint8Array(W*Wy), seuleLigne = eauDeRiviere();
 for (let p = 0; p < W*Wy; p++) { const m = hors(p) ? 0 : seuleLigne && seuleLigne[p] ? M[p] & ~1 : M[p]; lab[p] = m & 1 ? 1 : m & 4 ? 2 : m & 8 ? 3 : (m & 2 && rus) ? 4 : m & 32 ? 5 : 0; }
 const A = canvasImg(C, Cy), d = A.im.data;
 // un trait fin reste dessiné dès que sa classe dépasse 0,3 (sinon les diagonales se couperaient) ;
 // l'eau est adoucie pour arrondir les berges : les traits de rivière qui s'y perdent sont redessinés en vraies lignes
 let up = lab;
 if (f > 1) { const ch = champsDe(lab, W, OBS_COL.length, false, Wy); if (G.rivs) { ch[1] = adoucir(ch[1], W, Wy); for (let p = 0; p < W*Wy; p++) ch[1][p] *= 0.62; }   // 0,62 : seuil de 0,3 ramené à environ 0,48 pour l'eau
  for (let k = 2; k < ch.length; k++) ch[k] = adoucir(ch[k], W, Wy);   // traits fins (autoroute, voie ferrée, ruisseau, haie) adoucis : plus de « perles » en diagonale
  up = plusFort(ch, W, C, 0.3, 1, Wy, Cy); }
 for (let p = 0; p < C*Cy; p++) { const c = OBS_COL[up[p]]; if (c) { d[p*4] = c[0]; d[p*4+1] = c[1]; d[p*4+2] = c[2]; d[p*4+3] = 255; } }
 A.g.putImageData(A.im, 0, 0); setImage("obs", A.c, 0.9, "roads-casing");
 // au zoom fort : même traitement que ci-dessus (f > 1), recalculé pour la vue
 const riv = !!G.rivs;
 VUEZ.obs = {n:W, ny:Wy, lab, K:OBS_COL.length, mini:0.3, debut:1, C, prep:(ch, mw, mh) => { for (let k = 1; k < ch.length; k++) if (ch[k] && (k > 1 || riv)) { ch[k] = adoucir(ch[k], mw, mh); if (k === 1) for (let q = 0; q < mw*mh; q++) ch[1][q] *= 0.62; } },
  coul:k => OBS_COL[k] ? [...OBS_COL[k], 255] : null};
 vueZ("obs");
}
function renderCtr(){
 if (!G || !mapReady || BUSY) return;
 const {n, W} = G, ny = G.ny || n, L = lisse(), C = L ? tailleLisse(n) : W, Cy = L ? C/n*ny : (G.Wy || W), B = canvasImg(C, Cy), e = B.im.data;
 const put = (x, y, c) => { const p = (y*C + x)*4; e[p] = c[0]; e[p+1] = c[1]; e[p+2] = c[2]; e[p+3] = c[3]; };
 const carre = (mask, line, fill, pat) => {
  for (let j = 0; j < ny; j++) for (let i = 0; i < n; i++) { const k = j*n + i; if (!mask[k]) continue;
   if (fill) for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) if (!pat || pat(i*S + x, j*S + y)) put(i*S+x, j*S+y, fill);
   if (!line) continue;
   const nb = (di, dj) => { const a = i+di, b = j+dj; return a >= 0 && b >= 0 && a < n && b < ny && mask[b*n + a]; };
   for (let s = 0; s < S; s++) {
    if (!line.dash || s % 2 === 0) {
     if (!nb(0,-1)) put(i*S+s, j*S, line.c); if (!nb(0,1)) put(i*S+s, j*S+S-1, line.c);
     if (!nb(-1,0)) put(i*S, j*S+s, line.c); if (!nb(1,0)) put(i*S+S-1, j*S+s, line.c);
    }
   } }
 };
 const lw = Math.max(2, Math.round(C / 400)), h = 3*lw;   // épaisseur du contour et pas des hachures, en pixels de l'image
 const rond = (mask, line, fill, pat) => {
  if (!mask) return;
  const up = masqueLisse(mask, n, C, ny, Cy), hors = (x, y) => x < 0 || y < 0 || x >= C || y >= Cy || up[y*C + x];
  for (let y = 0; y < Cy; y++) for (let x = 0; x < C; x++) { if (up[y*C + x]) continue; let c = null;
   if (fill && (!pat || pat(x, y))) c = fill;
   if (line && (hors(x-lw, y) || hors(x+lw, y) || hors(x, y-lw) || hors(x, y+lw)) && (!line.dash || ((x + y) / (4*lw) | 0) % 2 === 0)) c = line.c;
   if (c) put(x, y, c); }
 };
 // rendu lissé : les contours sont des lignes vectorielles (couche « ctrv »), seul le remplissage reste dans l'image
 const lignes = [], vect = L && !!map.getSource("ctrv");
 const rondV = (mask, line, fill, pat) => { if (vect && line && mask) { for (const l of contours(mask, n, G.b, ny)) lignes.push({type:"Feature", properties:{k:line.k}, geometry:{type:"LineString", coordinates:l}}); line = null; } rond(mask, line, fill, pat); };
 const draw = L ? rondV : carre, p1 = L ? (x, y) => (x + y) % (2*h) < h : (x, y) => (x + y) % 4 < 2, p2 = L ? (x, y) => (x + C - y) % (2*h) < h : (x, y) => (x + W - y) % 4 < 2;
 if ($("lay-vue").checked) draw(G.vueCnt, null, [255,215,0,95]);
 if ($("lay-vop").checked) draw(G.obsV, null, [255,120,0,110]);
 if ($("lay-vus").checked) draw(G.vusV, null, [200,0,120,105]);
 if ($("lay-cov").checked) draw(G.cov[cls], null, [0,90,70,210], p1);
 if ($("lay-iso").checked && G.iso && G.isoPct[cls] > 0) draw(G.iso[cls], {c:[213,0,0,255], k:"iso"}, [213,0,0,150], p2);
 if ($("lay-cl").checked) for (const c of G.cl) if (c.ok) draw(c.m, {c:[106,27,154,255], k:"cl"}, [106,27,154,70]);
 // échelon Division : couloirs et axes du moteur (déductions tactiques) jamais affichés : faits de terrain seulement (renderDiv)
 if ($("lay-axe").checked && G.echelon !== "DIV") draw(G.axm[cls], {c:[196,85,0,255], dash:true, k:"axe"});
 if ($("lay-corr").checked && G.echelon !== "DIV") draw(G.corr[cls], {c:[20,70,200,255], k:"corr"});
 B.g.putImageData(B.im, 0, 0); setImage("ctr", B.c, 1, "roads-casing");
 if (map.getSource("ctrv")) map.getSource("ctrv").setData(FC(lignes));
 majLegCarte();
}
function updateFeats(){
 if (!G || !map.getSource("feats") || BUSY) return;
 const types = [...document.querySelectorAll(".ptt")].filter(c => c.checked).map(c => c.value);
 map.getSource("feats").setData(FC(G.feats.map((f, i) => ptFeat([f.lon, f.lat],
  Object.assign({i, type:f.type, maj:f.maj ? 1 : 0, cut:G.coupe ? G.coupe[i] : 0}, ...armes().map(k => ({["g_" + k]: f.g[k] != null ? 1 : 0})))))));
 map.setFilter("feats", ["in", ["get","type"], ["literal", types]]);
 if (map.getLayer("cuts")) map.setFilter("cuts", ["all", ["!=", ["get","cut"], 0], ["in", ["get","type"], ["literal", types]]]);   // un type masqué l'est entièrement
 map.setFilter("goulets", $("lay-gou").checked ? ["==", ["get","g_" + cls], 1] : ["boolean", false]);
 for (const k in PT) $("cnt-" + k).textContent = "(" + G.feats.filter(f => f.type === k).length + ")";
 const g = G.gou[cls];
 $("ptInfo").textContent = g.length ? `${g.length} goulet(s) unique(s) pour l'arme ${ARM_LBL[cls].toLowerCase()} (cercle rouge).` : `Aucun goulet unique pour l'arme ${ARM_LBL[cls].toLowerCase()} au seuil de ${P.seuil_goulet_pct} %.`;
 map.getSource("hp").setData(FC(G.hp.map((h, i) => ptFeat(cellLL(h.c), {i}))));
 majLegCarte();
}
function updateObsPts(){
 if (map.getSource("op")) map.getSource("op").setData(FC(G ? G.obs.map((o, i) => ptFeat(cellLL(o), {i})) : []));
 if (map.getSource("vp")) map.getSource("vp").setData(FC(G ? G.vus.map((o, i) => ptFeat(cellLL(o), {i})) : []));
}
function visibility(){
 const vis = (id, on) => { if (map.getLayer(id)) map.setLayoutProperty(id, "visibility", on ? "visible" : "none"); };
 majVisZ("ov"); majVisZ("obs"); vis("hp", $("lay-vue").checked);
 const ev = $("lay-obs").checked && lisse() && !!G; vis("rivv", ev && !!G.rivs); vis("rusv", ev && !!G.rus);
 ["roads-casing","roads","roads-tunnel"].forEach(l => vis(l, $("lay-roads").checked && !(typeof divOn === "function" && divOn("div-rt"))));   // Division : routes par classe à la place
 vis("ctrv-halo", lisse() && !!G); vis("ctrv", lisse() && !!G); vis("ctrv-axe", lisse() && !!G);
 if (G) majLegCarte();
}
function renderAll(){
 if (!G || !mapReady) return;
 // rectangle orienté : routes coupées au rectangle (calculé une fois par zone)
 if (G.cadre && !G._roadsZ) { const poly = anneauZone(G); G._roadsZ = FC(G.roadsFC.features.flatMap(f => couperLignePoly(f.geometry.coordinates, poly).map(l => ({type:"Feature", properties:f.properties, geometry:{type:"LineString", coordinates:l}})))); }
 map.getSource("roads").setData(G.cadre ? G._roadsZ : G.roadsFC);
 if (typeof CG !== "undefined" && CG.voileZone) CG.voileZone(map, G, "szf");   // voile « hors zone » et contour du rectangle orienté (rien sans orientation)
 renderOv(); updateFeats(); updateObsPts(); visibility();   // fond de mobilité et points tout de suite
 const id = G.id; setTimeout(() => { if (G && G.id === id && !BUSY) { renderObs(); renderCtr(); renderDiv(); visibility(); } }, 0);   // surcouches plus coûteuses juste après
}

/* ---------- échelon Division : faits de terrain (analyse-division.js, G.div) ----------
   Aplats et hachures dans des images de la zone (couches « divhyp » : teintes hypsométriques, « divcmd » : dénivelée locale, « divvl » : vues
   à longue portée, « divr » : obstacles majeurs et zone basse en aval des barrages ; sous les routes), surfaces vectorielles (couche « divf » :
   marais, lagunes, aérodromes, ports), traits vectoriels (couche « divv » : cours d'eau par franchissabilité, routes par classe, voies ferrées,
   lignes électriques, côte, lignes de crête, digues et barrages, pistes, contours des obstacles et des compartiments) et étiquettes dessinées
   sur canevas (couche « divp » : points hauts, localités, aérodromes, ports, barrages, gares, triages, nœuds, embouchures, compartiments) :
   pas de serveur de polices. Étiquettes masquées par collision (MapLibre : une étiquette qui en recouvre une plus prioritaire n'est pas
   dessinée ; elle réapparaît au zoom). Couches à cocher dans la rubrique « Faits de terrain (Division) ». Aucune déduction tactique. */
const DIVC = {ct:"#c2185b", massif:"#1b5e20", agglo:"#37474f", crete:"#8d4e1a", coupure:"#00acc1", plan:"#0d47a1", ph:"#5d4037",
 ligneCrete:"#6d3a0c", fer:"#212121", ht:"#7b1fa2", cote:"#01579b", marais:"#00897b", lagune:"#4fc3f7", aero:"#455a64", port:"#1565c0", barrage:"#4e342e",
 aval:"#d84315", gare:"#263238", noeud:"#546e7a", loc:"#3e2723", delta:"#006064"};
// cours d'eau par franchissabilité (classes qui ne passent pas sans pont)
const FRANCH = {toutes:{c:"#c62828", t:"Cours d'eau : aucune classe sans pont"}, roue_log:{c:"#ef6c00", t:"Cours d'eau : chenillé seul à gué"},
 log:{c:"#f9a825", t:"Cours d'eau : logistique bloquée sans pont"}, aucune:{c:"#1e88e5", t:"Cours d'eau franchissable par les 3 classes"}, autre:{c:"#8e24aa", t:"Cours d'eau : autre combinaison"}};
// routes par classe (capacité) : couleur et largeur
const ROUTEC = {autoroute:{c:"#c62828", w:3.4}, voie_rapide:{c:"#e65100", w:3}, principale:{c:"#f9a825", w:2.4}, secondaire:{c:"#8d6e63", w:1.6}};
// localités par classe d'emprise (0 : la plus petite)
const LOCC = ["#8d6e63", "#6d4c41", "#4e342e", "#3e2723"];
// dénivelée locale : classes d'affichage (AD.CLASSES_CMD), de « moins de 25 m » (transparent) à « 200 m et plus »
const CMDC = [null, [254,217,118,150], [253,141,60,170], [227,26,28,180], [128,0,38,195]];
// vues à longue portée : vu d'un, de deux, de trois points hauts ou plus
const VLC = [null, [149,117,205,95], [103,58,183,125], [69,39,160,155]];
const estDiv = () => !!G && G.echelon === "DIV";
const divOn = id => estDiv() && !!G.div && !!$(id) && $(id).checked;
// étiquette (texte blanc sur fond coloré), dessinée sur canevas et ajoutée à la carte une seule fois ; « sommet » : triangle en tête
function etiquetteDiv(txt, fond, forme){
 const id = "dl-" + forme + "-" + fond + "-" + txt; if (map.hasImage(id)) return id;
 const r = 2, g0 = document.createElement("canvas").getContext("2d"), petit = forme === "petit", fs = petit ? 10.5 : 12; g0.font = `700 ${fs}px system-ui, sans-serif`;
 const tri = forme === "sommet" ? 12 : 0, w = Math.ceil(g0.measureText(txt).width) + (petit ? 9 : 14) + tri, h = petit ? 16 : 20;
 const c = document.createElement("canvas"); c.width = w*r; c.height = h*r; const g = c.getContext("2d"); g.scale(r, r);
 g.fillStyle = fond; g.strokeStyle = "#fff"; g.lineWidth = 2; g.beginPath();
 const q = petit ? 7 : 5; g.moveTo(q, 1); g.arcTo(w - 1, 1, w - 1, h - 1, q); g.arcTo(w - 1, h - 1, 1, h - 1, q); g.arcTo(1, h - 1, 1, 1, q); g.arcTo(1, 1, w - 1, 1, q); g.closePath();
 g.fill(); g.stroke(); g.fillStyle = "#fff";
 if (tri) { g.beginPath(); g.moveTo(7, 5); g.lineTo(12.5, 15); g.lineTo(1.5, 15); g.closePath(); g.fill(); }
 g.textAlign = "center"; g.textBaseline = "middle"; g.font = `700 ${fs}px system-ui, sans-serif`; g.fillText(txt, (w + tri)/2, h/2 + 0.5);
 map.addImage(id, g.getImageData(0, 0, c.width, c.height), {pixelRatio:r});
 return id;
}
// motif des zones humides (touffes bleu-vert sur fond clair), pour fill-pattern
function motifMarais(){
 const r = 2, D = 14, c = document.createElement("canvas"); c.width = c.height = D*r; const g = c.getContext("2d"); g.scale(r, r);
 g.fillStyle = "rgba(0,137,123,.16)"; g.fillRect(0, 0, D, D); g.strokeStyle = DIVC.marais; g.lineWidth = 1.3; g.lineCap = "round";
 for (const [x, y] of [[3.5, 5], [10.5, 12]]) { g.beginPath(); g.moveTo(x - 3, y); g.lineTo(x + 3, y); g.moveTo(x, y); g.lineTo(x, y - 3.2); g.moveTo(x, y); g.lineTo(x - 2, y - 2.6); g.moveTo(x, y); g.lineTo(x + 2, y - 2.6); g.stroke(); }
 map.addImage("motif-marais", g.getImageData(0, 0, c.width, c.height), {pixelRatio:r});
}
function ajouterCouchesDiv(){   // à appeler quand le style de la carte est prêt, avant les couches de points de franchissement
 if (!map.hasImage("motif-marais")) motifMarais();
 map.addSource("divf", {type:"geojson", data:FC([])});
 map.addLayer({id:"divf", type:"fill", source:"divf", filter:["!=", ["get", "k"], "marais"], paint:{"fill-color":["get", "c"], "fill-opacity":["get", "o"]}}, "roads-casing");
 map.addLayer({id:"divf-marais", type:"fill", source:"divf", filter:["==", ["get", "k"], "marais"], paint:{"fill-pattern":"motif-marais"}}, "roads-casing");
 map.addLayer({id:"divf-bord", type:"line", source:"divf", paint:{"line-color":["get", "c"], "line-width":1.2, "line-opacity":0.9}}, "roads-casing");
 map.addSource("divv", {type:"geojson", data:FC([])});
 const larg = ["interpolate", ["linear"], ["zoom"], 7, ["*", ["get", "w"], 0.75], 10, ["get", "w"], 13, ["*", ["get", "w"], 1.6]];
 // cours d'eau par franchissabilité : liseré coloré de part et d'autre du cours d'eau (largeur modérée : un delta reste lisible), sous les routes
 map.addLayer({id:"divv-coupure", type:"line", source:"divv", filter:["==", ["get", "k"], "coupure"], layout:{"line-join":"round", "line-cap":"round"},
  paint:{"line-color":["get", "c"], "line-opacity":["get", "o"], "line-width":["interpolate", ["linear"], ["zoom"], 7, ["get", "w"], 10, ["*", ["get", "w"], 1.7], 13, ["*", ["get", "w"], 3]]}}, "roads-casing");
 map.addLayer({id:"divv-halo", type:"line", source:"divv", filter:["==", ["get", "halo"], 1], layout:{"line-join":"round", "line-cap":"round"},
  paint:{"line-color":"#fff", "line-opacity":0.9, "line-width":["interpolate", ["linear"], ["zoom"], 7, ["+", ["*", ["get", "w"], 0.75], 2.5], 10, ["+", ["get", "w"], 3], 13, ["+", ["*", ["get", "w"], 1.6], 4]]}});
 map.addLayer({id:"divv", type:"line", source:"divv", filter:["all", ["!=", ["get", "k"], "coupure"], ["!=", ["get", "tir"], 1]], layout:{"line-join":"round", "line-cap":"round"},
  paint:{"line-color":["get", "c"], "line-opacity":["get", "o"], "line-width":larg}});
 map.addLayer({id:"divv-tir", type:"line", source:"divv", filter:["all", ["!=", ["get", "k"], "coupure"], ["==", ["get", "tir"], 1]], layout:{"line-join":"round"},
  paint:{"line-color":["get", "c"], "line-opacity":["get", "o"], "line-width":larg, "line-dasharray":[2.2, 1.4]}});
 // voies ferrées : trait noir coupé de blanc (convention des cartes)
 map.addLayer({id:"divv-fer", type:"line", source:"divv", filter:["==", ["get", "k"], "fer"], paint:{"line-color":"#fff", "line-width":["interpolate", ["linear"], ["zoom"], 7, 1, 10, 1.6, 13, 2.4], "line-dasharray":[3, 3]}});
 map.addSource("divp", {type:"geojson", data:FC([])});
 // étiquettes : masquage par collision (pas de recouvrement ; priorité par « ordre », la plus petite valeur d'abord)
 map.addLayer({id:"divp", type:"symbol", source:"divp", layout:{"icon-image":["get", "ic"], "icon-anchor":["get", "anc"],
  "icon-allow-overlap":false, "icon-ignore-placement":false, "icon-padding":3, "symbol-sort-key":["get", "ordre"]}});
 for (const l of ["divp", "divv", "divv-tir", "divv-coupure", "divf", "divf-marais"]) { map.on("mouseenter", l, () => { if (tool === "info") map.getCanvas().style.cursor = "pointer"; }); map.on("mouseleave", l, () => map.getCanvas().style.cursor = ""); }
}
// image de la zone à la résolution du rendu lissé, d'après une valeur par maille interpolée (bilinéaire entre centres de mailles) : couleur(v)
function imageChamp(val, couleur){
 const n = G.n, ny = G.ny, C = tailleLisse(n), Cy = C/n*ny, I = canvasImg(C, Cy), d = I.im.data, sx = n/C, sy = ny/Cy;
 for (let y = 0; y < Cy; y++) { const fy = Math.min(ny - 1, Math.max(0, (y + 0.5)*sy - 0.5)), j0 = Math.floor(fy), j1 = Math.min(ny - 1, j0 + 1), ty = fy - j0;
  for (let x = 0; x < C; x++) { const fx = Math.min(n - 1, Math.max(0, (x + 0.5)*sx - 0.5)), i0 = Math.floor(fx), i1 = Math.min(n - 1, i0 + 1), tx = fx - i0;
   const v = (val[j0*n + i0]*(1 - tx) + val[j0*n + i1]*tx)*(1 - ty) + (val[j1*n + i0]*(1 - tx) + val[j1*n + i1]*tx)*ty;
   const col = couleur(v, j0*n + i0); if (!col) continue; const p = (y*C + x)*4; d[p] = col[0]; d[p+1] = col[1]; d[p+2] = col[2]; d[p+3] = col[3]; } }
 I.g.putImageData(I.im, 0, 0); return I.c;
}
let DIV_IMG = {};   // clé de la dernière image de chaque couche raster (évite de redessiner une image inchangée)
function imageDiv(id, on, cle, fabrique, opacite){
 const vis = on && !!map.getLayer(id);
 if (!on) { if (map.getLayer(id)) map.setLayoutProperty(id, "visibility", "none"); return; }
 if (DIV_IMG[id] !== cle || !map.getLayer(id)) { setImage(id, fabrique(), opacite, "roads-casing"); DIV_IMG[id] = cle; }
 map.setLayoutProperty(id, "visibility", "visible"); return vis;
}
const BORD_ETIQ_KM = 6;   // ≈ une demi-étiquette à la vue d'ensemble des 120 km (≈ 0,1 km par pixel sur un écran de 1600 px)
function renderDiv(){
 if (!mapReady || !map.getSource("divv")) return;
 const vis = (id, on) => { if (map.getLayer(id)) map.setLayoutProperty(id, "visibility", on ? "visible" : "none"); };
 ["roads-casing", "roads", "roads-tunnel"].forEach(l => vis(l, $("lay-roads").checked && !divOn("div-rt")));   // routes par classe à la place du réseau ordinaire
 if (!estDiv() || !G.div) { for (const s of ["divv", "divp", "divf"]) map.getSource(s).setData(FC([])); for (const l of ["divr", "divhyp", "divcmd", "divvl"]) vis(l, false); return; }
 const D = G.div, n = G.n, ny = G.ny, L = [], Pts = [], Pol = [], k0 = G.id + "|" + D.ms + "|" + JSON.stringify(D.R);
 const ligne = (coords, props) => L.push({type:"Feature", properties:Object.assign({w:2, o:1, c:"#000", halo:0, tir:0}, props), geometry:{type:"LineString", coordinates:coords}});
 const lignesCadre = (g, props) => { for (const l of AD.couperZone(g)) ligne(l, props); };   // coupées au cadre, ou au rectangle orienté
 // étiquette près du bord ouest ou est (moins de BORD_ETIQ_KM) : ancrée de ce côté pour rester dans le cadre de la zone (elle passait sinon
 // sous le panneau, à gauche : « PH10 » de la démonstration)
 const largKm = AD.posKm(G.b.e, G.b.n)[0], cote = (a, d) => a === "center" ? d : /^(top|bottom)$/.test(a) ? a + "-" + d : a;
 const point = (ll, props) => { const p = Object.assign({anc:"center", ordre:0}, props), x = AD.posKm(ll[0], ll[1])[0];
  if (x < BORD_ETIQ_KM) p.anc = cote(p.anc, "left"); else if (x > largKm - BORD_ETIQ_KM) p.anc = cote(p.anc, "right");
  Pts.push(ptFeat(ll, p)); };
 const poly = (rings, props) => Pol.push({type:"Feature", properties:Object.assign({o:0.3, c:"#000"}, props), geometry:{type:"Polygon", coordinates:rings}});
 const contour = (mask, props) => { for (const l of contours(mask, n, G.b, ny)) ligne(l, props); };
 const nf = (v, d = 0) => (+v).toLocaleString("fr-FR", {minimumFractionDigits:d, maximumFractionDigits:d});
 // teintes hypsométriques, dénivelée locale, vues à longue portée : images de la zone (refaites seulement si l'analyse a changé)
 const RL = D.relief, VL = D.vuesLongues;
 imageDiv("divhyp", divOn("div-hyp") && RL, k0, () => imageChamp(G.el, (v, c) => { if (G.L.eau[c] >= 0.5 && G.el[c] <= 0) return null; const H = RL.hypso, q = Math.max(0, Math.min(H.paliers.length - 1, Math.floor((v - H.bas)/H.pas))); return H.paliers[q].couleur.concat(170); }), 1);
 imageDiv("divcmd", divOn("div-cmd") && RL, k0, () => imageChamp(RL.commandement.val, v => CMDC[AD.classeCmd(v)]), 1);
 imageDiv("divvl", divOn("div-vl") && VL, k0, () => { const C = tailleLisse(n), Cy = C/n*ny, I = canvasImg(C, Cy), d = I.im.data;
  for (let q = 1; q <= 3; q++) { const up = masqueLisse(VL.cnt.map(v => v >= q ? 1 : 0), n, C, ny, Cy); for (let p = 0; p < C*Cy; p++) if (!up[p]) { const col = VLC[q]; d[p*4] = col[0]; d[p*4+1] = col[1]; d[p*4+2] = col[2]; d[p*4+3] = col[3]; } }
  I.g.putImageData(I.im, 0, 0); return I.c; }, 1);
 // aplats et hachures (image de la zone, même résolution que le fond de mobilité). L'image de 120 km est réduite d'environ moitié à l'écran
 // sur la vue d'ensemble : traits de hachure de 4 pixels tous les 16 (≈ 2 pixels d'écran tous les 8) sur un aplat léger de la même couleur.
 const C = tailleLisse(n), Cy = C/n*ny, I = canvasImg(C, Cy), d = I.im.data, k = Math.max(1, C/1920); let rien = true;
 const remplir = (mask, fond, trait, pat) => { const up = masqueLisse(mask, n, C, ny, Cy); for (let y = 0; y < Cy; y++) for (let x = 0; x < C; x++) { const p = y*C + x; if (up[p]) continue;
  const col = pat && pat(x, y) ? trait : fond; if (!col) continue; d[p*4] = col[0]; d[p*4+1] = col[1]; d[p*4+2] = col[2]; d[p*4+3] = col[3]; rien = false; } };
 const hach = (pas, sens, larg) => (x, y) => ((sens > 0 ? x + y : x + C - y) % Math.round(pas*k)) < larg*k;
 const croise = (pas, larg) => (x, y) => hach(pas, 1, larg)(x, y) || hach(pas, -1, larg)(x, y);
 const N = n*ny, masque = f => { const m = new Uint8Array(N); for (let c = 0; c < N; c++) if (f(c)) m[c] = 1; return m; };
 if (divOn("div-ob")) { const O = D.obstacles, M = O.mask;
  const mm = masque(c => M[c] === AD.OBS.massif), ma = masque(c => M[c] === AD.OBS.agglomeration), mc = masque(c => M[c] === AD.OBS.crete);
  remplir(mm, [27,94,32,60], [27,94,32,235], hach(16, 1, 4)); contour(mm, {k:"massif", c:DIVC.massif, w:2.4});
  remplir(ma, [55,71,79,80], [38,50,56,235], croise(14, 3)); contour(ma, {k:"agglo", c:DIVC.agglo, w:2});
  remplir(mc, [141,78,26,90], [141,78,26,210], hach(10, -1, 3)); contour(mc, {k:"crete", c:DIVC.crete, w:2.4, halo:1});
  const mp = masque(c => M[c] === AD.OBS.plan_eau); remplir(mp, [13,71,161,150]); contour(mp, {k:"plan", c:DIVC.plan, w:2}); }   // plans d'eau majeurs
 // cours d'eau par franchissabilité (toutes les rivières et canaux) ; les coupures humides majeures en trait plus large
 if (divOn("div-fr") && D.coursEau) D.coursEau.forEach((ce, i) => { const cat = AD.categorieFranch(ce.bloque), maj = D.obstacles.coupures.some(c => c.nom === ce.nom && c.majeure);
  for (const ri of ce.troncons) lignesCadre(G.rivs[ri].g, {k:"coupure", i, c:FRANCH[cat].c, o:0.55, w:maj ? 4.5 : 3}); });
 // zone basse en aval des barrages (approximative) : hachures rouge-orangé
 const IF = D.infra;
 if (divOn("div-bar") && IF) { const za = new Uint8Array(N); for (const o of IF.ouvrages) if (o.aval) for (const c of o.aval.cells) za[c] = 1;
  if (za.some(v => v)) { remplir(za, [216,67,21,40], [216,67,21,200], hach(10, 1, 2)); contour(za, {k:"aval", c:DIVC.aval, w:1.6, tir:1}); } }
 // relief : lignes de crête
 if (divOn("div-cr") && RL) RL.cretes.forEach((cr, i) => ligne(cr.g, {k:"ligneCrete", i, c:DIVC.ligneCrete, w:2.6, halo:1}));
 // réseaux
 const RS = D.reseaux;
 if (divOn("div-rt")) G.ways.forEach(w => { if (w.rail) return; const q = AD.classeRoute(w.hw); if (q < 0) return; const K = AD.CLASSES_ROUTE[q].k, st = ROUTEC[K];
  lignesCadre(w.g, {k:"route", rc:K, nm:w.nm || "", c:st.c, w:/_link$/.test(w.hw) ? st.w*0.6 : st.w, halo:q < 2 ? 1 : 0}); });
 if (divOn("div-fer") && G.objets) { (G.objets.fer || []).forEach((l, i) => lignesCadre(l.g, {k:"fer", i, c:DIVC.fer, w:3.2}));
  RS.fer.gares.forEach((g, i) => point([g.lon, g.lat], {k:"gare", i, ic:etiquetteDiv("Gare" + (g.nm ? " " + g.nm.replace(/^Gare (de |d')?/i, "") : ""), DIVC.gare, "petit"), ordre:300 + i}));
  RS.fer.triages.forEach((t, i) => point([t.lon, t.lat], {k:"triage", i, ic:etiquetteDiv("Triage" + (t.voies ? " " + t.voies + " v." : ""), DIVC.gare, "petit"), ordre:320 + i})); }
 if (divOn("div-nd")) { RS.noeuds.forEach((x, i) => point([x.lon, x.lat], {k:"nr", i, ic:etiquetteDiv(String(x.branches), DIVC.noeud, "petit"), ordre:400 + i}));
  RS.fer.noeuds.forEach((x, i) => point([x.lon, x.lat], {k:"nf", i, ic:etiquetteDiv("F" + x.branches, DIVC.fer, "petit"), ordre:380 + i})); }
 // infrastructures
 if (divOn("div-aero") && IF) IF.aerodromes.forEach((a, i) => { if (a.g) poly([a.g], {k:"aero", i, c:DIVC.aero, o:0.2});
  for (const p of a.pistes) ligne(p.g, {k:"piste", i, c:DIVC.aero, w:5});
  point([a.lon, a.lat], {k:"aero", i, ic:etiquetteDiv(`${a.nom} piste ${a.piste_max_m ? nf(a.piste_max_m/1000, 1) + " km" : "?"}`, DIVC.aero, "bulle"), anc:"top", ordre:150 + i}); });
 if (divOn("div-port") && IF) IF.ports.forEach((p, i) => { if (p.g) poly([p.g], {k:"port", i, c:DIVC.port, o:0.25});
  point([p.lon, p.lat], {k:"port", i, ic:etiquetteDiv(`${p.nom} port`, DIVC.port, "bulle"), anc:"bottom", ordre:160 + i}); });
 if (divOn("div-bar") && IF) IF.ouvrages.forEach((o, i) => { if (o.g) ligne(o.g, {k:"ouv", i, c:o.t === "digue" ? "#6d4c41" : DIVC.barrage, w:o.t === "barrage" ? 5 : 3.2, halo:1});
  if (o.t !== "digue") point([o.lon, o.lat], {k:"ouv", i, ic:etiquetteDiv(o.t === "barrage" ? "Barrage" : "Seuil", DIVC.barrage, "petit"), anc:"left", ordre:170 + i}); });
 if (divOn("div-ht") && IF) IF.lignes.forEach((l, i) => lignesCadre(l.g, {k:"ht", i, c:DIVC.ht, w:l.kv >= 300 ? 2.4 : 1.6, tir:1, o:0.9}));
 // localités par emprise : contour et étiquette (nom, surface), les plus grandes d'abord en cas de collision
 const LO = D.localites;
 if (divOn("div-loc") && LO) { const cl = new Int8Array(N).fill(-1); LO.liste.forEach(x => x.cells.forEach(c => cl[c] = x.classe));
  for (let q = 0; q < LOCC.length; q++) { const m = masque(c => cl[c] === q || (q === LOCC.length - 1 && cl[c] > q)); if (m.some(v => v)) contour(m, {k:"locz", c:LOCC[q], w:1.4, o:0.9}); } }
 if (divOn("div-loc") && LO) LO.liste.forEach((x, i) => { point([x.lon, x.lat], {k:"loc", i, ic:etiquetteDiv(`${x.nom || "Localité"} ${nf(x.area, x.area < 10 ? 1 : 0)} km²`, LOCC[Math.min(LOCC.length - 1, x.classe)], x.classe >= 2 ? "bulle" : "petit"), ordre:50 + i}); });
 // littoral et zones humides
 const LT = D.littoral;
 if (divOn("div-lit") && LT) { (G.objets && G.objets.cote || []).forEach(l => lignesCadre(l, {k:"cote", c:DIVC.cote, w:3.4, halo:1}));
  LT.marais.forEach((m, i) => poly(m.g, {k:"marais", i, c:DIVC.marais, o:1}));
  LT.lagunes.forEach((m, i) => poly(m.g, {k:"lagune", i, c:DIVC.lagune, o:0.55}));
  LT.embouchures.forEach((e, i) => point([e.lon, e.lat], {k:"emb", i, ic:etiquetteDiv(e.delta ? `Delta ${e.bras} bras` : "Embouchure", DIVC.delta, "petit"), ordre:180 + i})); }
 if (divOn("div-ct")) { const lab = D.compartiments.lab;
  D.compartiments.liste.forEach((t, i) => { contour(masque(c => lab[c] === i + 1), {k:"ct", i, c:DIVC.ct, w:1.8, tir:1, o:0.95}); point([t.lon, t.lat], {k:"ct", i, ic:etiquetteDiv(t.nom, DIVC.ct, "bulle"), ordre:20 + i}); }); }
 // points hauts : étiquette au-dessus du point (triangle, nom et altitude), les plus proéminents d'abord en cas de collision
 if (divOn("div-ph")) D.pointsHauts.map((h, i) => [h, i]).sort((a, b) => (b[0].proeminence_m || 0) - (a[0].proeminence_m || 0) || b[0].alt - a[0].alt).forEach(([h, i], r) => {
  point([h.lon, h.lat], {k:"ph", i, ic:etiquetteDiv(`${h.nom} ${Math.round(h.alt)} m`, DIVC.ph, "sommet"), anc:"bottom", ordre:r}); });
 map.getSource("divv").setData(FC(L)); map.getSource("divp").setData(FC(Pts)); map.getSource("divf").setData(FC(Pol));
 if (rien) vis("divr", false); else { I.g.putImageData(I.im, 0, 0); setImage("divr", I.c, 1, "roads-casing"); vis("divr", true); }
 for (const l of ["divhyp", "divcmd", "divvl", "divr"]) if (map.getLayer(l)) map.moveLayer(l, SOUS());   // ordre : teintes, dénivelée, vues, obstacles (sous les routes)
 majLegCarte();
}
// légende des couches divisionnaires cochées (légende sur la carte) : seulement ce qui est présent dans la zone
function legendeDiv(sw, trait){
 if (!estDiv() || !G.div) return [];
 const out = [], on = id => $(id) && $(id).checked, D = G.div, nf = (v, d = 0) => (+v).toLocaleString("fr-FR", {minimumFractionDigits:d, maximumFractionDigits:d});
 const degrade = (cols, t) => sw(`width:44px;background:linear-gradient(90deg,${cols.join(",")})`, t), rgba = c => `rgba(${c[0]},${c[1]},${c[2]},${(c[3]/255).toFixed(2)})`;
 if (on("div-hyp") && D.relief) { const H = D.relief.hypso; out.push(degrade(H.paliers.map(p => `rgb(${p.couleur.join(",")})`), `Altitude ${Math.round(H.bas)} à ${Math.round(H.haut)} m, paliers de ${H.pas} m`)); }
 if (on("div-cmd") && D.relief) out.push(degrade(CMDC.slice(1).map(rgba), `Dénivelée locale 25 → 200 m et plus`));
 if (on("div-vl") && D.vuesLongues) out.push(degrade(VLC.slice(1).map(rgba), `Vu de 1, 2, 3 PH et plus (${nf(D.vuesLongues.portee_m/1000)} km)`));
 if (on("div-cr") && D.relief && D.relief.cretes.length) out.push(trait(DIVC.ligneCrete, "Ligne de crête"));
 if (on("div-ph")) out.push(sw(`background:${DIVC.ph}`, "Point haut (PH, altitude)"));
 if (on("div-fr") && D.coursEau) { const cats = new Set(D.coursEau.map(c => AD.categorieFranch(c.bloque))); for (const k of ["toutes", "roue_log", "log", "aucune", "autre"]) if (cats.has(k)) out.push(sw(`background:${FRANCH[k].c};opacity:.75`, FRANCH[k].t)); }
 if (on("div-lit") && D.littoral) { const LT = D.littoral;
  if (LT.cote_km > 0) out.push(trait(DIVC.cote, "Trait de côte"));
  if (LT.marais.length) out.push(sw(`background:repeating-linear-gradient(0deg,${DIVC.marais} 0 1px,rgba(0,137,123,.18) 1px 4px)`, "Zone humide (marais)"));
  if (LT.lagunes.length) out.push(sw(`background:rgba(79,195,247,.6);border:1px solid ${DIVC.lagune}`, "Lagune"));
  if (LT.embouchures.length) out.push(sw(`background:${DIVC.delta}`, "Embouchure, delta (bras)")); }
 if (on("div-rt") && D.reseaux) for (const r of D.reseaux.routes) if (r.nb) out.push(sw(`height:${Math.max(2, Math.round(ROUTEC[r.k].w))}px;background:${ROUTEC[r.k].c};vertical-align:3px;border-radius:0`, r.t));
 if (on("div-fer") && D.reseaux && D.reseaux.fer.km > 0) out.push(sw(`height:4px;background:repeating-linear-gradient(90deg,${DIVC.fer} 0 6px,#fff 6px 10px);border:1px solid ${DIVC.fer};vertical-align:2px;border-radius:0`, "Voie ferrée, gare, triage"));
 if (on("div-nd") && D.reseaux && (D.reseaux.noeuds.length || D.reseaux.fer.noeuds.length)) out.push(sw(`background:${DIVC.noeud};border-radius:7px`, "Nœud : nombre de branches (F : fer)"));
 if (on("div-aero") && D.infra && D.infra.aerodromes.length) out.push(sw(`background:rgba(69,90,100,.25);border:2px solid ${DIVC.aero}`, "Aérodrome, longueur de piste"));
 if (on("div-port") && D.infra && D.infra.ports.length) out.push(sw(`background:rgba(21,101,192,.3);border:1px solid ${DIVC.port}`, "Port"));
 if (on("div-bar") && D.infra && D.infra.ouvrages.length) { out.push(trait(DIVC.barrage, "Barrage, seuil, digue"));
  if (D.infra.ouvrages.some(o => o.aval && o.aval.cells.length)) out.push(sw(`background:repeating-linear-gradient(45deg,${DIVC.aval} 0 2px,rgba(216,67,21,.15) 2px 6px);border:1px dashed ${DIVC.aval}`, "Plus bas que la retenue (approx.)")); }
 if (on("div-ht") && D.infra && D.infra.lignes.length) out.push(trait(DIVC.ht, "Ligne électrique ≥ 60 kV", true));
 if (on("div-loc") && D.localites && D.localites.liste.length) out.push(sw(`background:linear-gradient(90deg,${LOCC.join(",")})`, "Localité : nom, emprise (km²)"));
 if (on("div-ob")) out.push(sw(`background:repeating-linear-gradient(45deg,${DIVC.massif} 0 2px,rgba(27,94,32,.25) 2px 7px);border:1px solid ${DIVC.massif}`, "Massif"),
  sw(`background:repeating-linear-gradient(45deg,#263238 0 2px,transparent 2px 6px),repeating-linear-gradient(-45deg,#263238 0 2px,rgba(55,71,79,.3) 2px 6px);border:1px solid ${DIVC.agglo}`, "Agglomération"),
  sw(`background:repeating-linear-gradient(-45deg,${DIVC.crete} 0 2px,rgba(141,78,26,.35) 2px 5px);border:1px solid ${DIVC.crete}`, "Ligne de hauteurs"), sw(`background:rgba(13,71,161,.6);border:1px solid ${DIVC.plan}`, "Plan d'eau majeur"));
 if (on("div-ct")) out.push(trait(DIVC.ct, "Compartiment de terrain (T)", true));
 return out;
}
