/* moteur-terrain.js – moteur de calcul unique des outils terrain-gtia (outil terrain, Ennemi prépa, Ennemi conduite).
   Toute correction du modèle se fait ici, une seule fois.
   Variables globales attendues : G (zone chargée) et P (paramètres terrain). */
"use strict";
const ARMS = ["chenille","roue","logistique","fantassin"];
const ARM_LBL = {chenille:"Chenillé", roue:"Roue", logistique:"Logistique (gros porteur)", fantassin:"Fantassin (à pied)"};
const ARM_BIT = {chenille:1, roue:2, logistique:4, fantassin:8};
/* ---------- échelons (socle Division, 01/12/2026) ----------
   GTIA : zone carrée de 10 à 50 km, maille 100 m (ou 200 m), 4 classes, OpenStreetMap complet (comportement d'origine).
   DIV  : zone rectangulaire de 120 km de front sur 40 km de profondeur, maille 500 m (240 × 80 mailles), 3 classes (pas de fantassin),
          OpenStreetMap « structurant » (requête allégée, donnees-osm.js), usage sur ordinateur.
   La grille est nx × ny : G.n = nx (nombre de colonnes, pas de ligne des indices j*n + i), G.ny = ny (nombre de lignes, = n si absent).
   Sur une zone carrée (GTIA), ny = n et tous les calculs sont identiques à ceux d'avant le socle (tests/moteur.js). */
const ARMS_DIV = ["chenille","roue","logistique"];
const ECHELONS = {
 GTIA:{code:"GTIA", nom:"GTIA", front_km:null, profondeur_km:null, maille_m:100, sur_echantillonnage:4, profil_osm:"complet", classes:ARMS},
 DIV:{code:"DIV", nom:"Division", front_km:120, profondeur_km:40, maille_m:500, sur_echantillonnage:4, profil_osm:"structurant", classes:ARMS_DIV}
};
// classes calculées pour une zone (G par défaut) : 3 en Division, 4 sinon
function armesDe(g){ return g && g.echelon === "DIV" ? ARMS_DIV : ARMS; }
const armes = () => armesDe(G);
// dimensions d'une zone : complète ny (lignes), S (pixels du raster fin par maille) et Wy (hauteur du raster fin) si absents (zone carrée d'avant le socle)
function dimsG(g){
 g = g || G;
 if (!g.ny) g.ny = g.n;
 if (!g.S) g.S = g.W && g.n ? Math.round(g.W/g.n) : S;
 if (!g.Wy) g.Wy = g.ny*g.S;
 return g;
}
/* ---------- géométrie ---------- */
function bboxFrom(c, sizeM){
 const dLat = sizeM/2/110574, dLon = sizeM/2/(111320*Math.cos(c.lat*Math.PI/180));
 return {w:c.lng-dLon, e:c.lng+dLon, s:c.lat-dLat, n:c.lat+dLat};
}
// emprise rectangulaire centrée sur c ({lng, lat}) : largeurM d'ouest en est (front), hauteurM du sud au nord (profondeur)
function bboxRect(c, largeurM, hauteurM){
 const dLat = hauteurM/2/110574, dLon = largeurM/2/(111320*Math.cos(c.lat*Math.PI/180));
 return {w:c.lng-dLon, e:c.lng+dLon, s:c.lat-dLat, n:c.lat+dLat};
}
// emprise de l'échelon Division (120 × 40 km) centrée sur c ; orientation fixe : front d'ouest en est
function bboxDivision(c){ const E = ECHELONS.DIV; return bboxRect(c, E.front_km*1000, E.profondeur_km*1000); }
/* ---------- rectangle orienté, calcul masqué (02/12/2026) ----------
   Orientation = azimut (degrés, sens horaire depuis le nord) vers lequel fait face le front : le front (grand côté en Division, 120 km)
   est perpendiculaire à cet azimut. 0 = front d'ouest en est, comportement d'origine. 180 donne le même cadre que 0 (et, pour le carré GTIA,
   90 et 270 aussi) : ces valeurs sont traitées comme 0, rien n'est orienté ni masqué (résultats identiques au bit près).
   La grille reste alignée nord-sud sur l'emprise englobante (bbox) du rectangle tourné ; les mailles dont le centre est hors du rectangle
   sont HORS ZONE (G.masque[c] = 0) : ni mobilité, ni obstacles, ni points hauts, ni comptes. Classe de mobilité hors zone : HORS_ZONE (4). */
const HORS_ZONE = 4;
const KY_M = 110574, kxDe = lat => 111320*Math.cos(lat*Math.PI/180);   // mêmes constantes que bboxRect
// orientation utile (0 si le cadre tourné est le cadre d'origine), arrondie au dixième de degré, dans [0, 360)
function orientationUtile(deg, carre){
 let a = Math.round((((+deg || 0) % 360) + 360) % 360*10)/10; if (a >= 360) a = 0;
 const p = carre ? 90 : 180; return a % p === 0 ? 0 : a;
}
// rectangle de frontM (perpendiculaire à l'azimut deg) sur profM (le long de l'azimut), centré sur c ({lng, lat})
// coins : avant gauche, avant droit, arrière droit, arrière gauche (vus face à l'azimut), en [lon, lat]
function cadreOriente(c, frontM, profM, deg){
 const t = deg*Math.PI/180, kx = kxDe(c.lat), F = frontM/2, D = profM/2, ct = Math.cos(t), st = Math.sin(t);
 const pt = (u, v) => [c.lng + (u*ct + v*st)/kx, c.lat + (-u*st + v*ct)/KY_M];
 return {orientation_deg:deg, centre:[c.lng, c.lat], front_m:frontM, profondeur_m:profM, coins:[pt(-F, D), pt(F, D), pt(F, -D), pt(-F, -D)]};
}
// le point (lon, lat) est-il dans le rectangle orienté ? (projection locale autour du centre, comme bboxRect)
function dansCadreOriente(cad, lon, lat){
 const t = cad.orientation_deg*Math.PI/180, x = (lon - cad.centre[0])*kxDe(cad.centre[1]), y = (lat - cad.centre[1])*KY_M;
 const u = x*Math.cos(t) - y*Math.sin(t), v = x*Math.sin(t) + y*Math.cos(t);
 return Math.abs(u) <= cad.front_m/2 + 1e-6 && Math.abs(v) <= cad.profondeur_m/2 + 1e-6;
}
// emprise d'une analyse : {b, n (colonnes), ny (lignes), cadre (null sans orientation)} ; c = {lng, lat} ; echelon "GTIA" (zone carrée de
// sizeKm) ou "DIV" ; sans orientation : exactement l'emprise et la grille d'avant (bboxFrom, bboxDivision)
function empriseAnalyse(c, echelon, sizeKm, cell, deg){
 const div = echelon === "DIV", E = ECHELONS.DIV, a = orientationUtile(deg, !div);
 if (!a) { if (div) return {b:bboxDivision(c), n:Math.round(E.front_km*1000/cell), ny:Math.round(E.profondeur_km*1000/cell), cadre:null};
  const n = Math.round(sizeKm*1000/cell); return {b:bboxFrom(c, sizeKm*1000), n, ny:n, cadre:null}; }
 const F = div ? E.front_km*1000 : sizeKm*1000, D = div ? E.profondeur_km*1000 : sizeKm*1000, t = a*Math.PI/180, ac = Math.abs(Math.cos(t)), as = Math.abs(Math.sin(t));
 const n = Math.ceil((F*ac + D*as)/cell - 1e-6), ny = Math.ceil((F*as + D*ac)/cell - 1e-6);
 return {b:bboxRect(c, n*cell, ny*cell), n, ny, cadre:cadreOriente(c, F, D, a)};
}
// masque de la zone g (Uint8Array n × ny, 1 = maille dont le centre est dans le rectangle orienté) ; null sans orientation
// zone raccordée (g.raccord) : réunion des cadres des zones sources (masqueReunion)
function masqueCadre(g){
 g = g || G; if (g.raccord) return masqueReunion(g); if (!g.cadre) return null;
 const n = g.n, ny = g.ny || n, b = g.b, m = new Uint8Array(n*ny);
 for (let j = 0; j < ny; j++) for (let i = 0; i < n; i++) m[j*n + i] = dansCadreOriente(g.cadre, b.w + (i + 0.5)/n*(b.e - b.w), b.n - (j + 0.5)/ny*(b.n - b.s)) ? 1 : 0;
 return m;
}
// pose G.masque (masque lu, s'il a la bonne taille, sinon recalculé depuis le cadre) ; zone sans cadre : aucun masque
function poserMasque(g, lu){ g = g || G; const N = g.n*(g.ny || g.n);
 if (!g.cadre && !g.raccord) { delete g.masque; return g; }
 g.masque = lu && lu.length === N ? lu : masqueCadre(g); return g; }
const dansZone = c => !G.masque || G.masque[c] === 1;
// nombre de mailles de la zone (toutes, sans orientation)
function nbZone(g){ g = g || G; const N = g.n*(g.ny || g.n); if (!g.masque) return N; let s = 0; for (let c = 0; c < N; c++) s += g.masque[c]; return s; }
// contour de la zone (anneau fermé [lon, lat]) : rectangle orienté, sinon cadre de l'emprise
// zone raccordée : plus grand contour de la réunion (tous les contours : contoursZone)
function anneauZone(g){ g = g || G; if (g.raccord) return g.raccord.contours[0]; if (g.cadre) { const k = g.cadre.coins; return [k[0], k[1], k[2], k[3], k[0]]; } return ring(g.b); }
// voile « hors zone » : emprise (élargie d'une maille) percée du rectangle orienté ; null sans orientation
// zone raccordée : emprise percée de chaque contour extérieur de la réunion ; un trou de la réunion (zones en anneau) est voilé à part
function voileHorsZone(g){ g = g || G; if (!g || (!g.cadre && !g.raccord)) return null;
 const b = g.b, dx = (b.e - b.w)/(g.n || 1), dy = (b.n - b.s)/(g.ny || g.n || 1), e = [[b.w - dx, b.n + dy], [b.e + dx, b.n + dy], [b.e + dx, b.s - dy], [b.w - dx, b.s - dy], [b.w - dx, b.n + dy]];
 if (g.raccord) { const C = g.raccord.contours, ext = C.filter(r => _aireSignee(r) > 0), trous = C.filter(r => _aireSignee(r) <= 0);
  return {type:"Feature", properties:{}, geometry:{type:"MultiPolygon", coordinates:[[e, ...ext.map(r => r.slice().reverse())], ...trous.map(r => [r])]}}; }
 return {type:"Feature", properties:{}, geometry:{type:"Polygon", coordinates:[e, anneauZone(g).slice().reverse()]}}; }
/* découpe au polygone convexe poly (anneau [lon, lat], fermé ou non) : polyligne g → liste de polylignes dedans (Cyrus-Beck) ;
   anneau r → anneau découpé (Sutherland-Hodgman, [] s'il est dehors). Calcul dans le plan lon/lat : le rectangle orienté y est un
   parallélogramme (projection locale linéaire), donc convexe. */
function _convexe(poly){ const p = poly.length > 1 && poly[0][0] === poly[poly.length-1][0] && poly[0][1] === poly[poly.length-1][1] ? poly.slice(0, -1) : poly.slice();
 let a = 0; for (let q = 0; q < p.length; q++) { const u = p[q], v = p[(q + 1) % p.length]; a += u[0]*v[1] - v[0]*u[1]; } return a < 0 ? p.reverse() : p; }   // sens direct
function couperLignePoly(g, poly){
 const P_ = _convexe(poly), out = []; let run = [];
 const fin = () => { if (run.length > 1) out.push(run); run = []; };
 for (let q = 1; q < g.length; q++) {
  const A = g[q-1], B = g[q], dx = B[0] - A[0], dy = B[1] - A[1]; let t0 = 0, t1 = 1, ok = true;
  for (let k = 0; k < P_.length && ok; k++) { const u = P_[k], v = P_[(k + 1) % P_.length], nx = -(v[1] - u[1]), ny = v[0] - u[0];   // normale intérieure (sens direct)
   const num = (A[0] - u[0])*nx + (A[1] - u[1])*ny, den = dx*nx + dy*ny;
   if (den === 0) { if (num < 0) ok = false; continue; }
   const t = -num/den; if (den > 0) { if (t > t0) t0 = t; } else { if (t < t1) t1 = t; } if (t0 > t1) ok = false; }
  if (!ok) { fin(); continue; }
  const A2 = t0 > 0 ? [A[0] + dx*t0, A[1] + dy*t0] : A, B2 = t1 < 1 ? [A[0] + dx*t1, A[1] + dy*t1] : B;
  if (!run.length || t0 > 0) { fin(); run.push(A2); }
  run.push(B2); if (t1 < 1) fin(); }
 fin(); return out;
}
function couperAnneauPoly(r, poly){
 const P_ = _convexe(poly), ferme = r.length > 1 && r[0][0] === r[r.length-1][0] && r[0][1] === r[r.length-1][1];
 let s = ferme ? r.slice(0, -1) : r.slice();
 for (let k = 0; k < P_.length && s.length; k++) { const u = P_[k], v = P_[(k + 1) % P_.length], ins = p => (v[0] - u[0])*(p[1] - u[1]) - (v[1] - u[1])*(p[0] - u[0]) >= 0;
  const o = [];
  for (let q = 0; q < s.length; q++) { const A = s[q], B = s[(q + 1) % s.length], ia = ins(A), ib = ins(B);
   if (ia) o.push(A);
   if (ia !== ib) { const ex = B[0] - A[0], ey = B[1] - A[1], wx = v[0] - u[0], wy = v[1] - u[1], d = ex*wy - ey*wx;
    if (d !== 0) { const t = ((u[0] - A[0])*wy - (u[1] - A[1])*wx)/d; o.push([A[0] + ex*t, A[1] + ey*t]); } } }
  s = o; }
 return s.length >= 3 ? [...s, s[0]] : [];
}
// dossiers d'export (CG.kml, CG.nvg) coupés au rectangle orienté de g : points hors zone retirés, lignes et polygones découpés ;
// zone sans orientation : dossiers rendus tels quels
// zone raccordée : coupés à la réunion des cadres des zones sources (lignes : réunion des morceaux ; polygones : morceaux disjoints)
function couperDossiersZone(D, g){ g = g || G; if (!g || (!g.cadre && !g.raccord)) return D;
 if (g.raccord) { const A = g.raccord.sources.map(x => x.anneau);
  return D.map(d => Object.assign({}, d, {items:(d.items || []).flatMap(it => {
   if (it.pt) return dansReunion(A, it.pt[0], it.pt[1]) ? [it] : [];
   if (it.ligne) return couperLignePolys(it.ligne, A).map(l => Object.assign({}, it, {ligne:l}));
   if (it.polys) { const p = it.polys.flatMap(r => couperAnneauReunion(r, A)); return p.length ? [Object.assign({}, it, {polys:p})] : []; }
   return [it]; })})); }
 const poly = anneauZone(g);
 return D.map(d => Object.assign({}, d, {items:(d.items || []).flatMap(it => {
  if (it.pt) return dansCadreOriente(g.cadre, it.pt[0], it.pt[1]) ? [it] : [];
  if (it.ligne) return couperLignePoly(it.ligne, poly).map(l => Object.assign({}, it, {ligne:l}));
  if (it.polys) { const p = it.polys.map(r => couperAnneauPoly(r, poly)).filter(r => r.length); return p.length ? [Object.assign({}, it, {polys:p})] : []; }
  return [it]; })})); }
/* ---------- zones voisines raccordées (02/12/2026) ----------
   Plusieurs zones enregistrées du même échelon et de la même maille, accolées ou se chevauchant, forment une NOUVELLE zone calculée d'un bloc
   sur l'emprise englobante (nord-sud) de leur réunion. G.raccord = {sources, contours} : sources = [{id, nom, date, echelon, maille_m, anneau,
   cadre_oriente?}] (anneau = cadre de la zone source, quadrilatère convexe [lon, lat] fermé : rectangle nord-sud ou rectangle orienté) ;
   contours = contour(s) de la réunion, recalculés à la lecture. Masque (G.masque) : centre de maille dans au moins un cadre ; hors de la
   réunion, mêmes règles que hors du rectangle orienté (classe HORS_ZONE, rien de compté ni de dessiné). Les zones sources restent intactes. */
// plafonds de l'emprise englobante (km²) : GTIA = 50 × 50 km, la plus grande zone GTIA déjà analysée d'un bloc (250 000 mailles de 100 m) ;
// Division = 3 fois le rectangle de 4 800 km² (57 600 mailles de 500 m, un peu plus que l'emprise du rectangle orienté à 45°, 2,7 fois)
const RACCORD_MAX_KM2 = {GTIA:2500, DIV:14400}, RACCORD_MAX_ZONES = 6;
const _aireSignee = r => { let a = 0; for (let q = 0; q < r.length - 1; q++) a += r[q][0]*r[q+1][1] - r[q+1][0]*r[q][1]; return a/2; };
// point dans un polygone convexe (sens direct, ouvert) ; tol en degrés (bord compris)
function _dansConvexe(P_, x, y, tol){
 for (let k = 0; k < P_.length; k++) { const u = P_[k], v = P_[(k + 1) % P_.length], ex = v[0] - u[0], ey = v[1] - u[1];
  if (ex*(y - u[1]) - ey*(x - u[0]) < -(tol || 0)*Math.hypot(ex, ey)) return false; }
 return true;
}
const _RC = new WeakMap();   // anneaux → polygones convexes en sens direct (cache)
const _convexes = A => { let c = _RC.get(A); if (!c) { c = A.map(_convexe); _RC.set(A, c); } return c; };
// le point (lon, lat) est-il dans la réunion des anneaux A ? (bord compris, à 1e-9 degré près : zones exactement accolées sans couture)
function dansReunion(A, lon, lat){ const PS = _convexes(A); for (const P_ of PS) if (_dansConvexe(P_, lon, lat, 1e-9)) return true; return false; }
function masqueReunion(g){
 const n = g.n, ny = g.ny || n, b = g.b, m = new Uint8Array(n*ny), A = g.raccord.sources.map(x => x.anneau);
 for (let j = 0; j < ny; j++) for (let i = 0; i < n; i++) m[j*n + i] = dansReunion(A, b.w + (i + 0.5)/n*(b.e - b.w), b.n - (j + 0.5)/ny*(b.n - b.s)) ? 1 : 0;
 return m;
}
// zone découpée (rectangle orienté ou zone raccordée) : mailles hors zone masquées
const zoneDecoupee = g => !!(g && (g.cadre || g.raccord));
// le point (lon, lat) est-il dans la zone g ? (rectangle orienté, réunion des cadres, sinon emprise)
function dansZoneLL(g, lon, lat){ g = g || G;
 if (g.raccord) return dansReunion(g.raccord.sources.map(x => x.anneau), lon, lat);
 if (g.cadre) return dansCadreOriente(g.cadre, lon, lat);
 const b = g.b; return lon >= b.w && lon <= b.e && lat >= b.s && lat <= b.n; }
// contours de la zone (anneaux fermés) : un seul (rectangle orienté ou emprise) sauf pour une zone raccordée
const contoursZone = g => { g = g || G; return g.raccord ? g.raccord.contours : [anneauZone(g)]; };
// polyligne coupée à la zone g (liste de polylignes) ; zone non découpée : [polyligne]
function couperLigneZone(l, g){ g = g || G; if (g.raccord) return couperLignePolys(l, g.raccord.sources.map(x => x.anneau)); if (g.cadre) return couperLignePoly(l, anneauZone(g)); return [l]; }
// polyligne coupée à la réunion de polygones convexes : sur chaque segment, réunion des intervalles gardés par chaque polygone (Cyrus-Beck)
function couperLignePolys(g, polys){
 const PS = _convexes(polys), out = []; let run = [];
 const fin = () => { if (run.length > 1) out.push(run); run = []; };
 for (let q = 1; q < g.length; q++) {
  const A = g[q-1], B = g[q], dx = B[0] - A[0], dy = B[1] - A[1], iv = [];
  for (const P_ of PS) { let t0 = 0, t1 = 1, ok = true;
   for (let k = 0; k < P_.length && ok; k++) { const u = P_[k], v = P_[(k + 1) % P_.length], nx = -(v[1] - u[1]), ny = v[0] - u[0];
    const num = (A[0] - u[0])*nx + (A[1] - u[1])*ny, den = dx*nx + dy*ny;
    if (den === 0) { if (num < 0) ok = false; continue; }
    const t = -num/den; if (den > 0) { if (t > t0) t0 = t; } else { if (t < t1) t1 = t; } if (t0 > t1) ok = false; }
   if (ok) iv.push([t0, t1]); }
  iv.sort((a, b) => a[0] - b[0]); const M = [];
  for (const x of iv) { if (M.length && x[0] <= M[M.length-1][1] + 1e-12) M[M.length-1][1] = Math.max(M[M.length-1][1], x[1]); else M.push(x.slice()); }
  if (!M.length) { fin(); continue; }
  for (const [t0, t1] of M) {
   const A2 = t0 > 0 ? [A[0] + dx*t0, A[1] + dy*t0] : A, B2 = t1 < 1 ? [A[0] + dx*t1, A[1] + dy*t1] : B;
   if (!run.length || t0 > 0) { fin(); run.push(A2); }
   run.push(B2); if (t1 < 1) fin(); }
 }
 fin(); return out;
}
// étape de Sutherland-Hodgman sur le demi-plan à gauche (dedans) ou à droite (dehors) de l'arête u → v ; s ouvert
function _demiPlan(s, u, v, dedans){
 const o = [], cote = p => { const c = (v[0] - u[0])*(p[1] - u[1]) - (v[1] - u[1])*(p[0] - u[0]); return dedans ? c >= 0 : c <= 0; };
 for (let q = 0; q < s.length; q++) { const A = s[q], B = s[(q + 1) % s.length], ia = cote(A), ib = cote(B);
  if (ia) o.push(A);
  if (ia !== ib) { const ex = B[0] - A[0], ey = B[1] - A[1], wx = v[0] - u[0], wy = v[1] - u[1], d = ex*wy - ey*wx;
   if (d !== 0) { const t = ((u[0] - A[0])*wy - (u[1] - A[1])*wx)/d; o.push([A[0] + ex*t, A[1] + ey*t]); } } }
 return o;
}
// anneau r coupé à la réunion de polygones convexes : morceaux disjoints (r ∩ P_k privé de P_0 … P_k-1), chacun fermé ; [] s'il est dehors
function couperAnneauReunion(r, polys){
 const PS = _convexes(polys), ferme = r.length > 1 && r[0][0] === r[r.length-1][0] && r[0][1] === r[r.length-1][1], s0 = ferme ? r.slice(0, -1) : r.slice(), out = [];
 PS.forEach((P_, k) => {
  let s = s0; for (let e = 0; e < P_.length && s.length; e++) s = _demiPlan(s, P_[e], P_[(e + 1) % P_.length], true);
  let morceaux = s.length >= 3 ? [s] : [];
  for (let m = 0; m < k && morceaux.length; m++) { const Q = PS[m], nv = [];
   for (const x of morceaux) for (let i = 0; i < Q.length; i++) {   // complément du convexe Q : dehors de l'arête i, dedans des arêtes 0 … i-1 (morceaux disjoints)
    let y = _demiPlan(x, Q[i], Q[(i + 1) % Q.length], false);
    for (let e = 0; e < i && y.length; e++) y = _demiPlan(y, Q[e], Q[(e + 1) % Q.length], true);
    if (y.length >= 3 && Math.abs(_aireSignee([...y, y[0]])) > 1e-14) nv.push(y); }
   morceaux = nv; }
  for (const x of morceaux) out.push([...x, x[0]]);
 });
 return out;
}
// contour(s) de la réunion de polygones convexes : arêtes coupées aux intersections, morceaux gardés si leur côté extérieur est hors des autres
// polygones, puis chaînés en anneaux fermés (sens direct = contour extérieur, sens inverse = trou), le plus grand d'abord
function contoursReunion(polys){
 const PS = polys.map(_convexe), segs = [], EPS = 1e-7;
 const inter = (u, v, a, b) => { const rx = v[0] - u[0], ry = v[1] - u[1], sx = b[0] - a[0], sy = b[1] - a[1], d = rx*sy - ry*sx; if (Math.abs(d) < 1e-20) return null;
  const t = ((a[0] - u[0])*sy - (a[1] - u[1])*sx)/d, w = ((a[0] - u[0])*ry - (a[1] - u[1])*rx)/d;
  return t > 1e-12 && t < 1 - 1e-12 && w >= -1e-12 && w <= 1 + 1e-12 ? t : null; };
 const surBordMeme = (Q, p, dx, dy) => Q.some((a, f) => { const b = Q[(f + 1) % Q.length], ex = b[0] - a[0], ey = b[1] - a[1], L = Math.hypot(ex, ey); if (!L) return false;
  if (Math.abs(ex*(p[1] - a[1]) - ey*(p[0] - a[0]))/L > 1e-9) return false; const t = ((p[0] - a[0])*ex + (p[1] - a[1])*ey)/(L*L); return t >= 0 && t <= 1 && ex*dx + ey*dy > 0; });
 PS.forEach((P_, k) => P_.forEach((u, e) => {
  const v = P_[(e + 1) % P_.length], dx = v[0] - u[0], dy = v[1] - u[1], L = Math.hypot(dx, dy); if (!L) return;
  const ts = [0, 1]; PS.forEach((Q, m) => { if (m !== k) Q.forEach((a, f) => { const t = inter(u, v, a, Q[(f + 1) % Q.length]); if (t !== null) ts.push(t); }); });
  ts.sort((a, b) => a - b);
  for (let i = 0; i < ts.length - 1; i++) { const t0 = ts[i], t1 = ts[i+1]; if (t1 - t0 < 1e-12) continue;
   const tm = (t0 + t1)/2, mx = u[0] + dx*tm, my = u[1] + dy*tm, ox = mx + dy/L*EPS, oy = my - dx/L*EPS;   // point juste à l'extérieur (sens direct : à droite)
   if (PS.some((Q, m) => m !== k && _dansConvexe(Q, ox, oy, 0))) continue;                 // côté extérieur dans une autre zone : arête intérieure
   if (PS.some((Q, m) => m < k && surBordMeme(Q, [mx, my], dx, dy))) continue;            // arête confondue avec celle d'une zone précédente : gardée une fois
   segs.push([[u[0] + dx*t0, u[1] + dy*t0], [u[0] + dx*t1, u[1] + dy*t1]]); }
 }));
 const pres = (p, q) => Math.abs(p[0] - q[0]) < 1e-9 && Math.abs(p[1] - q[1]) < 1e-9, pris = new Uint8Array(segs.length), R = [];
 for (let s0 = 0; s0 < segs.length; s0++) { if (pris[s0]) continue; pris[s0] = 1; const r = [segs[s0][0], segs[s0][1]];
  for (let garde = 0; garde < segs.length && !pres(r[r.length-1], r[0]); garde++) { const fin = r[r.length-1]; let k = -1;
   for (let q = 0; q < segs.length; q++) if (!pris[q] && pres(segs[q][0], fin)) { k = q; break; }
   if (k < 0) break; pris[k] = 1; r.push(segs[k][1]); }
  r[r.length-1] = r[0];   // fermé sur le premier point
  // points alignés retirés (arêtes coupées en plusieurs morceaux)
  const o = [r[0]]; for (let q = 1; q < r.length - 1; q++) { const a = o[o.length-1], b = r[q], c = r[q+1]; if (Math.abs((b[0] - a[0])*(c[1] - a[1]) - (b[1] - a[1])*(c[0] - a[0])) > 1e-18) o.push(b); }
  o.push(o[0]); if (o.length >= 4) R.push(o); }
 return R.sort((a, b) => Math.abs(_aireSignee(b)) - Math.abs(_aireSignee(a)));
}
// cadre d'une zone enregistrée (document terrain-gtia) : anneaux de ses cadres ([lon, lat] fermés) ; zone raccordée : cadres de ses sources
function cadresDocument(z){
 const f = z.faits || {}, v = +z.version || 0;
 if (v >= 4 && f.raccord) { const r = lireRaccord(f.raccord); if (r) return r.sources.map(s => Object.assign({}, s, {via:{id:z.id, nom:z.nom}})); }
 const cad = v >= 4 && f.cadre_oriente ? lireCadre(f.cadre_oriente) : null, b = f.bbox, ech = z.echelon === "DIV" ? "DIV" : ECHELON_DEFAUT, cell = f.maille_m || f.cell;
 if (cad) { const k = cad.coins; return [{id:z.id, nom:z.nom, date:z.date || "", echelon:ech, maille_m:cell, anneau:[k[0], k[1], k[2], k[3], k[0]],
  cadre_oriente:{orientation_deg:cad.orientation_deg, centre:cad.centre, front_m:cad.front_m, profondeur_m:cad.profondeur_m}}]; }
 return [{id:z.id, nom:z.nom, date:z.date || "", echelon:ech, maille_m:cell, anneau:ring(b)}];
}
// zone raccordée lue dans un document (faits.raccord) : {sources, contours} ; null si absente ou incomplète (le document se lit sans masque)
function lireRaccord(x){
 if (!x || typeof x !== "object" || !Array.isArray(x.sources) || x.sources.length < 2) return null;
 const pt = p => Array.isArray(p) && p.length >= 2 && isFinite(+p[0]) && isFinite(+p[1]);
 const S_ = x.sources.map(s => s && Array.isArray(s.anneau) && s.anneau.length >= 4 && s.anneau.every(pt) ? s : null);
 if (S_.some(s => !s)) return null;
 const sources = S_.map(s => { const a = s.anneau.map(p => [+p[0], +p[1]]); if (a[0][0] !== a[a.length-1][0] || a[0][1] !== a[a.length-1][1]) a.push(a[0].slice());
  return Object.assign({id:s.id != null ? String(s.id) : "", nom:String(s.nom || ""), date:String(s.date || ""), echelon:s.echelon === "DIV" ? "DIV" : ECHELON_DEFAUT, maille_m:+s.maille_m || null, anneau:a},
   s.cadre_oriente && typeof s.cadre_oriente === "object" ? {cadre_oriente:s.cadre_oriente} : {}); });
 return {sources, contours:contoursReunion(sources.map(s => s.anneau))};
}
// distance (m) entre deux polygones convexes (0 s'ils se touchent ou se chevauchent), projection locale autour de leur latitude moyenne
function _distPolys(A, B){
 const P_ = _convexe(A), Q = _convexe(B);
 if (P_.some(p => _dansConvexe(Q, p[0], p[1], 1e-9)) || Q.some(p => _dansConvexe(P_, p[0], p[1], 1e-9))) return 0;
 const lat = (P_.concat(Q).reduce((s, p) => s + p[1], 0))/(P_.length + Q.length), kx = kxDe(lat), xy = p => [p[0]*kx, p[1]*KY_M];
 const dSeg = (p, a, b) => { const dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx*dx + dy*dy, t = l2 ? Math.max(0, Math.min(1, ((p[0] - a[0])*dx + (p[1] - a[1])*dy)/l2)) : 0; return Math.hypot(a[0] + t*dx - p[0], a[1] + t*dy - p[1]); };
 const croise = (a, b, c, d) => { const o = (p, q, r) => (q[0] - p[0])*(r[1] - p[1]) - (q[1] - p[1])*(r[0] - p[0]), o1 = o(a, b, c), o2 = o(a, b, d), o3 = o(c, d, a), o4 = o(c, d, b);
  if (o1 === 0 && o2 === 0) return false;   // segments alignés : la distance des extrémités (dSeg) dit s'ils se touchent
  return o1*o2 <= 0 && o3*o4 <= 0; };
 let best = Infinity;
 for (let i = 0; i < P_.length; i++) for (let j = 0; j < Q.length; j++) {
  const a = xy(P_[i]), b = xy(P_[(i + 1) % P_.length]), c = xy(Q[j]), d = xy(Q[(j + 1) % Q.length]);
  if (croise(a, b, c, d)) return 0;
  best = Math.min(best, dSeg(a, c, d), dSeg(b, c, d), dSeg(c, a, b), dSeg(d, a, b)); }
 return best;
}
// emprise d'une zone raccordée : {b, n, ny, raccord} ; grille nord-sud de maille cell sur l'emprise englobante des cadres, centrée sur elle
function empriseRaccord(sources, cell){
 const r = lireRaccord({sources}); if (!r) return null;
 let w = Infinity, e = -Infinity, s = Infinity, nn = -Infinity; for (const x of r.sources) for (const [lo, la] of x.anneau) { w = Math.min(w, lo); e = Math.max(e, lo); s = Math.min(s, la); nn = Math.max(nn, la); }
 const c = {lng:(w + e)/2, lat:(s + nn)/2}, n = Math.ceil((e - w)*kxDe(c.lat)/cell - 1e-6), ny = Math.ceil((nn - s)*KY_M/cell - 1e-6);
 return {b:bboxRect(c, n*cell, ny*cell), n, ny, c, raccord:r};
}
/* contrôle d'un raccord de zones enregistrées (documents terrain-gtia) : {ok:true, echelon, cell, sources, b, n, ny, raccord, km2, km2Zone, facteur,
   saisies} ou {ok:false, erreur} (message pour l'utilisateur). Refus : moins de 2 zones ou plus de RACCORD_MAX_ZONES, échelons ou mailles
   différents, zones disjointes (aucun contact ni chevauchement), contact en un point seulement, emprise au-delà de RACCORD_MAX_KM2. */
function analyseRaccord(docs){
 const nf = (x, d) => (+x).toLocaleString("fr-FR", {maximumFractionDigits:d || 0}), nom = z => "« " + z.nom + " »";
 if (!Array.isArray(docs) || docs.length < 2) return {ok:false, erreur:"Cochez au moins deux zones enregistrées à raccorder."};
 if (new Set(docs.map(z => z.id)).size !== docs.length) return {ok:false, erreur:"La même zone est cochée deux fois."};
 const I = docs.map(infoZone), ech = I[0].echelon, cell = I[0].cell;
 const k1 = I.findIndex(x => x.echelon !== ech);
 if (k1 > 0) return {ok:false, erreur:`Échelons différents : ${nom(docs[0])} est ${ech === "DIV" ? "Division" : "GTIA"}, ${nom(docs[k1])} est ${I[k1].echelon === "DIV" ? "Division" : "GTIA"}. Seules des zones du même échelon se raccordent.`};
 const k2 = I.findIndex(x => x.cell !== cell);
 if (k2 > 0) return {ok:false, erreur:`Mailles différentes : ${nom(docs[0])} à ${cell} m, ${nom(docs[k2])} à ${I[k2].cell} m. Seules des zones de même maille se raccordent.`};
 const sources = docs.flatMap(cadresDocument);
 if (sources.length > RACCORD_MAX_ZONES) return {ok:false, erreur:`Trop de cadres (${sources.length}, zones raccordées comprises) : ${RACCORD_MAX_ZONES} au plus.`};
 // contact : graphe des cadres qui se touchent ou se chevauchent ; une seule composante exigée
 const A = sources.map(x => x.anneau), N = A.length, D = [];
 for (let i = 0; i < N; i++) { D[i] = []; for (let j = 0; j < N; j++) D[i][j] = i === j ? 0 : j < i ? D[j][i] : _distPolys(A[i], A[j]); }
 const comp = new Int32Array(N).fill(-1); let nc = 0;
 for (let i = 0; i < N; i++) { if (comp[i] >= 0) continue; const st = [i]; comp[i] = nc; while (st.length) { const a = st.pop(); for (let j = 0; j < N; j++) if (comp[j] < 0 && D[a][j] <= 1) { comp[j] = nc; st.push(j); } } nc++; }
 const docDe = i => sources[i].via ? sources[i].via : sources[i];
 if (nc > 1) { let bi = 0, bj = 1, bd = Infinity; for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) if (comp[i] === 0 && comp[j] !== 0 && D[i][j] < bd) { bd = D[i][j]; bi = i; bj = j; }
  return {ok:false, erreur:`Zones disjointes : ${nom(docDe(bi))} et ${nom(docDe(bj))} ne se touchent pas (écart de ${bd < 1000 ? nf(bd) + " m" : nf(bd/1000, 1) + " km"}). Les zones à raccorder doivent être accolées ou se chevaucher : analysez une zone qui les relie, ou une zone qui chevauche l'autre.`}; }
 const EM = empriseRaccord(sources, cell), km2 = EM.n*EM.ny*cell*cell/1e6, max = RACCORD_MAX_KM2[ech];
 const dim = `${nf(EM.n*cell/1000, 1)} × ${nf(EM.ny*cell/1000, 1)} km = ${nf(km2)} km²`;
 if (km2 > max) return {ok:false, erreur:`Emprise trop grande : ${dim}, plafond ${nf(max)} km² à l'échelon ${ech === "DIV" ? "Division (3 fois le rectangle de 4 800 km²)" : "GTIA (50 × 50 km)"}. Raccordez moins de zones, ou des zones plus proches.`};
 const g = {b:EM.b, n:EM.n, ny:EM.ny, raccord:EM.raccord}, m = masqueReunion(g); let nz = 0; for (const v of m) nz += v;
 // continuité de la réunion à la maille (4 voisins) : un contact en un seul point ne relie pas les zones
 const n = EM.n, ny = EM.ny, lab = new Int32Array(n*ny).fill(-1); let nl = 0;
 for (let c0 = 0; c0 < n*ny; c0++) { if (!m[c0] || lab[c0] >= 0) continue; const st = [c0]; lab[c0] = nl;
  while (st.length) { const c = st.pop(), i = c % n, j = (c/n) | 0; for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const i2 = i + di, j2 = j + dj; if (i2 < 0 || j2 < 0 || i2 >= n || j2 >= ny) continue; const c2 = j2*n + i2; if (m[c2] && lab[c2] < 0) { lab[c2] = nl; st.push(c2); } } }
  nl++; }
 if (nl > 1) return {ok:false, erreur:`Contact trop étroit : les zones ne se touchent qu'en un point (ou sur moins d'une maille de ${cell} m). Faites-les se chevaucher.`};
 const km2Zone = nz*cell*cell/1e6;
 return {ok:true, echelon:ech, cell, sources:sources.map(x => { const y = Object.assign({}, x); delete y.via; return y; }), b:EM.b, n:EM.n, ny:EM.ny, c:EM.c, raccord:EM.raccord,
  km2, km2Zone, facteur:km2/Math.max(km2Zone, 1e-9), dim, saisies:fusionSaisies(docs)};
}
/* saisies des zones sources reprises dans la zone raccordée : coupures d'ouvrages (rattachées ensuite par identifiant d'ouvrage, sinon par
   position : appliquerCoupures) et saisies de cours d'eau (par identifiant de tronçon, sinon par position : appliquerSaisiesEau). Une même
   saisie présente dans deux zones (zone de chevauchement) : la plus récente est gardée. Journal : entrées des sources, nom de la zone en tête. */
function fusionSaisies(docs){
 const cou = new Map(), eau = new Map(), jr = [];
 for (const z of docs) {
  for (const x of z.coupures || []) { const k = x.ouvrage != null ? "o" + x.ouvrage : "p" + x.type + "@" + (+x.lon).toFixed(5) + "," + (+x.lat).toFixed(5), a = cou.get(k);
   if (!a || (+x.t || 0) > (+a.t || 0)) cou.set(k, {ouvrage:x.ouvrage != null ? x.ouvrage : null, type:x.type, lon:x.lon, lat:x.lat, nm:x.nm, etat:x.etat, t:x.t}); }
  for (const x of z.saisies_eau || z.saisiesEau || []) { const k = x.troncon != null ? "t" + x.troncon : "p" + (+x.lon).toFixed(5) + "," + (+x.lat).toFixed(5), a = eau.get(k);
   if (!a || (+x.t || 0) > (+a.t || 0)) eau.set(k, {troncon:x.troncon, largeur_m:x.largeur_m, profondeur_m:x.profondeur_m, source:x.source || "", nm:x.nm || "", lon:x.lon, lat:x.lat, t:x.t}); }
  for (const e of z.journal_coupures || z.journal || []) if (e && e.txt) jr.push({t:e.t, txt:"[" + z.nom + "] " + e.txt});
 }
 jr.sort((a, b) => (+a.t || 0) - (+b.t || 0));
 return {coupures:[...cou.values()], saisiesEau:[...eau.values()], journal:jr};
}
const ring = b => [[b.w,b.n],[b.e,b.n],[b.e,b.s],[b.w,b.s],[b.w,b.n]];
const lineFeat = coords => ({type:"Feature", geometry:{type:"LineString", coordinates:coords}, properties:{}});
const ptFeat = (ll, props) => ({type:"Feature", geometry:{type:"Point", coordinates:ll}, properties:props || {}});
const FC = features => ({type:"FeatureCollection", features});
function distM(a, b){ // a, b = [lon, lat]
 const kx = 111320*Math.cos((a[1]+b[1])/2*Math.PI/180);
 return Math.hypot((b[0]-a[0])*kx, (b[1]-a[1])*110574);
}
function midLen(g){ // point milieu et longueur (m) d'une polyligne [[lon,lat],…]
 const d = []; let L = 0;
 for (let q = 1; q < g.length; q++) { d.push(distM(g[q-1], g[q])); L += d[q-1]; }
 let h = L/2;
 for (let q = 1; q < g.length; q++) {
  if (h <= d[q-1]) { const t = d[q-1] > 0 ? h/d[q-1] : 0;
   return [g[q-1][0] + (g[q][0]-g[q-1][0])*t, g[q-1][1] + (g[q][1]-g[q-1][1])*t, L]; }
  h -= d[q-1];
 }
 return [g[g.length-1][0], g[g.length-1][1], L];
}
const ROADKEYS = ["autoroute_kmh", "route_principale_kmh", "route_secondaire_kmh", "piste_kmh"];
function roadCat(h){ // index dans ROADKEYS ; une bretelle (_link) prend la catégorie de sa route mère
 if (!h) return -1;
 const m = h.replace(/_link$/, "");
 if (m === "motorway") return 0;
 if (/^(trunk|primary|secondary)$/.test(m)) return 1;
 if (/^(tertiary|unclassified|residential)$/.test(m)) return 2;
 if (m === "track") return 3;
 return -1;
}
const yes = v => v !== undefined && v !== "no";
const S = 4; // sur-échantillonnage (pixels par maille et par côté)
const LAYERS = ["foret","eau","bati","marais","vigne","prairie","ruisseau","autoroute","fer","haie","route"];
const BIT = {eau:1, ruisseau:2, autoroute:4, fer:8, route:16, haie:32}; // masque fin des obstacles linéaires
const BARRIER_BITS = 1|2|4|8|32;
function ensureLayers(L, n, ny){ for (const k of LAYERS) if (!L[k]) L[k] = new Float32Array(n*(ny || n)); return L; } // zones enregistrées avant l'ajout d'une couche
// obstacles traversés par le segment reliant deux centres de mailles voisines
// 4 directions canoniques : E, S, SE, SO (les 4 autres en sont les inverses)
const DIRS4 = [[1,0],[0,1],[1,1],[-1,1]];
// obstacles des lignes j0 ≤ j < j1, écrits dans F (n×ny×4) : une bande de lignes à la fois (calcul en séquences)
// ny (lignes, défaut n) et s (pixels par maille, défaut S) : grille rectangulaire et raster fin de l'échelon Division
function barriersLignes(M, n, W, F, j0, j1, ny, s){
 ny = ny || n; s = s || S;
 for (let j = j0; j < j1; j++) for (let i = 0; i < n; i++) for (let d = 0; d < 4; d++) {
  const [dx, dy] = DIRS4[d], i2 = i+dx, j2 = j+dy;
  if (i2 < 0 || i2 >= n || j2 >= ny) continue;
  const x0 = (i+0.5)*s, y0 = (j+0.5)*s, x1 = (i2+0.5)*s, y1 = (j2+0.5)*s;
  const steps = Math.ceil(Math.hypot(x1-x0, y1-y0)*2);
  let f = 0;
  for (let s = 0; s <= steps; s++) f |= M[Math.floor(y0 + (y1-y0)*s/steps)*W + Math.floor(x0 + (x1-x0)*s/steps)];
  F[(j*n + i)*4 + d] = f & BARRIER_BITS;
 }
 return F;
}
function barriers(M, n, W, ny, s){ ny = ny || n; return barriersLignes(M, n, W, new Uint8Array(n*ny*4), 0, ny, ny, s); }
// même calcul par bandes de 16 lignes (« yield » entre deux bandes) : résultat identique à barriers() ; avancement a0 → a0 + da
function* barriersEtapes(M, n, W, a0, da, ny, s){
 a0 = a0 || 0; da = da === undefined ? 1 : da; ny = ny || n;
 const F = new Uint8Array(n*ny*4);
 for (let j = 0; j < ny; j += 16) { const j1 = Math.min(ny, j + 16); barriersLignes(M, n, W, F, j, j1, ny, s); yield ["obstacles entre mailles", a0 + da*j1/ny]; }
 return F;
}
function edgeIdx(u, dx, dy){ // indice canonique de l'arc (maille u, direction dx, dy) dans G.F
 const n = G.n;
 if (dy < 0 || (dy === 0 && dx < 0)) { u = u + dy*n + dx; dx = -dx; dy = -dy; }
 return u*4 + (dy === 0 ? 0 : dx === 0 ? 1 : dx === 1 ? 2 : 3);
}
function edgeFlags(u, dx, dy){ return G.F[edgeIdx(u, dx, dy)]; }

/* ---------- cours d'eau sans pont : règle par classe (largeur, profondeur) ---------- */
// Largeur (m) à laquelle un cours d'eau sans largeur OSM est tracé dans le raster fin (donnees-osm.js) et en ligne (rendu-terrain.js).
// Le verdict, lui, prend P.eau.largeur_supposee_* ; le rattachement des pixels d'eau couvre la plus grande des deux (arcsEau).
const EAU_TRACE_M = {r:30, c:15};
// Valeur OSM de largeur ou de profondeur → mètres ; 0 = absente, illisible ou ambiguë (INCONNUE : la règle prend alors la valeur supposée,
// jamais une valeur minorée). Reconnu strictement : nombre décimal positif (point ou virgule), unité facultative m, cm, mm,
// ft / foot / feet / ', in / inch / inches / ", ou pieds-pouces 6'2" ; plage « a-b » → borne haute ; liste « a;b » → la plus grande.
// Tout le reste (notation exponentielle, négatif, zéro, « ~3 », « <1 », « 3 km », texte) → 0.
const UNITES_OSM = {"":1, m:1, cm:0.01, mm:0.001, ft:0.3048, foot:0.3048, feet:0.3048, "'":0.3048, in:0.0254, inch:0.0254, inches:0.0254, '"':0.0254};
function metresOSM(v){
 if (typeof v === "number") return v > 0 && isFinite(v) ? Math.round(v*100)/100 : 0;
 if (typeof v !== "string") return 0;
 const s = v.trim(); if (!s) return 0;
 // une valeur simple : [nombre, unité écrite ou ""] ou null
 const une = t => { t = t.trim();
  let m = t.match(/^(\d+)\s*'\s*(\d+(?:[.,]\d+)?)\s*"$/);   // pieds et pouces
  if (m) return [parseInt(m[1], 10)*0.3048 + parseFloat(m[2].replace(",", "."))*0.0254, "ft-in"];
  m = t.match(/^(\d+(?:[.,]\d+)?)\s*(m|cm|mm|ft|foot|feet|'|in|inch|inches|")?$/i);
  if (!m) return null;
  const u = (m[2] || "").toLowerCase();
  return [parseFloat(m[1].replace(",", ".")), u]; };
 const conv = ([x, u]) => u === "ft-in" ? x : x*UNITES_OSM[u];
 const plage = t => {   // « a-b » (tiret, tiret demi-cadratin) : borne haute ; unité seulement à la fin = commune aux deux bornes
  const p = t.split(/\s*[-\u2013]\s*/);
  if (p.length === 1) { const a = une(t); return a ? conv(a) : NaN; }
  if (p.length !== 2 || !p[0] || !p[1]) return NaN;
  const a = une(p[0]), b = une(p[1]); if (!a || !b) return NaN;
  if (a[1] === "" && b[1] !== "") a[1] = b[1];
  else if (a[1] !== "" && b[1] === "") return NaN;   // « 5 m-10 » : ambigu
  return Math.max(conv(a), conv(b)); };
 const xs = s.split(";").map(plage);
 if (xs.some(x => !(x > 0) || !isFinite(x))) return 0;
 const x = Math.round(Math.max(...xs)*100)/100;
 return x > 0 ? x : 0;
}
// Pour chaque arc tout-terrain qui traverse de l'eau (bit eau du raster fin), on cherche le cours d'eau OSM traversé
// (rivière ou canal de G.rivs, à moins de sa demi-largeur). Aucun cours d'eau trouvé = plan d'eau, mer ou rive cartographiée
// en surface : infranchissable pour toutes les classes. Sinon la classe passe si largeur ≤ eau_largeur_max_m et
// profondeur ≤ eau_profondeur_max_m (valeurs supposées P.eau.* quand OSM ne les donne pas), avec franchissement_eau_min.
// Arcs → liste des cours d'eau traversés (Map indice d'arc → tableau d'indices de G.rivs, -1 = plan d'eau)
function arcsEau(){
 // demi-largeur de rattachement d'un cours d'eau sans largeur OSM : la plus grande de la largeur tracée et de la largeur supposée
 // par les paramètres (P.eau), pour que les pixels d'eau suivent le verdict quand l'utilisateur change les paramètres
 const E = (P && P.eau) || DEF_TERRAIN.eau, sup = {r:Math.max(EAU_TRACE_M.r, +E.largeur_supposee_riviere_m || 0), c:Math.max(EAU_TRACE_M.c, +E.largeur_supposee_canal_m || 0)};
 const cle = sup.r + "|" + sup.c;
 if (G._arcsEau && G._arcsEauCle === cle) return G._arcsEau;
 dimsG();
 const {n, W, M, b} = G, ny = G.ny, Wy = G.Wy, S = G.S, A = new Map(), riv = G.rivs || [], pxm = W/(n*G.cell);
 const X = lon => (lon - b.w)/(b.e - b.w)*W, Y = lat => (b.n - lat)/(b.n - b.s)*Wy;
 // segments des cours d'eau en pixels, rangés dans une grille de cases de S pixels
 const segs = [], H = new Map(), put = (k, s) => { let a = H.get(k); if (!a) H.set(k, a = []); a.push(s); };
 riv.forEach((r, ri) => {
  // largeur connue par la géométrie (étiquette OSM ou mesure sur le tracé en surface) ; une saisie ne change pas le rattachement
  const wg = Math.max(r.w > 0 ? r.w : 0, r.wm > 0 ? r.wm : 0), w = wg > 0 ? wg : sup[r.k === "c" ? "c" : "r"], rad = Math.max(1.2, w*pxm)/2 + 1.5;   // demi-largeur tracée + marge (pixels)
  for (let q = 1; q < r.g.length; q++) {
   const s = {ri, rad, x0:X(r.g[q-1][0]), y0:Y(r.g[q-1][1]), x1:X(r.g[q][0]), y1:Y(r.g[q][1])}, si = segs.push(s) - 1;
   const i0 = Math.floor((Math.min(s.x0, s.x1) - rad)/S), i1 = Math.floor((Math.max(s.x0, s.x1) + rad)/S);
   const j0 = Math.floor((Math.min(s.y0, s.y1) - rad)/S), j1 = Math.floor((Math.max(s.y0, s.y1) + rad)/S);
   for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) put(i + "," + j, si);
  }
 });
 const rivAt = (x, y) => { // cours d'eau le plus proche couvrant le pixel (x, y), -1 sinon
  let best = -1, bd = Infinity;
  for (const si of H.get(Math.floor(x/S) + "," + Math.floor(y/S)) || []) { const s = segs[si], dx = s.x1 - s.x0, dy = s.y1 - s.y0, l2 = dx*dx + dy*dy;
   const t = l2 ? Math.max(0, Math.min(1, ((x - s.x0)*dx + (y - s.y0)*dy)/l2)) : 0, d = Math.hypot(s.x0 + t*dx - x, s.y0 + t*dy - y);
   if (d <= s.rad && d < bd) { bd = d; best = s.ri; } }
  return best;
 };
 for (let u = 0; u < n*ny; u++) for (let d = 0; d < 4; d++) {
  const e = u*4 + d; if (!(G.F[e] & BIT.eau)) continue;
  const [dx, dy] = DIRS4[d], i = u % n, j = (u/n) | 0;
  const x0 = (i+0.5)*S, y0 = (j+0.5)*S, x1 = (i+dx+0.5)*S, y1 = (j+dy+0.5)*S, steps = Math.ceil(Math.hypot(x1-x0, y1-y0)*2), l = [];
  for (let s = 0; s <= steps; s++) { const x = x0 + (x1-x0)*s/steps, y = y0 + (y1-y0)*s/steps;
   if (!(M[Math.floor(y)*W + Math.floor(x)] & BIT.eau)) continue;
   const r = rivAt(Math.floor(x) + 0.5, Math.floor(y) + 0.5);
   if (r < 0) { l.length = 0; l.push(-1); break; }
   if (!l.includes(r)) l.push(r); }
  A.set(e, l.length ? l : [-1]);
 }
 G._arcsEauCle = cle;
 return G._arcsEau = A;
}
/* Valeurs d'un tronçon de cours d'eau et leur origine. Priorité : saisie (renseignement, reconnaissance) > mesurée sur le tracé
   (rivière dessinée en surface dans OSM, champ wm) > étiquette OSM (width, depth) > inconnue (valeur supposée P.eau.*, prudente).
   La profondeur n'est jamais mesurée (saisie > étiquette OSM > inconnue). */
const ORIGINE_EAU = {saisie:"saisie", mesuree:"mesurée sur le tracé OSM", osm:"étiquette OSM", inconnue:"inconnue"};
function saisieEauDe(r){ return r && r.id != null && G && G._saisieEau ? G._saisieEau.get(r.id) || null : null; }
function valeursEau(r, p0){
 const E = ((p0 || P) && (p0 || P).eau) || DEF_TERRAIN.eau, canal = r.k === "c", s = saisieEauDe(r);
 const larg = s && s.largeur_m > 0 ? {v:s.largeur_m, o:"saisie"} : r.wm > 0 ? {v:r.wm, o:"mesuree"} : r.w > 0 ? {v:r.w, o:"osm"}
  : {v:canal ? E.largeur_supposee_canal_m : E.largeur_supposee_riviere_m, o:"inconnue"};
 const prof = s && s.profondeur_m > 0 ? {v:s.profondeur_m, o:"saisie"} : r.p > 0 ? {v:r.p, o:"osm"}
  : {v:canal ? E.profondeur_supposee_canal_m : E.profondeur_supposee_riviere_m, o:"inconnue"};
 return {largeur:larg, profondeur:prof, source:s && s.source || ""};
}
// verdict d'une classe pour un cours d'eau r de G.rivs (r < 0 ou absent = plan d'eau) :
// {ok, delai_min, largeur_m, profondeur_m, supposees, origine:{largeur, profondeur}, raison}
function verdictEau(r, k, p0){
 const pp = p0 || P, p = pp[k], E = pp.eau || DEF_TERRAIN.eau;
 if (!r) return {ok:false, raison:"plan d'eau, mer ou rive cartographiée en surface : infranchissable sans pont"};
 const canal = r.k === "c", V = valeursEau(r, pp), larg = V.largeur.v, prof = V.profondeur.v;
 const sup = []; if (V.largeur.o === "inconnue") sup.push("largeur"); if (V.profondeur.o === "inconnue") sup.push("profondeur");
 const base = {largeur_m:larg, profondeur_m:prof, supposees:sup, origine:{largeur:V.largeur.o, profondeur:V.profondeur.o}};
 if (canal && E.canal_infranchissable) return Object.assign(base, {ok:false, raison:"canal (berges aménagées) : infranchissable sans pont (eau.canal_infranchissable)"});
 if (!(p.franchissement_eau_min >= 0)) return Object.assign(base, {ok:false, raison:"classe sans franchissement d'eau (franchissement_eau_min < 0)"});
 const lbl = (x, bloque) => x.o === "inconnue" ? (bloque ? "inconnue : bloquant par prudence, valeur supposée" : "inconnue : valeur supposée") : ORIGINE_EAU[x.o];
 const bL = !(larg <= p.eau_largeur_max_m), bP = !(prof <= p.eau_profondeur_max_m);
 const fr = x => String(x).replace(".", ",");   // décimales à la française dans les textes
 const tL = `largeur ${fr(larg)} m (${lbl(V.largeur, bL)}) ${bL ? ">" : "≤"} ${fr(p.eau_largeur_max_m)} m`, tP = `profondeur ${fr(prof)} m (${lbl(V.profondeur, bP)}) ${bP ? ">" : "≤"} ${fr(p.eau_profondeur_max_m)} m`;
 return bL || bP ? Object.assign(base, {ok:false, raison:tL + ", " + tP})
  : Object.assign(base, {ok:true, delai_min:p.franchissement_eau_min, raison:`gué d'opportunité : largeur ${fr(larg)} m (${lbl(V.largeur)}), profondeur ${fr(prof)} m (${lbl(V.profondeur)}), ${fr(p.franchissement_eau_min)} min`});
}
/* Largeur d'une rivière dessinée en surface dans OSM, mesurée sur le tracé au droit de sa ligne (tronçon g = [[lon, lat], …]).
   polys : surfaces d'eau de rivière (natural=water + water=river/canal, waterway=riverbank), chacune = liste d'anneaux extérieurs [[lon, lat], …]
   (anneaux intérieurs, îles, ignorés : la largeur englobe l'île, prudent). Au milieu de chaque pas de pasM mètres le long de la ligne (extrémités exclues : elles touchent le tronçon voisin), perpendiculairement à elle,
   distance entre les deux berges les plus proches de part et d'autre, si le point est dans la surface (règle pair-impair, comme le remplissage).
   Renvoie la PLUS GRANDE largeur locale (prudent), arrondie au mètre supérieur ; 0 = aucun point du tronçon dans une surface (non mesurée). */
function mesureLargeurEau(g, polys, pasM){
 if (!g || g.length < 2 || !polys || !polys.length) return 0;
 const pas = pasM || 20, lat0 = g[0][1], kx = 111320*Math.cos(lat0*Math.PI/180), ky = 110574, lon0 = g[0][0];
 const XY = p => [(p[0] - lon0)*kx, (p[1] - lat0)*ky];
 const L = g.map(XY); let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
 for (const [x, y] of L) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
 // surfaces proches du tronçon seulement (marge 5 km : rivière très large)
 const cand = [];
 for (const rings of polys) { const R = rings.map(r => r.map(XY)); let a = Infinity, b = -Infinity, c = Infinity, d = -Infinity;
  for (const r of R) for (const [x, y] of r) { a = Math.min(a, x); b = Math.max(b, x); c = Math.min(c, y); d = Math.max(d, y); }
  if (b < x0 - 5000 || a > x1 + 5000 || d < y0 - 5000 || c > y1 + 5000) continue;
  const E = []; for (const r of R) for (let q = 0; q < r.length; q++) { const A = r[q], B = r[(q + 1) % r.length]; if (A[0] !== B[0] || A[1] !== B[1]) E.push(A[0], A[1], B[0], B[1]); }   // anneau fermé comme au remplissage
  cand.push({a, b, c, d, E}); }
 if (!cand.length) return 0;
 let best = 0;
 const mesure = (px, py, nx, ny) => {   // ligne P + t·N : intersections avec les bords de chaque surface
  for (const s of cand) { if (px < s.a || px > s.b || py < s.c || py > s.d) continue;
   const E = s.E; let tp = Infinity, tn = Infinity, np = 0;
   for (let q = 0; q < E.length; q += 4) { const ax = E[q], ay = E[q+1], ex = E[q+2] - ax, ey = E[q+3] - ay, den = nx*ey - ny*ex;
    if (Math.abs(den) < 1e-12) continue;
    const wx = ax - px, wy = ay - py, t = (wx*ey - wy*ex)/den, u = (wx*ny - wy*nx)/den;
    if (u < 0 || u >= 1) continue;
    if (t > 0) { np++; if (t < tp) tp = t; } else if (-t < tn) tn = -t; }
   if (np % 2 === 1 && isFinite(tp) && isFinite(tn)) best = Math.max(best, tp + tn); }
 };
 for (let q = 1; q < L.length; q++) { const [ax, ay] = L[q-1], [bx, by] = L[q], l = Math.hypot(bx - ax, by - ay); if (!(l > 0)) continue;
  const nx = -(by - ay)/l, ny = (bx - ax)/l, st = Math.max(1, Math.ceil(l/pas));
  for (let s = 0; s < st; s++) { const t = (s + 0.5)/st; mesure(ax + (bx - ax)*t, ay + (by - ay)*t, nx, ny); } }   // milieux des pas : pas de mesure sur l'extrémité partagée avec le tronçon voisin
 return best > 0 ? Math.ceil(best) : 0;
}
// identifiant stable de tronçon de cours d'eau : « eau:w<identifiant de la voie OSM> » (posé à l'analyse) ; à défaut (zones anciennes)
// « eau:@lon,lat » du milieu du tracé ; doublons suffixés « #2 », « #3 ». Ne dépend que des faits : stable d'une ouverture à l'autre.
function idsCoursEau(rivs){
 const vus = new Map();
 for (const r of rivs || []) {
  let id = r.id != null ? String(r.id) : null;
  if (!id) { const [lon, lat] = midLen(r.g); id = "eau:@" + lon.toFixed(5) + "," + lat.toFixed(5); }
  const k = (vus.get(id) || 0) + 1; vus.set(id, k); if (k > 1 && r.id == null) id += "#" + k;
  r.id = id;
 }
}
// distance (m) d'un point [lon, lat] à un tracé
function distTrace(ll, g){
 const kx = 111320*Math.cos(ll[1]*Math.PI/180), P0 = [ll[0]*kx, ll[1]*110574]; let bd = Infinity;
 for (let q = 1; q < g.length; q++) { const A = [g[q-1][0]*kx, g[q-1][1]*110574], B = [g[q][0]*kx, g[q][1]*110574], dx = B[0]-A[0], dy = B[1]-A[1], l2 = dx*dx + dy*dy;
  const u = l2 ? Math.max(0, Math.min(1, ((P0[0]-A[0])*dx + (P0[1]-A[1])*dy)/l2)) : 0; bd = Math.min(bd, Math.hypot(A[0] + u*dx - P0[0], A[1] + u*dy - P0[1])); }
 return bd;
}
/* saisies de largeur / profondeur sur des tronçons (G.saisiesEau, champ « saisies_eau » du contrat) : rattachées par identifiant de tronçon,
   repli (ancien identifiant, tronçon disparu) : tronçon le plus proche à moins de 100 m du point saisi, qui reçoit alors l'identifiant trouvé. */
function appliquerSaisiesEau(){
 const R = G.rivs || [], parId = new Map(), m = new Map();
 R.forEach((r, i) => { if (r.id != null) parId.set(r.id, i); });
 for (const x of G.saisiesEau || []) {
  let i = x.troncon != null && parId.has(x.troncon) ? parId.get(x.troncon) : -1;
  if (i < 0 && x.lon != null && x.lat != null) { let bd = 100; R.forEach((r, ri) => { const d = distTrace([x.lon, x.lat], r.g); if (d <= bd) { bd = d; i = ri; } }); if (i >= 0) x.troncon = R[i].id; }
  x.i = i;
  if (i >= 0) m.set(R[i].id, {largeur_m:+x.largeur_m > 0 ? +x.largeur_m : 0, profondeur_m:+x.profondeur_m > 0 ? +x.profondeur_m : 0, source:x.source || ""});
 }
 G._saisieEau = m; G._saisieEauCle = JSON.stringify([...m]);
}
// délai (min) par arc traversant l'eau, pour une classe : Map indice d'arc → minutes, -1 = impossible ; mise en cache selon les paramètres
function penalitesEau(k){
 const A = arcsEau(), p = P[k], E = P.eau || {};
 const cle = JSON.stringify([E, p.eau_largeur_max_m, p.eau_profondeur_max_m, p.franchissement_eau_min, G._saisieEauCle || ""]);
 const C = G._penEau || (G._penEau = {});
 if (C[k] && C[k].cle === cle && C[k].A === A) return C[k].m;
 const riv = G.rivs || [], v = riv.map((r, ri) => verdictEau(r, k)), m = new Map();
 for (const [e, l] of A) { let t = 0;
  for (const ri of l) { const x = ri < 0 ? null : v[ri]; if (!x || !x.ok) { t = -1; break; } t = Math.max(t, x.delai_min); }
  m.set(e, t); }
 C[k] = {cle, A, m};
 return m;
}
/* ---------- ouvrages et réseau routier ---------- */
function buildNetwork(){
 dimsG();
 const {b, n, W, M} = G, ny = G.ny, Wy = G.Wy;
 const X = lon => (lon - b.w)/(b.e - b.w)*W, Y = lat => (b.n - lat)/(b.n - b.s)*Wy;
 const bitAlong = (g, mask) => {
  for (let q = 1; q < g.length; q++) {
   const x0 = X(g[q-1][0]), y0 = Y(g[q-1][1]), x1 = X(g[q][0]), y1 = Y(g[q][1]);
   const st = Math.max(1, Math.ceil(Math.hypot(x1-x0, y1-y0)*2));
   for (let s = 0; s <= st; s++) {
    const x = Math.floor(x0 + (x1-x0)*s/st), y = Math.floor(y0 + (y1-y0)*s/st);
    if (x >= 0 && y >= 0 && x < W && y < Wy && (M[y*W + x] & mask)) return true;
   }
  }
  return false;
 };
 // 1. ouvrages bruts
 const raw = [];
 G.ways.forEach((w, wi) => {
  if (w.rail) { // pont ferroviaire : passage d'une route sous la voie
   if (!bitAlong(w.g, BIT.eau | BIT.ruisseau) && bitAlong(w.g, BIT.route)) { const [lon, lat, len] = midLen(w.g); raw.push({type:"fer", sub:"dessous", lon, lat, nm:w.nm, len, maj:0, ways:[], nodes:[]}); }
   return;
  }
  if (w.fd) { const [lon, lat, len] = midLen(w.g); raw.push({type:"gue", sub:"", lon, lat, nm:w.nm, len, maj:0, ways:[wi], nodes:[]}); return; }
  if (!w.br && !w.tu) return;
  const [lon, lat, len] = midLen(w.g);
  let type = "deniv", sub = "", maj = 0;
  if (w.tu) type = "tunnel";
  else if (bitAlong(w.g, BIT.eau)) { type = "pont"; maj = 1; }
  else if (bitAlong(w.g, BIT.ruisseau)) type = "pont";
  else if (bitAlong(w.g, BIT.fer)) { type = "fer"; sub = "dessus"; }
  raw.push({type, sub, lon, lat, nm:w.nm, len, maj, ways:[wi], nodes:[]});
 });
 const PN = {pn:"fer", echangeur:"echangeur", gue:"gue"};
 for (const p of G.pnodes) raw.push({type:PN[p.t], sub: p.t === "pn" ? "pn" : "", lon:p.lon, lat:p.lat, nm:p.nm, len:0, maj:0, ways:[], nodes:["n" + p.id]});
 // 2. regroupement (chaussées doubles, tronçons successifs d'un même ouvrage)
 //    (grille de hachage de pas 2×tol : même résultat que la recherche du premier ouvrage à moins de tol, sans parcourir toute la liste)
 const tol = P.regroupement_ouvrages_m, feats = [], hs = 2*Math.max(1, tol), kx = 111320*Math.cos((b.n + b.s)/2*Math.PI/180), H = new Map();
 const hkey = (lon, lat) => Math.floor(lon*kx/hs) + "," + Math.floor(lat*110574/hs);
 const hput = (k, i) => { let a = H.get(k); if (!a) H.set(k, a = []); a.push(i); };
 for (const r of raw) {
  const bx = Math.floor(r.lon*kx/hs), by = Math.floor(r.lat*110574/hs);
  let fi = -1;
  for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (const i of H.get((bx+dx) + "," + (by+dy)) || [])
   if ((fi < 0 || i < fi) && feats[i].type === r.type && distM([feats[i].lon, feats[i].lat], [r.lon, r.lat]) <= tol) fi = i;
  if (fi >= 0) { const f = feats[fi], k0 = hkey(f.lon, f.lat);
   f.k++; f.lon += (r.lon - f.lon)/f.k; f.lat += (r.lat - f.lat)/f.k; f.nm = f.nm || r.nm; f.len = Math.max(f.len, r.len);
   f.maj = f.maj || r.maj; f.ways.push(...r.ways); f.nodes.push(...r.nodes); if (r.sub && !f.subs.includes(r.sub)) f.subs.push(r.sub);
   const k1 = hkey(f.lon, f.lat); if (k1 !== k0) { const a = H.get(k0); a.splice(a.indexOf(fi), 1); hput(k1, fi); } }
  else { feats.push({type:r.type, lon:r.lon, lat:r.lat, nm:r.nm, len:r.len, maj:r.maj, ways:r.ways.slice(), nodes:r.nodes.slice(), subs:r.sub ? [r.sub] : [], k:1, g:{}}); hput(hkey(r.lon, r.lat), feats.length - 1); }
 }
 // rectangle orienté : ouvrages dont la position est hors zone retirés (ni points de franchissement, ni goulets)
 if (G.masque) { const dedans = f => { const i = Math.floor((f.lon - b.w)/(b.e - b.w)*n), j = Math.floor((b.n - f.lat)/(b.n - b.s)*ny);
   return i >= 0 && j >= 0 && i < n && j < ny && G.masque[j*n + i] === 1; };
  for (let q = feats.length - 1; q >= 0; q--) if (!dedans(feats[q])) feats.splice(q, 1); }
 const wayFeat = new Int32Array(G.ways.length).fill(-1), nodeFeat = new Map();
 feats.forEach((f, i) => { f.ways.forEach(w => wayFeat[w] = i); f.nodes.forEach(k => nodeFeat.set(k, i)); });
 idsOuvrages(feats);
 const isGue = key => { const f = nodeFeat.get(key); return f !== undefined && feats[f].type === "gue"; };
 // 3. graphe routier : nœuds = nœuds OSM (jonctions réelles), sortie tout-terrain interdite sur ponts, tunnels et autoroutes
 //    arc = [destination, longueur km, catégorie, ouvrage, gué (délai appliqué une seule fois par gué)]
 const R = {lon:[], lat:[], cell:[], dc:[], adj:[], exit:[]}, ids = new Map(), gueDone = new Set();
 const cellOf = (lon, lat) => { const i = Math.floor((lon-b.w)/(b.e-b.w)*n), j = Math.floor((b.n-lat)/(b.n-b.s)*ny);
  return (i < 0 || j < 0 || i >= n || j >= ny || (G.masque && !G.masque[j*n + i])) ? -1 : j*n + i; };   // hors zone : nœud sans maille, arcs ignorés
 const nodeId = (key, lon, lat) => { let id = ids.get(key);
  if (id === undefined) { id = R.lon.length; ids.set(key, id); const c = cellOf(lon, lat);
   R.lon.push(lon); R.lat.push(lat); R.cell.push(c); R.adj.push([]); R.exit.push(0);
   R.dc.push(c < 0 ? 0 : distM([lon, lat], [b.w + (c%n + 0.5)/n*(b.e-b.w), b.n - (Math.floor(c/n) + 0.5)/ny*(b.n-b.s)])/1000); }
  return id; };
 const roadF = [];
 G.ways.forEach((w, wi) => {
  if (w.rail) return;
  const cat = roadCat(w.hw), acc = !w.br && !w.tu && !/^motorway/.test(w.hw);
  roadF.push({type:"Feature", geometry:{type:"LineString", coordinates:w.g}, properties:{c:cat, tu:w.tu}});
  const keys = w.g.map((p, i) => w.nd ? "n" + w.nd[i] : p[0].toFixed(6) + "," + p[1].toFixed(6));
  const midEdge = Math.max(1, Math.floor(w.g.length/2));
  let prev = -1;
  w.g.forEach((p, i) => {
   const id = nodeId(keys[i], p[0], p[1]);
   if (acc) R.exit[id] = 1;
   if (prev >= 0 && prev !== id && R.cell[prev] >= 0 && R.cell[id] >= 0) {
    const len = distM([R.lon[prev], R.lat[prev]], [R.lon[id], R.lat[id]])/1000;
    let f = wayFeat[wi];
    if (f < 0) { f = nodeFeat.get(keys[i-1]) ?? nodeFeat.get(keys[i]) ?? -1; // passage à niveau, gué ponctuel, échangeur
     if (f >= 0 && feats[f].type === "echangeur" && w.hw === "motorway") f = -1; }  // échangeur : seules les bretelles en dépendent
    let gue = 0;
    if (w.fd) { if (i === midEdge) gue = 1; }
    else { const gk = isGue(keys[i]) ? keys[i] : isGue(keys[i-1]) ? keys[i-1] : null; if (gk && !gueDone.has(gk)) { gueDone.add(gk); gue = 1; } }
    R.adj[prev].push(id, len, cat, f, gue); R.adj[id].push(prev, len, cat, f, gue);
   }
   prev = id;
  });
 });
 /* Échelon Division (maille de 500 m) : un nœud routier n'est relié à sa maille (sortie et entrée tout-terrain) que si le segment qui le joint
    au centre de la maille ne traverse pas d'eau. Sans cette règle, les deux extrémités d'un pont plus court que la maille tombent dans la même
    maille et la relient l'une à l'autre : un pont détruit serait contourné par la maille (constaté sur la démonstration Division).
    Le même défaut existe en GTIA pour un pont de moins de 100 m ; la règle n'y est PAS appliquée pour ne changer aucun résultat GTIA
    (non-régression), décision laissée au propriétaire (voir CADRAGE.md, échelon Division). */
 if (G.echelon === "DIV") {
  const S = G.S;
  for (let r = 0; r < R.lon.length; r++) {
   const c = R.cell[r]; if (!R.exit[r] || c < 0) continue;
   const x0 = X(R.lon[r]), y0 = Y(R.lat[r]), x1 = (c % n + 0.5)*S, y1 = (Math.floor(c/n) + 0.5)*S, st = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0)*2));
   for (let s = 0; s <= st; s++) { const x = Math.floor(x0 + (x1 - x0)*s/st), y = Math.floor(y0 + (y1 - y0)*s/st);
    if (x >= 0 && y >= 0 && x < W && y < Wy && (M[y*W + x] & BIT.eau)) { R.exit[r] = 0; break; } }
  }
 }
 const cellRoads = new Map();
 R.cell.forEach((c, r) => { if (c >= 0 && R.exit[r]) { if (!cellRoads.has(c)) cellRoads.set(c, []); cellRoads.get(c).push(r); } });
 G.R = R; G.cellRoads = cellRoads; G.feats = feats; G.roadsFC = FC(roadF);
}

// identifiant stable d'ouvrage : type + plus petit identifiant de nœud OSM de l'ouvrage (voies et points regroupés),
// à défaut type + position arrondie (~1 m) ; doublons départagés par « #2 », « #3 »… dans l'ordre des ouvrages.
// Il ne dépend que des données OSM : il survit à un recalcul et, en général, à une nouvelle analyse de la même zone.
function idsOuvrages(feats){
 const vus = new Map();
 for (const f of feats) {
  let m = null;
  const prend = id => { if (id == null) return; const s = String(id).replace(/^n/, ""); if (!/^\d+$/.test(s)) return; if (m === null || s.length < m.length || (s.length === m.length && s < m)) m = s; };
  f.nodes.forEach(prend);
  for (const wi of f.ways) { const w = G.ways[wi]; if (w && w.nd) w.nd.forEach(prend); }
  let id = f.type + ":" + (m !== null ? "n" + m : "@" + f.lon.toFixed(5) + "," + f.lat.toFixed(5));
  const k = (vus.get(id) || 0) + 1; vus.set(id, k); if (k > 1) id += "#" + k;
  f.id = id;
 }
}
// coupures d'ouvrages (détruit, bloqué, dégradé) : rattachées par identifiant stable d'ouvrage (champ « ouvrage ») ;
// repli pour les fichiers anciens ou un ouvrage disparu : même type à moins de max(100 m, regroupement_ouvrages_m).
// Une coupure rattachée par le repli reçoit l'identifiant de l'ouvrage trouvé (migration silencieuse).
const ETAT_COUPE = {detruit:1, bloque:1, degrade:2};
function appliquerCoupures(){
 const F = G.feats || [], c = new Uint8Array(F.length), idx = new Int32Array(F.length).fill(-1), parId = new Map();
 F.forEach((f, i) => { if (f.id) parId.set(f.id, i); });
 (G.coupures || []).forEach((x, j) => {
  let best = x.ouvrage != null && parId.has(x.ouvrage) ? parId.get(x.ouvrage) : -1;
  if (best >= 0 && F[best].type !== x.type && x.type) best = -1;
  x.par = best >= 0 ? "id" : "";
  if (best < 0) {
   let bd = Math.max(100, P.regroupement_ouvrages_m || 0);
   F.forEach((f, i) => { if (f.type !== x.type) return; const d = distM([f.lon, f.lat], [x.lon, x.lat]); if (d <= bd) { bd = d; best = i; } });
   if (best >= 0) { x.par = "position"; x.ouvrage = F[best].id; }
  }
  x.i = best; if (best >= 0) { c[best] = ETAT_COUPE[x.etat] || 0; idx[best] = j; }
 });
 G.coupe = c; G.coupeIdx = idx;
}

/* ---------- modèle ---------- */
const lin = (s, a, b) => s <= a ? 1 : s >= b ? 0 : 1 - (s-a)/(b-a);
const TOB0 = Math.exp(-3.5*0.05);
const tobler = s => Math.exp(-3.5*Math.abs(s/100 + 0.05))/TOB0; // s en % (signé), 1 sur le plat
// facteur de pente directionnel : montée/descente le long du mouvement + dévers
function slopeFactor(along, cross, p){
 const fa = p.modele_pente === "tobler" ? tobler(along)
  : along >= 0 ? lin(along, p.pente_GO_max_pct, p.pente_NOGO_pct) : lin(-along, p.pente_GO_max_pct*1.5, p.pente_NOGO_pct*1.2);
 return fa * lin(cross, p.devers_max*0.5, p.devers_max);
}
// facteur de pente isotrope (pente la plus forte de la maille, en montée) pour la couleur et l'explication
const slopeIso = (s, p) => p.modele_pente === "tobler" ? Math.min(1, tobler(s)) : lin(s, p.pente_GO_max_pct, p.pente_NOGO_pct);
const slopeClass = (s, p) => s < p.pente_GO_max_pct ? 3 : s < p.pente_NOGO_pct ? 2 : 1;
const covClass = r => r >= P.seuil_GO ? 3 : r >= P.seuil_SLOWGO ? 2 : 1;
// ny : nombre de lignes (défaut n, grille carrée)
function chamfer(seed, n, ny){
 ny = ny || n; const N = n*ny;
 const D = new Float32Array(N);
 for (let k = 0; k < N; k++) D[k] = seed[k] ? 0 : 1e9;
 for (let j = 0; j < ny; j++) for (let i = 0; i < n; i++) { const k = j*n+i; let v = D[k];
  if (i > 0) v = Math.min(v, D[k-1]+3);
  if (j > 0) { v = Math.min(v, D[k-n]+3); if (i > 0) v = Math.min(v, D[k-n-1]+4); if (i < n-1) v = Math.min(v, D[k-n+1]+4); }
  D[k] = v; }
 for (let j = ny-1; j >= 0; j--) for (let i = n-1; i >= 0; i--) { const k = j*n+i; let v = D[k];
  if (i < n-1) v = Math.min(v, D[k+1]+3);
  if (j < ny-1) { v = Math.min(v, D[k+n]+3); if (i < n-1) v = Math.min(v, D[k+n+1]+4); if (i > 0) v = Math.min(v, D[k+n-1]+4); }
  D[k] = v; }
 for (let k = 0; k < N; k++) D[k] /= 3;
 return D;
}
// chamfer par étapes (outil Ennemi) : mêmes opérations dans le même ordre que chamfer, donc résultat identique (tests/moteur.js) ;
// « yield [texte, avancement] » toutes les CHAMFER_LIGNES lignes de chaque passe. L'outil Terrain garde chamfer.
const CHAMFER_LIGNES = 64;
function* chamferEtapes(seed, n, texte, ny){
 ny = ny || n; const N = n*ny;
 const D = new Float32Array(N), lbl = texte || "Distances";
 for (let k = 0; k < N; k++) D[k] = seed[k] ? 0 : 1e9;
 for (let j = 0; j < ny; j++) { for (let i = 0; i < n; i++) { const k = j*n+i; let v = D[k];
  if (i > 0) v = Math.min(v, D[k-1]+3);
  if (j > 0) { v = Math.min(v, D[k-n]+3); if (i > 0) v = Math.min(v, D[k-n-1]+4); if (i < n-1) v = Math.min(v, D[k-n+1]+4); }
  D[k] = v; }
  if (j % CHAMFER_LIGNES === CHAMFER_LIGNES - 1) yield [lbl, j/ny/2]; }
 for (let j = ny-1; j >= 0; j--) { for (let i = n-1; i >= 0; i--) { const k = j*n+i; let v = D[k];
  if (i < n-1) v = Math.min(v, D[k+1]+3);
  if (j < ny-1) { v = Math.min(v, D[k+n]+3); if (i < n-1) v = Math.min(v, D[k+n+1]+4); if (i > 0) v = Math.min(v, D[k+n-1]+4); }
  D[k] = v; }
  if (j % CHAMFER_LIGNES === 0) yield [lbl, 0.5 + (ny - j)/ny/2]; }
 for (let k = 0; k < N; k++) D[k] /= 3;
 return D;
}
const NB = [[1,0],[-1,0],[0,1],[0,-1],[1,1],[1,-1],[-1,1],[-1,-1]];
function labelMask(mask){ // composantes 8-connexes : liste des mailles de chacune, étiquette par maille (0 = aucune)
 const n = G.n, ny = G.ny || n, N = n*ny, lab = new Int32Array(N), comps = [];
 for (let s = 0; s < N; s++) {
  if (!mask[s] || lab[s]) continue;
  const id = comps.length + 1, st = [s], cells = []; lab[s] = id;
  while (st.length) { const c = st.pop(); cells.push(c); const i = c % n, j = (c/n) | 0;
   for (const [dx, dy] of NB) { const a = i+dx, b = j+dy; if (a < 0 || b < 0 || a >= n || b >= ny) continue; const w = b*n + a; if (mask[w] && !lab[w]) { lab[w] = id; st.push(w); } } }
  comps.push(cells);
 }
 return {lab, comps};
}
function zoneInfo(cells){ // surface, axe principal, dimensions, centre
 const n = G.n;
 let mx = 0, my = 0; for (const c of cells) { mx += c % n; my += (c/n) | 0; } mx /= cells.length; my /= cells.length;
 let xx = 0, yy = 0, xy = 0; for (const c of cells) { const x = c % n - mx, y = ((c/n) | 0) - my; xx += x*x; yy += y*y; xy += x*y; }
 const th = 0.5*Math.atan2(2*xy, xx - yy), ux = Math.cos(th), uy = Math.sin(th); // axe en (est, sud)
 let p0 = Infinity, p1 = -Infinity; for (const c of cells) { const pr = (c % n - mx)*ux + (((c/n) | 0) - my)*uy; p0 = Math.min(p0, pr); p1 = Math.max(p1, pr); }
 const bearing = ((Math.atan2(ux, -uy)*180/Math.PI) + 360) % 180;
 const area = cells.length*G.cell*G.cell/1e6, len = (p1 - p0 + 1)*G.cell/1000;
 return {area, len, wid: area/Math.max(len, 1e-6), axe: ["N-S","NE-SO","E-O","SE-NO"][Math.round(bearing/45) % 4],
  lon: G.b.w + (mx+0.5)/n*(G.b.e-G.b.w), lat: G.b.n - (my+0.5)/(G.ny || n)*(G.b.n-G.b.s)};
}
function couloirsEtAxes(corr){
 const N = G.n*(G.ny || G.n), {comps} = labelMask(corr);
 const zs = comps.map(cells => Object.assign(zoneInfo(cells), {cells})).filter(z => z.area >= P.surface_min_couloir_km2).sort((a, b) => b.area - a.area);
 const keep = new Uint8Array(N); zs.forEach(z => z.cells.forEach(c => keep[c] = 1));
 const D = chamfer(keep, G.n, G.ny), half = P.ecart_max_axe_m/2/G.cell, dil = new Uint8Array(N);
 for (let c = 0; c < N; c++) dil[c] = D[c] <= half;
 const L2 = labelMask(dil), groups = new Map();
 zs.forEach((z, i) => { const l = L2.lab[z.cells[0]]; if (!groups.has(l)) groups.set(l, []); groups.get(l).push(i); });
 const axes = [], mask = new Uint8Array(N);
 for (const [l, ids] of groups) {
  if (ids.length < 2) continue;
  const cells = ids.flatMap(i => zs[i].cells), info = zoneInfo(cells);
  axes.push(Object.assign(info, {nb:ids.length, couloirs:ids.map(i => i + 1)}));
  for (const c of L2.comps[l-1]) mask[c] = 1;
 }
 axes.sort((a, b) => b.area - a.area);
 return {zs, axes, mask};
}
/* ---------- coupures : recalcul du réseau, zones coupées ---------- */
// recalcul après une coupure : seul le réseau change (les classes GO/SLOW-GO/NO-GO des mailles restent les mêmes)
// étapes de a à b (avancement) : goulets par arme, couloirs A→B, zones coupées par arme
function* reseauEtapes(a = 0, b = 1){
 appliquerCoupures(); appliquerSaisiesEau();
 G.feats.forEach(f => f.g = {});
 const AR = armes(), st = (b - a)/(AR.length*2 + 1); let x = a;
 for (const k of AR) { yield ["Goulets : " + ARM_LBL[k].toLowerCase(), x]; x += st; G.gou[k] = goulets(k); for (const g of G.gou[k]) G.feats[g.f].g[k] = g.pct; }
 yield ["Couloirs A→B", x]; x += st;
 G.cl = G.couloirs.map(couloirMask);
 const any = G.coupe && G.coupe.some(v => v === 1), N = G.n*(G.ny || G.n); G.iso = {}; G.isoPct = {};
 for (const k of AR) { if (any) yield ["Zones coupées : " + ARM_LBL[k].toLowerCase(), x]; x += st; zoneCoupee(k, any, N); }
}
function recalcReseau(){ for (const _ of reseauEtapes()); }
// composantes connexes du graphe de déplacement d'une arme (avec ou sans les coupures)
function composantes(k, ignoreCut){
 const X = ctxOf(k); X.ignoreCut = ignoreCut;
 const N = X.N, M = N + X.R.lon.length, par = new Int32Array(M);
 for (let i = 0; i < M; i++) par[i] = i;
 const find = x => { while (par[x] !== x) { par[x] = par[par[x]]; x = par[x]; } return x; };
 for (let u = 0; u < M; u++) forEachEdge(u, X, w => { const a = find(u), b2 = find(w); if (a !== b2) par[a] = b2; });
 const root = new Int32Array(N), cnt = new Map(); let main = -1, best = 0;
 for (let c = 0; c < N; c++) { if (X.v[c] <= 0) { root[c] = -1; continue; }
  const r = find(c), q = (cnt.get(r) || 0) + 1; root[c] = r; cnt.set(r, q); if (q > best) { best = q; main = r; } }
 return {root, main};
}
// zones coupées : mailles reliées au reste de la zone avant les coupures, isolées après (par arme)
function zoneCoupee(k, any, N){
 const m = new Uint8Array(N); let s = 0;
 if (any) { const a = composantes(k, true), b2 = composantes(k, false);
  for (let c = 0; c < N; c++) if (a.root[c] === a.main && b2.root[c] !== b2.main) { m[c] = 1; s++; } }
 G.iso[k] = m; G.isoPct[k] = s/nbZone()*100;   // part de la zone (rectangle orienté : mailles de la zone seulement ; sinon N)
}
function zonesCoupees(){ const N = G.n*(G.ny || G.n), any = G.coupe && G.coupe.some(x => x === 1); G.iso = {}; G.isoPct = {}; for (const k of armes()) zoneCoupee(k, any, N); }



/* ---------- intervisibilité ---------- */
function surfaceHeights(){
 const {n, L, el} = G, N = n*(G.ny || n), V = P.vue, H = new Float32Array(N);
 for (let c = 0; c < N; c++) H[c] = el[c] + (L.foret[c] >= 0.5 ? V.hauteur_foret_m : L.bati[c] >= 0.5 ? V.hauteur_bati_m : 0);
 return H;
}
// mailles vues depuis une maille (rayons vers le pourtour du carré de portée, angle maximal cumulé)
// portee (m, facultatif) : portée à la place de P.vue.portee_m (vues à longue portée de l'échelon Division, analyse-division.js)
function viewshed(o, H, hObs = P.vue.hauteur_observateur_m, hTgt = P.vue.hauteur_cible_m, portee){
 const {n, cell, el} = G, ny = G.ny || n, V = portee > 0 ? {portee_m:portee} : P.vue, Rc = Math.ceil(V.portee_m/cell);
 const oi = o % n, oj = (o/n) | 0, z0 = el[o] + hObs, kc = 0.87/(2*6371000);
 const vis = new Uint8Array(n*ny); vis[o] = 1;
 const ray = (ti, tj) => {
  const dx = ti - oi, dy = tj - oj, steps = Math.max(Math.abs(dx), Math.abs(dy))*2; let maxA = -Infinity;
  for (let s = 1; s <= steps; s++) {
   const fi = oi + dx*s/steps, fj = oj + dy*s/steps, i = Math.round(fi), j = Math.round(fj);
   if (i < 0 || j < 0 || i >= n || j >= ny) break;
   const d = Math.hypot(fi - oi, fj - oj)*cell; if (d > V.portee_m) break;
   const c = j*n + i, drop = kc*d*d;
   if ((el[c] + hTgt - drop - z0)/d >= maxA) vis[c] = 1;
   const a = (H[c] - drop - z0)/d; if (a > maxA) maxA = a;
  }
 };
 for (let t = -Rc; t <= Rc; t++) { ray(oi+t, oj-Rc); ray(oi+t, oj+Rc); ray(oi-Rc, oj+t); ray(oi+Rc, oj+t); }
 return vis;
}
/* ---------- graphe de déplacement ---------- */
// nœuds 0..N-1 = mailles (tout-terrain), N..N+R-1 = nœuds routiers
function ctxOf(k){ return {n:G.n, ny:G.ny || G.n, N:G.n*(G.ny || G.n), R:G.R, p:P[k], v:G.v[k], dk:G.cell/1000, rs:ROADKEYS.map(x => P[k][x]), pe:penalitesEau(k)}; }
// appelle cb(w, temps_h, longueur_km, maille1, maille2, ouvrage) pour chaque arc sortant de u
function forEachEdge(u, X, cb){
 const {n, ny, N, R, p, v, dk, rs} = X;
 if (u < N) {
  if (v[u] <= 0) return;
  const ui = u % n, uj = (u/n) | 0;
  for (const [dx, dy] of NB) {
   const i = ui+dx, j = uj+dy; if (i < 0 || j < 0 || i >= n || j >= ny) continue;
   const w = j*n + i; if (v[w] <= 0) continue;
   const e = edgeIdx(u, dx, dy), fl = G.F[e];
   let pen = 0;
   if (fl & 1) { const t = X.pe.get(e); if (!(t >= 0)) continue; pen += t; }   // eau : gué selon largeur, profondeur et classe (sinon route seulement)
   if (fl & 2) { if (p.franchissement_ruisseau_min < 0) continue; pen += p.franchissement_ruisseau_min; }
   if (fl & 4) { if (p.franchissement_autoroute_min < 0) continue; pen += p.franchissement_autoroute_min; }
   if (fl & 8) { if (p.franchissement_voie_ferree_min < 0) continue; pen += p.franchissement_voie_ferree_min; }
   if (fl & 32) { if (p.franchissement_haie_min < 0) continue; pen += p.franchissement_haie_min; }
   const h = Math.hypot(dx, dy), len = h*dk, ex = dx/h, ey = dy/h;
   const along = (G.el[w] - G.el[u])/(len*1000)*100;
   const gx = (G.gx[u] + G.gx[w])/2, gy = (G.gy[u] + G.gy[w])/2, cross = Math.abs(gx*ey - gy*ex)*100;
   const fs = slopeFactor(along, cross, p); if (fs < 0.02) continue;
   cb(w, (len/2/v[u] + len/2/v[w])/fs + pen/60, len, u, w, -1);
  }
  const rr = G.cellRoads.get(u); if (rr) for (const r of rr) cb(N + r, R.dc[r]/v[u], R.dc[r], u, u, -1);
 } else {
  const r = u - N, a = R.adj[r];
  for (let q = 0; q < a.length; q += 5) {
   const sp = rs[a[q+2]]; if (!(sp > 0)) continue;
   let t = a[q+1]/sp;
   if (a[q+4]) { if (p.franchissement_gue_min < 0) continue; t += p.franchissement_gue_min/60; }
   const ce = a[q+3] >= 0 && G.coupe && !X.ignoreCut ? G.coupe[a[q+3]] : 0;   // ouvrage coupé (1) ou dégradé (2)
   if (ce === 1) continue; if (ce === 2) t *= P.facteur_temps_ouvrage_degrade || 3;
   cb(N + a[q], t, a[q+1], R.cell[r], R.cell[a[q]], a[q+3]);
  }
  const c = R.cell[r]; if (R.exit[r] && c >= 0 && v[c] > 0) cb(c, R.dc[r]/v[c], R.dc[r], c, c, -1);
 }
}
// Dijkstra multi-sources. Sans opts : renvoie T (Float64Array, heures, par nœud : mailles 0..N-1 puis nœuds routiers),
// comportement et résultats inchangés. Avec opts (outil Ennemi), renvoie {T, brut, pred, ouvrage, fin} :
//  opts.mult  : Float32Array (N) facteur de coût selon la maille d'arrivée de l'arc (ex. 1 + poids × exposition) ;
//               T est alors le coût pondéré, brut le temps réel (heures) le long du meilleur chemin pondéré ;
//  opts.cible : Uint8Array (N) : arrêt dès qu'une maille cible est atteinte (fin = ce nœud, -1 si aucune) ;
//  opts.t0    : temps de départ (heures) de chaque source, même ordre que sources (ex. contacts à des heures différentes) ;
//  pred[w]    : nœud précédent sur le meilleur chemin (-1 pour une source ou un nœud non atteint) ;
//  ouvrage[w] : indice dans G.feats de l'ouvrage franchi par l'arc pred[w] → w (-1 si aucun).
// Le chemin vers w : remonter pred depuis w (voir cheminVers).
function search(sources, k, opts){
 if (opts) return searchEtendu(sources, k, opts);
 const X = ctxOf(k), M = X.N + X.R.lon.length;
 const T = new Float64Array(M).fill(Infinity), done = new Uint8Array(M);
 const hk = [], hv = [];
 const push = (key, val) => { hk.push(key); hv.push(val); let i = hk.length-1;
  while (i > 0) { const q = (i-1) >> 1; if (hk[q] <= hk[i]) break; [hk[q],hk[i]] = [hk[i],hk[q]]; [hv[q],hv[i]] = [hv[i],hv[q]]; i = q; } };
 const pop = () => { const top = hv[0], lk = hk.pop(), lv = hv.pop();
  if (hk.length) { hk[0] = lk; hv[0] = lv; let i = 0;
   for (;;) { const l = 2*i+1, r = l+1; let m = i;
    if (l < hk.length && hk[l] < hk[m]) m = l; if (r < hk.length && hk[r] < hk[m]) m = r;
    if (m === i) break; [hk[m],hk[i]] = [hk[i],hk[m]]; [hv[m],hv[i]] = [hv[i],hv[m]]; i = m; } }
  return top; };
 for (const s of sources) { T[s] = 0; push(0, s); }
 let u;
 const relax = (w, dt) => { if (done[w]) return; const nt = T[u] + dt; if (nt < T[w]) { T[w] = nt; push(nt, w); } };
 while (hk.length) { u = pop(); if (done[u]) continue; done[u] = 1; forEachEdge(u, X, relax); }
 return T;
}
function searchEtendu(sources, k, opts){
 const X = ctxOf(k), N = X.N, M = N + X.R.lon.length, mult = opts.mult || null, cible = opts.cible || null, t0 = opts.t0 || null;
 const T = new Float64Array(M).fill(Infinity), brut = new Float64Array(M).fill(Infinity), pred = new Int32Array(M).fill(-1), ouv = new Int32Array(M).fill(-1), done = new Uint8Array(M);
 const hk = [], hv = [];
 const push = (key, val) => { hk.push(key); hv.push(val); let i = hk.length-1;
  while (i > 0) { const q = (i-1) >> 1; if (hk[q] <= hk[i]) break; [hk[q],hk[i]] = [hk[i],hk[q]]; [hv[q],hv[i]] = [hv[i],hv[q]]; i = q; } };
 const pop = () => { const top = hv[0], lk = hk.pop(), lv = hv.pop();
  if (hk.length) { hk[0] = lk; hv[0] = lv; let i = 0;
   for (;;) { const l = 2*i+1, r = l+1; let m = i;
    if (l < hk.length && hk[l] < hk[m]) m = l; if (r < hk.length && hk[r] < hk[m]) m = r;
    if (m === i) break; [hk[m],hk[i]] = [hk[i],hk[m]]; [hv[m],hv[i]] = [hv[i],hv[m]]; i = m; } }
  return top; };
 sources.forEach((s, q) => { const t = t0 ? +t0[q] || 0 : 0; if (t < T[s]) { T[s] = t; brut[s] = t; push(t, s); } });
 let u, fin = -1;
 const relax = (w, dt, len, c1, c2, f) => { if (done[w]) return; const nt = T[u] + (mult && c2 >= 0 ? dt*mult[c2] : dt);
  if (nt < T[w]) { T[w] = nt; brut[w] = brut[u] + dt; pred[w] = u; ouv[w] = f; push(nt, w); } };
 while (hk.length) { u = pop(); if (done[u]) continue; done[u] = 1; if (cible && u < N && cible[u]) { fin = u; break; } forEachEdge(u, X, relax); }
 return {T, brut, pred, ouvrage:ouv, fin};
}
// search par étapes (outil Ennemi) : MÊME algorithme, mêmes opérations dans le même ordre, donc résultats strictement
// identiques à search(sources, k, opts) (vérifié par tests/moteur.js) ; générateur « yield [texte, avancement 0-1] » toutes les
// SEARCH_PAS mailles fixées, à passer à enSequences (rend la main toutes les ~40 ms) ou à finir. L'outil Terrain garde search.
const SEARCH_PAS = 2048;
function* searchEtapes(sources, k, opts, texte){
 const X = ctxOf(k), N = X.N, M = N + X.R.lon.length, ext = !!opts, o = opts || {}, mult = o.mult || null, cible = o.cible || null, t0 = o.t0 || null;
 const T = new Float64Array(M).fill(Infinity), done = new Uint8Array(M);
 const brut = ext ? new Float64Array(M).fill(Infinity) : null, pred = ext ? new Int32Array(M).fill(-1) : null, ouv = ext ? new Int32Array(M).fill(-1) : null;
 const hk = [], hv = [];
 const push = (key, val) => { hk.push(key); hv.push(val); let i = hk.length-1;
  while (i > 0) { const q = (i-1) >> 1; if (hk[q] <= hk[i]) break; [hk[q],hk[i]] = [hk[i],hk[q]]; [hv[q],hv[i]] = [hv[i],hv[q]]; i = q; } };
 const pop = () => { const top = hv[0], lk = hk.pop(), lv = hv.pop();
  if (hk.length) { hk[0] = lk; hv[0] = lv; let i = 0;
   for (;;) { const l = 2*i+1, r = l+1; let m = i;
    if (l < hk.length && hk[l] < hk[m]) m = l; if (r < hk.length && hk[r] < hk[m]) m = r;
    if (m === i) break; [hk[m],hk[i]] = [hk[i],hk[m]]; [hv[m],hv[i]] = [hv[i],hv[m]]; i = m; } }
  return top; };
 if (ext) sources.forEach((s, q) => { const t = t0 ? +t0[q] || 0 : 0; if (t < T[s]) { T[s] = t; brut[s] = t; push(t, s); } });
 else for (const s of sources) { T[s] = 0; push(0, s); }
 let u, fin = -1, nb = 0;
 const relax = ext ? (w, dt, len, c1, c2, f) => { if (done[w]) return; const nt = T[u] + (mult && c2 >= 0 ? dt*mult[c2] : dt);
  if (nt < T[w]) { T[w] = nt; brut[w] = brut[u] + dt; pred[w] = u; ouv[w] = f; push(nt, w); } }
  : (w, dt) => { if (done[w]) return; const nt = T[u] + dt; if (nt < T[w]) { T[w] = nt; push(nt, w); } };
 const lbl = texte || "Recherche des itinéraires";
 while (hk.length) { u = pop(); if (done[u]) continue; done[u] = 1;
  if (ext && cible && u < N && cible[u]) { fin = u; break; }
  forEachEdge(u, X, relax);
  if (++nb % SEARCH_PAS === 0) yield [lbl, Math.min(1, nb/M)]; }
 return ext ? {T, brut, pred, ouvrage:ouv, fin} : T;
}
// nœuds du chemin (de la source à w) d'après un résultat de search(…, opts) ; [] si w n'est pas atteint
function cheminVers(r, w){
 if (w < 0 || !isFinite(r.T[w])) return [];
 const nodes = []; for (let x = w; x >= 0; x = r.pred[x]) nodes.push(x);
 return nodes.reverse();
}
function cellAt(ll){
 const b = G.b, n = G.n, ny = G.ny || n;
 const i = Math.floor((ll.lng - b.w)/(b.e - b.w)*n), j = Math.floor((b.n - ll.lat)/(b.n - b.s)*ny);
 if (i < 0 || j < 0 || i >= n || j >= ny) return -1;
 const k = j*n + i; return G.masque && !G.masque[k] ? -1 : k;   // rectangle orienté : maille hors zone = hors terrain
}
function cellLL(k){ const b = G.b, n = G.n, ny = G.ny || n, i = k % n, j = Math.floor(k/n);
 return [b.w + (i+0.5)/n*(b.e-b.w), b.n - (j+0.5)/ny*(b.n-b.s)]; }
function b64(a){ const u = new Uint8Array(a.buffer, a.byteOffset, a.byteLength); let s = "";
 for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000)); return btoa(s); }
const TA = {Float32Array, Float64Array, Uint8Array, Int32Array};
// encodage d'un tableau binaire : {type, b64} ; tolérant (absent = absent, déjà encodé = inchangé)
const enc = a => a == null ? a : (a.b64 !== undefined ? a : {type:a.constructor.name, b64:b64(a)});
function dec(o){ if (o == null || ArrayBuffer.isView(o)) return o;
 const s = atob(o.b64), u = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i); return new TA[o.type](u.buffer); }

/* ---------- contrat JSON terrain-gtia (voir CONTRAT-JSON.md) : lecture unique, export v3 ou v4 ---------- */
// Version la plus récente lue et écrite. Un document n'est écrit en version 4 que s'il en a besoin (échelon Division, grille non carrée,
// raster fin différent de 4 pixels par maille, sous-zone rattachée à une zone Division) : une zone GTIA ordinaire reste écrite en version 3,
// octet pour octet comme avant le socle Division (non-régression, lisible par les outils d'avant).
const VERSION_TERRAIN = 4;
const ECHELON_DEFAUT = "GTIA";
// le document de la zone G a-t-il besoin de la version 4 ?
function besoinV4(g){ g = g || G; return g.echelon === "DIV" || !!g.parent || (g.ny || g.n) !== g.n || (g.S || S) !== S || !!g.cadre || !!g.raccord; }
// rectangle orienté lu dans un document (faits.cadre_oriente) : {orientation_deg, centre, front_m, profondeur_m, coins} ; null s'il manque ou est
// incomplet (le document se lit alors sans orientation, comme avant)
function lireCadre(x){
 if (!x || typeof x !== "object") return null;
 const a = +x.orientation_deg, f = +x.front_m, p = +x.profondeur_m, c = x.centre;
 if (!isFinite(a) || !(f > 0) || !(p > 0) || !Array.isArray(c) || c.length < 2 || !isFinite(+c[0]) || !isFinite(+c[1])) return null;
 return cadreOriente({lng:+c[0], lat:+c[1]}, f, p, a);
}
// lien vers la zone parente (sous-zone GTIA ouverte depuis une zone Division) : {id, nom, bbox} ; id obligatoire
function lireParent(x){
 if (!x || typeof x !== "object" || x.id == null) return null;
 const r = {id:String(x.id)}; if (x.nom != null) r.nom = String(x.nom);
 if (x.bbox && ["w","e","s","n"].every(k => typeof x.bbox[k] === "number")) r.bbox = {w:x.bbox.w, e:x.bbox.e, s:x.bbox.s, n:x.bbox.n};
 return r;
}
// identifiant d'un fichier sans « id » (version 2) : empreinte du nom, de la date et de l'emprise (même fichier = même identifiant)
function idFichier(o){
 const f = o.faits || {}, sig = [o.nom, o.date, f.bbox && f.bbox.w, f.bbox && f.bbox.s, f.n != null ? f.n : f.nx, f.maille_m].join("|");
 let h = 0; for (let i = 0; i < sig.length; i++) h = (h*31 + sig.charCodeAt(i)) | 0;
 return "f" + (h >>> 0).toString(36);
}
// Lecture de tout ce qui décrit un terrain : fichier terrain-gtia v2 ou v3, zone enregistrée v3 (même contenu que le fichier),
// zone enregistrée ancienne (avant v3 : faits en tableaux binaires, clés courtes). Renvoie les faits décodés et les saisies ;
// les résultats éventuellement présents sont ignorés : ils sont toujours recalculés (un seul chemin de calcul).
function lireTerrain(o){
 if (!o || typeof o !== "object") throw new Error("terrain illisible");
 if (o.format === "terrain-gtia") {
  const v = +o.version || 0;
  if (v > VERSION_TERRAIN) throw new Error(`fichier terrain de version ${v}, plus récente que cet outil (version ${VERSION_TERRAIN}) : mettez l'outil à jour`);
  if (v < 2) throw new Error("fichier terrain trop ancien (version " + (o.version || "?") + ") : réanalysez la zone");
  const f = o.faits, gr = f && f.grilles;
  if (!gr || !f.obstacles_fins) throw new Error("fichier terrain sans faits (grilles, obstacles) : réexportez-le depuis l'outil terrain");
  // v4 : nx (colonnes) et ny (lignes) ; v2/v3 : n × n. sur_echantillonnage (pixels du raster fin par maille) : 4 avant la v4.
  const nx = +(f.nx || f.n), ny = +(f.ny || nx), Sf = +f.sur_echantillonnage || S, W = +f.W || nx*Sf, Wy = +f.Wy || ny*Sf;
  if (!(nx > 0 && ny > 0)) throw new Error("fichier terrain sans dimensions de grille (faits.n ou faits.nx, faits.ny)");
  const ech = v >= 4 && o.echelon === "DIV" ? "DIV" : ECHELON_DEFAUT;
  const L = {}; for (const k of LAYERS) if (gr["fraction_" + k]) L[k] = dec(gr["fraction_" + k]);
  return {id:o.id || idFichier(o), t:o.t || null, nom:o.nom, date:o.date, version:v, parametres:o.parametres, echelon:ech, parent:v >= 4 ? lireParent(o.parent) : null,
   faits:{b:f.bbox, n:nx, ny, cell:f.maille_m, W, Wy, S:Sf, profil_osm:f.profil_osm || null, sl:dec(gr.pente_pct), el:dec(gr.altitude_m), gx:dec(gr.gradient_est), gy:dec(gr.gradient_sud),
    L:ensureLayers(L, nx, ny), M:dec(f.obstacles_fins.donnees), ways:f.voies || [], pnodes:f.points || [], rivs:f.cours_eau || null, rus:f.ruisseaux || null,
    objets:v >= 4 && f.objets_div && typeof f.objets_div === "object" && !Array.isArray(f.objets_div) ? f.objets_div : null,
    cadre:v >= 4 && !f.raccord ? lireCadre(f.cadre_oriente) : null, raccord:v >= 4 ? lireRaccord(f.raccord) : null,   // zone raccordée (faits.raccord) : pas de cadre orienté
    masque:v >= 4 && (f.cadre_oriente || f.raccord) && f.masque_zone ? dec(f.masque_zone) : null},
   couloirs:o.couloirs || [], obs:o.obs || [], vus:o.vus || [], coupures:o.coupures || [], journal:o.journal_coupures || o.journal || [], saisiesEau:Array.isArray(o.saisies_eau) ? o.saisies_eau : []};
 }
 const f = o.faits;
 if (f && f.b && f.sl) {   // zone enregistrée avant la version 3 (tableaux binaires, ou encodés base64 par les outils ennemi)
  const L = {}; for (const k in f.L || {}) L[k] = dec(f.L[k]);
  return {id:o.id, t:o.t || null, nom:o.nom, date:o.date, version:0, parametres:o.parametres, echelon:ECHELON_DEFAUT, parent:null,
   faits:{b:f.b, n:f.n, ny:f.n, cell:f.cell, W:f.W, Wy:f.W, S:f.W/f.n, sl:dec(f.sl), el:dec(f.el), gx:dec(f.gx), gy:dec(f.gy), L:ensureLayers(L, f.n), M:dec(f.M),
    ways:f.ways || [], pnodes:f.pnodes || [], rivs:f.rivs || null, rus:f.rus || null},
   couloirs:o.couloirs || [], obs:o.obs || [], vus:o.vus || [], coupures:o.coupures || [], journal:o.journal || [], saisiesEau:Array.isArray(o.saisies_eau) ? o.saisies_eau : []};
 }
 throw new Error("ce n'est pas un fichier terrain-gtia (exporté par l'outil terrain)");
}
// Pose G (faits, saisies) et P (paramètres complétés par DEF_TERRAIN), puis obstacles fins (par bandes de lignes), réseau routier, ouvrages et coupures.
// params : jeu de paramètres à utiliser à la place de celui du terrain (facultatif).
function* preparerTerrainEtapes(o, params){
 const z = lireTerrain(o), f = z.faits;
 G = {id:z.id, t:z.t, nom:z.nom, date:z.date, versionSource:z.version, b:f.b, n:f.n, cell:f.cell, W:f.W, sl:f.sl, el:f.el, gx:f.gx, gy:f.gy,
  L:f.L, M:f.M, ways:f.ways, pnodes:f.pnodes, rivs:f.rivs, rus:f.rus,
  couloirs:z.couloirs, obs:z.obs, vus:z.vus, coupures:z.coupures, journal:z.journal, saisiesEau:z.saisiesEau};
 // champs du socle Division : échelon et parent posés seulement s'ils existent ; ny, S, Wy complétés par dimsG (= n, 4, W sur une zone GTIA)
 if (z.echelon === "DIV") G.echelon = "DIV";
 if (z.parent) G.parent = z.parent;
 if (f.ny !== f.n) G.ny = f.ny;
 if (f.S !== S) G.S = f.S;
 if (f.profil_osm) G.profil_osm = f.profil_osm;
 if (f.objets) G.objets = f.objets;   // objets complémentaires de l'échelon Division (v4, faits.objets_div), absents des fichiers plus anciens
 if (f.cadre) G.cadre = f.cadre;   // rectangle orienté (v4, faits.cadre_oriente) : mailles hors du rectangle masquées
 if (f.raccord) G.raccord = f.raccord;   // zone raccordée (v4, faits.raccord) : mailles hors de la réunion des cadres des sources masquées
 dimsG(); poserMasque(G, f.masque);
 idsCoursEau(G.rivs);
 P = withDefaultsTerrain(params !== undefined ? params : z.parametres, G.echelon);
 G.F = yield* barriersEtapes(G.M, G.n, G.W, 0, 0.02, G.ny, G.S);
 yield ["Réseau routier et ouvrages", 0.02];
 buildNetwork(); appliquerCoupures(); appliquerSaisiesEau();
 return G;
}
function preparerTerrain(o, params){ return finir(preparerTerrainEtapes(o, params)); }
function finirTerrain(){ G.hpExp = G.hp.map(h => ({lonlat:cellLL(h.c)})); G.sol = P.sol_humide ? "humide" : "sec"; G._pret = true; return G; }
/* Nouvelle zone (G) à partir de faits fraîchement calculés (faitsZoneEtapes de donnees-osm.js) : analyse Division d'index.html et démonstration
   Division. meta = {id, t, nom, date, echelon ("DIV" ou "GTIA"), parent ({id, nom, bbox} ou null), profil_osm}. Le calcul suit : buildNetwork()
   puis computeEtapes() et finirTerrain(). */
function nouvelleZone(b, faits, meta){
 const m = meta || {}, f = faits, now = Date.now();
 G = {id:m.id || "z" + now.toString(36), t:m.t || now, nom:m.nom || "", date:m.date || "", b, n:f.n, cell:f.cell,
  W:f.W, sl:f.sl, el:f.el, gx:f.gx, gy:f.gy, L:f.L, M:f.M, ways:f.ways, pnodes:f.pnodes, rivs:f.rivs, rus:f.rus,
  couloirs:[], obs:[], vus:[], coupures:[], journal:[], saisiesEau:[]};
 if (m.echelon === "DIV") G.echelon = "DIV";
 if (m.parent) G.parent = lireParent(m.parent);
 if (m.profil_osm) G.profil_osm = m.profil_osm;
 if (f.objets_div) G.objets = f.objets_div;
 G.ny = f.ny || f.n; G.S = f.S || S; G.Wy = f.Wy || G.ny*G.S;
 if (m.cadre) { G.cadre = m.cadre; poserMasque(G); }   // rectangle orienté (empriseAnalyse) : masque des mailles hors zone
 if (m.raccord) { G.raccord = m.raccord; poserMasque(G); }   // zone raccordée (empriseRaccord) : masque = réunion des cadres des sources
 if (f.F) G.F = f.F;
 return G;
}
// chemin unique d'ouverture d'un terrain, découpé en étapes [texte, avancement]
function* ouvrirTerrainEtapes(o, params){
 yield* preparerTerrainEtapes(o, params);
 yield* computeEtapes();
 finirTerrain();
}
function ouvrirTerrain(o, params){ for (const _ of ouvrirTerrainEtapes(o, params)); return G; }
// Fichier exporté (v2 ou v3) : même calcul qu'une zone enregistrée. Les paramètres du fichier sont complétés sur place
// (o.parametres devient P) : les pages qui reprennent ensuite terr.parametres obtiennent des paramètres complets.
function chargerTerrain(o){
 ouvrirTerrain(o);
 if (o && typeof o === "object") o.parametres = P;
 return G;
}
// taille d'une zone enregistrée (pour les listes), quel que soit son format
// km : largeur (front) ; nx, ny : colonnes et lignes ; km_y : hauteur (profondeur) ; echelon : "GTIA" ou "DIV"
function infoZone(z){ const f = z.faits || {}, n = f.nx || f.n, ny = f.ny || n, cell = f.maille_m || f.cell;
 const cad = z.version >= 4 && f.cadre_oriente ? lireCadre(f.cadre_oriente) : null;   // rectangle orienté : dimensions du rectangle (km, km_y) et orientation
 return {n, cell, km:cad ? cad.front_m/1000 : n*cell/1000, nx:n, ny, km_y:cad ? cad.profondeur_m/1000 : ny*cell/1000, echelon:z.echelon === "DIV" ? "DIV" : ECHELON_DEFAUT, orientation:cad ? cad.orientation_deg : 0,
  raccord:z.version >= 4 && f.raccord && Array.isArray(f.raccord.sources) ? f.raccord.sources.length : 0}; }   // zone raccordée : nombre de zones sources

// Document terrain-gtia version 3 : contenu du fichier exporté ET de la zone enregistrée dans le navigateur (IndexedDB).
const ENC_CACHE = new WeakMap();   // encodages déjà faits (les tableaux ne sont jamais modifiés en place : un recalcul crée de nouveaux tableaux)
const encC = a => { if (a == null) return a; let e = ENC_CACHE.get(a); if (!e) { e = enc(a); ENC_CACHE.set(a, e); } return e; };
function documentTerrain(){
 dimsG();
 const N = G.n*G.ny, v4 = besoinV4(), AR = armes(), zinfo = z => ({surface_km2:z.area, orientation:z.axe, longueur_km:z.len, largeur_moy_km:z.wid, centre:[z.lon, z.lat]});
 let eau = 0; for (let c = 0; c < N; c++) if (G.cls.chenille[c] === 0) eau++;
 // rectangle orienté : land = mailles de la zone hors eau (classe HORS_ZONE comptée nulle part)
 const land = Math.max(1, nbZone() - eau), pct = (cl, v) => { let s = 0; for (let c = 0; c < N; c++) if (cl[c] === v) s++; return s/land*100; };
 const etat = i => G.coupeIdx && G.coupeIdx[i] >= 0 ? G.coupures[G.coupeIdx[i]].etat : "intact";
 return {
  format:"terrain-gtia", version:v4 ? 4 : 3, id:G.id, t:G.t || null, nom:G.nom, date:G.date,
  ...(v4 ? {echelon:G.echelon === "DIV" ? "DIV" : ECHELON_DEFAUT, parent:G.parent || null} : {}),
  note:v4 ? "Contrat : CONTRAT-JSON.md (version 4). Grilles de nx×ny mailles (nx colonnes d'ouest en est, ny lignes du nord au sud), ligne 0 au nord, colonne 0 à l'ouest, indice j*nx + i. Tableaux binaires {type, b64} encodés en base64 (petit-boutiste). Seuils fictifs ou de seconde main (voir parametres._sources). Les résultats sont recalculés à l'ouverture."
   : "Contrat : CONTRAT-JSON.md. Grilles de n×n mailles, ligne 0 au nord, colonne 0 à l'ouest. Tableaux binaires {type, b64} encodés en base64 (petit-boutiste). Seuils fictifs ou de seconde main (voir parametres._sources). Les résultats sont recalculés à l'ouverture.",
  parametres:G.echelon === "DIV" ? parametresDocDiv(P) : P,   // Division : sans les réglages des couloirs et axes (PARAMS_DEDUCTIONS)
  faits:{
   ...(v4 ? {bbox:G.b, n:G.n, nx:G.n, ny:G.ny, maille_m:G.cell, sur_echantillonnage:G.S, W:G.W, Wy:G.Wy, profil_osm:G.profil_osm || (G.echelon === "DIV" ? "structurant" : "complet")}
    : {bbox:G.b, n:G.n, maille_m:G.cell, sur_echantillonnage:S, W:G.W}),
   grilles:{altitude_m:encC(G.el), pente_pct:encC(G.sl), gradient_est:encC(G.gx), gradient_sud:encC(G.gy),
    ...Object.fromEntries(LAYERS.map(k => ["fraction_" + k, encC(G.L[k])]))},
   obstacles_fins:{bits:BIT, donnees:encC(G.M)},
   voies:G.ways, points:G.pnodes, cours_eau:G.rivs || null, ruisseaux:G.rus || null,
   ...(v4 && G.objets ? {objets_div:G.objets} : {}),   // objets complémentaires de l'échelon Division (CONTRAT-JSON.md) ; absents : rien n'est écrit
   ...(G.cadre ? {cadre_oriente:{orientation_deg:G.cadre.orientation_deg, centre:G.cadre.centre, front_m:G.cadre.front_m, profondeur_m:G.cadre.profondeur_m, coins:G.cadre.coins},
    masque_zone:encC(G.masque || masqueCadre(G))} : {}),   // rectangle orienté : absent sans orientation (document inchangé)
   ...(G.raccord ? {raccord:{sources:G.raccord.sources, contours:G.raccord.contours}, masque_zone:encC(G.masque || masqueCadre(G))} : {})   // zone raccordée : absent sinon
  },
  resultats:{
   sol:P.sol_humide ? "humide" : "sec",
   legende_classes:{0:"eau", 1:"NO-GO", 2:"SLOW-GO", 3:"GO"},
   // échelon Division : ni couloirs de mobilité, ni axes d'approche (déductions tactiques ; décision du 01/12/2026, l'analyse terrain Division
   // ne contient que des faits). Le moteur les calcule toujours (G.corr, G.axm : préférence de l'outil Ennemi), ils ne sont pas exportés.
   par_arme:Object.fromEntries(AR.map(k => [k, G.echelon === "DIV" ? {
    classes:encC(G.cls[k]), vitesse_kmh:encC(G.v[k]), couvert:encC(G.cov[k]),
    pourcentages_hors_eau:{GO:pct(G.cls[k], 3), SLOW_GO:pct(G.cls[k], 2), NO_GO:pct(G.cls[k], 1)},
    goulets:G.gou[k].map(g => ({ouvrage:g.f, id_ouvrage:G.feats[g.f].id, isole_pct:g.pct})),
    zones_coupees:{pct:G.isoPct[k], masque:encC(G.iso[k])}} : {
    classes:encC(G.cls[k]), vitesse_kmh:encC(G.v[k]), couloirs_mobilite:encC(G.corr[k]), couvert:encC(G.cov[k]),
    pourcentages_hors_eau:{GO:pct(G.cls[k], 3), SLOW_GO:pct(G.cls[k], 2), NO_GO:pct(G.cls[k], 1)},
    couloirs:G.zs[k].map(zinfo),
    axes_approche:G.axes[k].map(x => Object.assign(zinfo(x), {nb_couloirs:x.nb, couloirs:x.couloirs})),
    goulets:G.gou[k].map(g => ({ouvrage:g.f, id_ouvrage:G.feats[g.f].id, isole_pct:g.pct})),
    zones_coupees:{pct:G.isoPct[k], masque:encC(G.iso[k])}}])),
   ouvrages:G.feats.map((f, i) => ({id:i, id_ouvrage:f.id, type:f.type, precision:f.subs, nom:f.nm, lon:f.lon, lat:f.lat, longueur_m:Math.round(f.len), cours_eau_important:!!f.maj, etat:etat(i)})),
   intervisibilite:{
    points_hauts:G.hp.map(h => ({lonlat:cellLL(h.c), altitude_m:h.el, domine_m:h.prom, vue_pct:h.pct})),
    nb_points_hauts_voyant:encC(G.vueCnt),
    points_observation:(G.obs || []).map((o, i) => ({lonlat:cellLL(o), vue_pct:G.obsPct[i]})),
    qui_voit:(G.vus || []).map((o, i) => ({lonlat:cellLL(o), visible_depuis_pct:G.vusInfo[i].pct, points_hauts:G.vusInfo[i].hp})),
    zones_voyant_mes_points:encC(G.vusV)
   },
   couloirs_AB:(G.couloirs || []).map((c, i) => { const r = G.cl && G.cl[i]; return {arme:c.k, depart:cellLL(c.a), arrivee:cellLL(c.b), meilleur_temps_h:r && r.ok ? r.best : null, masque:r && r.ok ? encC(r.m) : null}; })
  },
  couloirs:G.couloirs || [], obs:G.obs || [], vus:G.vus || [],
  coupures:(G.coupures || []).map(x => ({ouvrage:x.ouvrage != null ? x.ouvrage : null, type:x.type, lon:x.lon, lat:x.lat, nm:x.nm, etat:x.etat, t:x.t})),
  journal_coupures:G.journal || [],
  saisies_eau:(G.saisiesEau || []).map(x => ({troncon:x.troncon, largeur_m:+x.largeur_m > 0 ? +x.largeur_m : null, profondeur_m:+x.profondeur_m > 0 ? +x.profondeur_m : null, source:x.source || "", nm:x.nm || "", lon:x.lon, lat:x.lat, t:x.t}))
 };
}

/* ---------- calcul en séquences : un générateur « yield [texte, avancement 0-1] » rend la main à la page entre deux étapes ---------- */
// rend la main par message de tâche (MessageChannel) : pas ralenti quand l'onglet passe en arrière-plan, contrairement aux minuteries
// et à requestAnimationFrame (suspendu en arrière-plan) ; repli sur setTimeout hors navigateur
const rendreLaMain = (() => { let ch = null; const att = [];
 return () => new Promise(r => { if (typeof MessageChannel !== "function") return setTimeout(r, 0);
  if (!ch) { ch = new MessageChannel(); ch.port1.onmessage = () => att.shift()(); } att.push(r); ch.port2.postMessage(0); }); })();
// laisse la page se redessiner (progression visible) sans dépendre de requestAnimationFrame seul ; onglet caché : pas d'image à attendre
const uneImage = () => new Promise(res => { let fait = false; const ok = () => { if (!fait) { fait = true; res(); } };
 if (typeof document !== "undefined" && document.hidden || typeof requestAnimationFrame !== "function") return rendreLaMain().then(ok);
 requestAnimationFrame(ok); rendreLaMain().then(() => setTimeout(ok, 30)); });
// exécute le générateur en rendant la main toutes les ~tranche ms ; onStep(texte, avancement) ; s'arrête au bouton « Arrêter » (arretSi, si la page en a un) ;
// renvoie la valeur de retour du générateur. finir() exécute le même générateur d'un trait : mêmes résultats.
async function enSequences(gen, onStep, tranche){
 tranche = tranche || 40; let t0 = performance.now(), im = t0, r;
 while (!(r = gen.next()).done) {
  const t = performance.now();
  if (t - t0 > tranche) {
   if (onStep && r.value) onStep(r.value[0], r.value[1]);
   if (t - im > 250) { await uneImage(); im = performance.now(); } else await rendreLaMain();
   if (typeof arretSi === "function") arretSi();
   t0 = performance.now();
  }
 }
 return r.value;
}
function finir(gen){ let r; while (!(r = gen.next()).done); return r.value; }
// calcul d'une zone (outil terrain, outils ennemi) : même mécanisme
function enEtapes(gen, onStep){ return enSequences(gen, onStep); }
/* ---------- calcul complet d'une zone enregistrée par l'outil terrain (copie de index.html) ---------- */
const COVERS = ["foret","bati","marais","vigne","prairie"];
const COV_LBL = {foret:"forêt", bati:"bâti", marais:"marais", vigne:"vigne/verger", prairie:"prairie", eau:"eau"};
const covFactor = (k, p, wet) => k === "prairie" ? (wet ? P.facteur_prairie_humide : 1) : p["facteur_" + k];
function cellSpeed(L, c, p, wet){
 const v0 = p.vitesse_tout_terrain_kmh*(wet ? p.facteur_sol_humide : 1);
 const fr = {eau: Math.min(1, L.eau[c])}; let tot = fr.eau;
 for (const k of COVERS) { fr[k] = Math.min(1, L[k][c]); tot += fr[k]; }
 if (tot > 1) for (const k in fr) fr[k] /= tot;            // couverts superposés : on normalise
 const open = Math.max(0, 1 - Math.min(1, tot));
 let blocked = fr.eau, wsum = open, tsum = open/v0;           // temps par km pondéré (moyenne harmonique)
 for (const k of COVERS) {
  const f = covFactor(k, p, wet);
  if (f > 0) { wsum += fr[k]; tsum += fr[k]/(v0*f); } else blocked += fr[k];
 }
 if (blocked >= 0.5 || wsum <= 0) return 0;
 return wsum/tsum * (1 - blocked);                            // détour imposé par la part infranchissable
}
// calcul complet découpé en étapes : chaque « yield » [texte, avancement 0-1] rend la main à la page (barre de progression)
function* computeEtapes(){
 dimsG();
 const {n, ny, cell, L, sl} = G, N = n*ny, wet = !!P.sol_humide, AR = armes();
 G.v = {}; G.rel = {}; G.cr = {}; G.cls = {}; G.corr = {}; G.cov = {}; G.gou = {}; G.zs = {}; G.axes = {}; G.axm = {};
 appliquerCoupures();
 const Z = G.masque || null;   // rectangle orienté : mailles hors zone en classe HORS_ZONE, vitesse nulle (infranchissables), sans couvert
 const roadSeed = new Uint8Array(N); for (let c = 0; c < N; c++) roadSeed[c] = L.route[c] > 0 && (!Z || Z[c] === 1);
 const Droad = chamfer(roadSeed, n, ny);
 for (const k of AR) {
  yield ["Mobilité : " + ARM_LBL[k].toLowerCase(), 0.05 + 0.1*AR.indexOf(k)];
  const p = P[k], v = new Float32Array(N), cr = new Float32Array(N), rel = new Float32Array(N), cl = new Uint8Array(N), cov = new Uint8Array(N);
  for (let c = 0; c < N; c++) {
   if (Z && !Z[c]) { cl[c] = HORS_ZONE; continue; }
   v[c] = cellSpeed(L, c, p, wet);
   cr[c] = v[c]/p.vitesse_tout_terrain_kmh;                    // facteur de couvert (et de sol), référence sol sec
   rel[c] = cr[c]*slopeIso(sl[c], p);
   cl[c] = L.eau[c] >= 0.5 ? 0 : Math.min(covClass(cr[c]), slopeClass(sl[c], p));
   cov[c] = L.foret[c] >= P.seuil_couvert_foret && L.eau[c] < 0.5 && (v[c] > 0 || Droad[c]*cell <= p.couvert_acces_route_m);
  }
  G.v[k] = v; G.cr[k] = cr; G.rel[k] = rel; G.cls[k] = cl; G.cov[k] = cov;
  // couloirs de mobilité : GO sans eau, d'au moins largeur_couloir_m (ouverture morphologique par un disque)
  const go = new Uint8Array(N), notGo = new Uint8Array(N);
  for (let c = 0; c < N; c++) { go[c] = cl[c] === 3 && L.eau[c] < 0.02; notGo[c] = !go[c]; }
  const r = P.largeur_couloir_m/2/cell, D = chamfer(notGo, n, ny);
  const ctr = new Uint8Array(N); for (let c = 0; c < N; c++) ctr[c] = D[c] >= r;
  const D2 = chamfer(ctr, n, ny), corr = new Uint8Array(N);
  for (let c = 0; c < N; c++) corr[c] = go[c] && D2[c] <= r;
  const ca = couloirsEtAxes(corr);
  G.corr[k] = new Uint8Array(N); ca.zs.forEach(z => z.cells.forEach(c => G.corr[k][c] = 1));
  G.zs[k] = ca.zs; G.axes[k] = ca.axes; G.axm[k] = ca.mask;
 }
 yield* reseauEtapes(0.45, 0.85);
 yield ["Intervisibilité", 0.9];
 computeVue(); computeObs(); computeVus();
}
function compute(){ for (const _ of computeEtapes()); }
// couloirs de mobilité d'une classe à une largeur et une surface minimale données (même définition que ceux du calcul ci-dessus : mailles GO
// sans eau, ouverture morphologique par un disque, zones d'au moins surfMinKm2) ; masque de N mailles, rien n'est gardé dans G.
// Sert à l'outil Ennemi en Division (doctrine.axes.couloirs ; moteur-ennemi.js, ME.couloirsDiv) : jamais affiché dans l'outil Terrain.
function couloirsMobilite(k, largeurM, surfMinKm2){
 dimsG(); const n = G.n, ny = G.ny, N = n*ny, cl = G.cls[k], L = G.L, go = new Uint8Array(N), notGo = new Uint8Array(N);
 for (let c = 0; c < N; c++) { go[c] = cl[c] === 3 && L.eau[c] < 0.02; notGo[c] = !go[c]; }
 const r = largeurM/2/G.cell, D = chamfer(notGo, n, ny), ctr = new Uint8Array(N);
 for (let c = 0; c < N; c++) ctr[c] = D[c] >= r;
 const D2 = chamfer(ctr, n, ny), corr = new Uint8Array(N);
 for (let c = 0; c < N; c++) corr[c] = go[c] && D2[c] <= r;
 const mask = new Uint8Array(N);
 for (const cells of labelMask(corr).comps) if (cells.length*G.cell*G.cell/1e6 >= surfMinKm2) for (const c of cells) mask[c] = 1;
 return mask;
}
function computeVue(){
 const {n, cell, L, el} = G, ny = G.ny || n, N = n*ny, V = P.vue, H = surfaceHeights();
 // points hauts : mailles découvertes qui dominent le plus leur voisinage (1 km), espacées
 const I = new Float64Array((n+1)*(ny+1));
 for (let j = 0; j < ny; j++) { let s = 0; for (let i = 0; i < n; i++) { s += el[j*n + i]; I[(j+1)*(n+1) + i+1] = I[j*(n+1) + i+1] + s; } }
 const r = Math.max(2, Math.round(1000/cell)), cand = [];
 for (let c = 0; c < N; c++) {
  if (L.foret[c] >= 0.5 || L.eau[c] >= 0.5 || L.bati[c] >= 0.5 || (G.masque && !G.masque[c])) continue;
  const i = c % n, j = (c/n) | 0, x0 = Math.max(0, i-r), y0 = Math.max(0, j-r), x1 = Math.min(n, i+r+1), y1 = Math.min(ny, j+r+1);
  const m = (I[y1*(n+1)+x1] - I[y0*(n+1)+x1] - I[y1*(n+1)+x0] + I[y0*(n+1)+x0])/((x1-x0)*(y1-y0));
  cand.push([c, el[c] - m]);
 }
 cand.sort((a, b) => b[1] - a[1]);
 const hp = [];
 for (const [c, prom] of cand) {
  if (hp.length >= V.nb_points_hauts || prom <= 0) break;
  if (hp.some(h => distM(cellLL(h.c), cellLL(c)) < V.ecart_points_hauts_m)) continue;
  hp.push({c, prom, el:el[c]});
 }
 const cnt = new Uint8Array(N), Z = G.masque, Nz = nbZone();   // rectangle orienté : seules les mailles de la zone comptent
 for (const h of hp) { const vs = viewshed(h.c, H); let s = 0; for (let c = 0; c < N; c++) if (vs[c] && (!Z || Z[c])) { cnt[c]++; s++; } h.pct = s/Nz*100; }
 G.hp = hp; G.vueCnt = cnt;
}
// qui voit ce point : mailles d'où un observateur (hauteur_observateur_m) voit le point (hauteur_cible_m)
function computeVus(){
 const N = G.n*(G.ny || G.n), H = surfaceHeights(), u = new Uint8Array(N), V = P.vue, Z = G.masque, Nz = nbZone();
 G.vusInfo = (G.vus || []).map(o => { const vs = viewshed(o, H, V.hauteur_cible_m, V.hauteur_observateur_m); let s = 0;
  for (let c = 0; c < N; c++) if (vs[c] && (!Z || Z[c])) { u[c] = 1; s++; }
  return {pct:s/Nz*100, hp:G.hp.map((h, i) => vs[h.c] ? i : -1).filter(i => i >= 0)}; });
 G.vusV = u;
}
function computeObs(){
 const N = G.n*(G.ny || G.n), H = surfaceHeights(), u = new Uint8Array(N), Z = G.masque, Nz = nbZone();
 G.obsPct = G.obs.map(o => { const vs = viewshed(o, H); let s = 0; for (let c = 0; c < N; c++) if (vs[c] && (!Z || Z[c])) { u[c] = 1; s++; } return s/Nz*100; });
 G.obsV = u;
}
// goulets uniques : ouvrages dont la suppression isole au moins seuil_goulet_pct % des mailles
function goulets(k){
 const X = ctxOf(k), N = X.N, M = N + X.R.lon.length;
 const par = new Int32Array(M); for (let i = 0; i < M; i++) par[i] = i;
 const find = x => { while (par[x] !== x) { par[x] = par[par[x]]; x = par[x]; } return x; };
 const fe = G.feats.map(() => []);
 for (let u = 0; u < M; u++) forEachEdge(u, X, (w, dt, len, c1, c2, f) => {
  if (f >= 0) { fe[f].push(u, w); return; }
  const a = find(u), b2 = find(w); if (a !== b2) par[a] = b2;
 });
 const size = new Map(); for (let c = 0; c < N; c++) { const r = find(c); size.set(r, (size.get(r) || 0) + 1); }
 // graphe réduit : composantes connexes reliées seulement par des ouvrages
 const fr = fe.map(list => { const s = new Set(); for (const x of list) s.add(find(x)); return [...s]; });
 const adj = new Map();
 fr.forEach((rs, f) => { if (rs.length < 2) return; for (const r of rs) { if (!adj.has(r)) adj.set(r, []); adj.get(r).push(f); } });
 const piece = (start, skip, seen) => {
  let tot = 0; const st = [start];
  while (st.length) { const r = st.pop(); tot += size.get(r) || 0;
   for (const f of adj.get(r) || []) { if (f === skip) continue; for (const r2 of fr[f]) if (!seen.has(r2)) { seen.add(r2); st.push(r2); } } }
  return tot;
 };
 const res = [], Nz = nbZone(), lim = P.seuil_goulet_pct/100*Nz;   // rectangle orienté : part des mailles de la zone (hors zone : isolées, comptées nulle part)
 fr.forEach((rs, f) => {
  if (rs.length < 2) return;
  const whole = piece(rs[0], -1, new Set([rs[0]]));
  const seen = new Set(); let max = 0;
  for (const r of rs) if (!seen.has(r)) { seen.add(r); max = Math.max(max, piece(r, f, seen)); }
  if (whole - max >= lim) res.push({f, pct:(whole - max)/Nz*100});
 });
 return res;
}
function couloirMask(cl){
 const N = G.n*(G.ny || G.n), fa = search([cl.a], cl.k), fb = search([cl.b], cl.k), best = fa[cl.b];
 if (!isFinite(best)) return {ok:false};
 const lim = best*(1 + P.tolerance_couloir), m = new Uint8Array(N); let cnt = 0;
 for (let c = 0; c < N; c++) if (fa[c] + fb[c] <= lim) { m[c] = 1; cnt++; }
 return {ok:true, m, best, cnt};
}
// Zone enregistrée dans le navigateur (base « terrain-gtia ») : même chemin que le fichier (ouvrirTerrainEtapes).
// version découpée en étapes (outils ennemi : message d'avancement pendant l'ouverture)
async function calculerZoneEtapes(z, params, onStep){
 await enEtapes(ouvrirTerrainEtapes(z, params), onStep);
 return G;
}
function calculerZone(z, params){ return ouvrirTerrain(z, params); }

// paramètres par défaut de l'outil terrain (copie), pour compléter les zones anciennes
const DEF_TERRAIN = {
 "_sources": {
  "pente_chenille_30_50": "Seuils OTAN GO < 30 %, NO-GO > 50 %, cités par Rybanský (ICC 2003) : citation de seconde main, à vérifier.",
  "tobler": "Fantassin : Tobler (1993), v = 6·exp(−3,5·|pente + 0,05|) km/h.",
  "couloirs_axes": "Couloir de compagnie ≥ 500 m ; axe = couloirs à ≤ 2 km : Wikipédia « Mobility (military) », à vérifier dans l'ATP 2-01.3.",
  "autres": "Toutes les autres valeurs sont fictives, à calibrer sur un terrain connu.",
  "eau": "Cours d'eau sans pont (eau.* et eau_*/franchissement_eau_min par classe) : valeurs inventées, À VALIDER. Une classe passe à gué si largeur ≤ eau_largeur_max_m ET profondeur ≤ eau_profondeur_max_m. Largeur ou profondeur absente d'OSM : valeur supposée eau.*_supposee_* (prudente : bloque toutes les classes). Plan d'eau, mer, maille à moitié en eau : infranchissable. Berges, courant et fond non modélisés."
 },
 "seuil_GO": 0.5,
 "seuil_SLOWGO": 0.15,
 "sol_humide": false,
 "facteur_prairie_humide": 0.7,
 "largeur_couloir_m": 500,
 "surface_min_couloir_km2": 0.25,
 "ecart_max_axe_m": 2000,
 "tolerance_couloir": 0.25,
 "seuil_goulet_pct": 5,
 "seuil_couvert_foret": 0.6,
 "regroupement_ouvrages_m": 80,
 "facteur_temps_ouvrage_degrade": 3,
 "eau": {"largeur_supposee_riviere_m":30, "largeur_supposee_canal_m":15, "profondeur_supposee_riviere_m":1.5, "profondeur_supposee_canal_m":2.5, "canal_infranchissable":true},
 "vue": {"hauteur_observateur_m":2, "hauteur_cible_m":2.5, "hauteur_foret_m":15, "hauteur_bati_m":8, "portee_m":5000, "nb_points_hauts":8, "ecart_points_hauts_m":2000},
 "chenille":   {"vitesse_tout_terrain_kmh":30, "facteur_foret":0.15, "facteur_bati":0.3, "facteur_marais":0.05, "facteur_vigne":0.5, "facteur_sol_humide":0.8,
                "modele_pente":"seuils", "pente_GO_max_pct":30, "pente_NOGO_pct":50, "devers_max":30,
                "franchissement_ruisseau_min":2, "franchissement_autoroute_min":3, "franchissement_voie_ferree_min":2, "franchissement_haie_min":1, "franchissement_gue_min":2,
                "eau_largeur_max_m":40, "eau_profondeur_max_m":1.0, "franchissement_eau_min":10,
                "autoroute_kmh":60, "route_principale_kmh":50, "route_secondaire_kmh":40, "piste_kmh":30, "couvert_acces_route_m":0},
 "roue":       {"vitesse_tout_terrain_kmh":25, "facteur_foret":0.05, "facteur_bati":0.4, "facteur_marais":0, "facteur_vigne":0.4, "facteur_sol_humide":0.6,
                "modele_pente":"seuils", "pente_GO_max_pct":20, "pente_NOGO_pct":40, "devers_max":25,
                "franchissement_ruisseau_min":3, "franchissement_autoroute_min":-1, "franchissement_voie_ferree_min":3, "franchissement_haie_min":3, "franchissement_gue_min":3,
                "eau_largeur_max_m":25, "eau_profondeur_max_m":0.8, "franchissement_eau_min":10,
                "autoroute_kmh":90, "route_principale_kmh":70, "route_secondaire_kmh":50, "piste_kmh":30, "couvert_acces_route_m":150},
 "logistique": {"vitesse_tout_terrain_kmh":15, "facteur_foret":0, "facteur_bati":0.4, "facteur_marais":0, "facteur_vigne":0.2, "facteur_sol_humide":0.5,
                "modele_pente":"seuils", "pente_GO_max_pct":10, "pente_NOGO_pct":25, "devers_max":15,
                "franchissement_ruisseau_min":-1, "franchissement_autoroute_min":-1, "franchissement_voie_ferree_min":-1, "franchissement_haie_min":-1, "franchissement_gue_min":5,
                "eau_largeur_max_m":15, "eau_profondeur_max_m":0.5, "franchissement_eau_min":20,
                "autoroute_kmh":80, "route_principale_kmh":60, "route_secondaire_kmh":40, "piste_kmh":15, "couvert_acces_route_m":100},
 "fantassin":  {"vitesse_tout_terrain_kmh":4.5, "facteur_foret":0.7, "facteur_bati":0.8, "facteur_marais":0.4, "facteur_vigne":0.8, "facteur_sol_humide":0.85,
                "modele_pente":"tobler", "pente_GO_max_pct":40, "pente_NOGO_pct":100, "devers_max":60,
                "franchissement_ruisseau_min":1, "franchissement_autoroute_min":2, "franchissement_voie_ferree_min":1, "franchissement_haie_min":0.5, "franchissement_gue_min":2,
                "eau_largeur_max_m":20, "eau_profondeur_max_m":0.8, "franchissement_eau_min":15,
                "autoroute_kmh":0, "route_principale_kmh":5, "route_secondaire_kmh":5, "piste_kmh":5, "couvert_acces_route_m":0}
};
/* Paramètres par défaut de l'échelon Division (maille 500 m, 3 classes) : ceux du GTIA, sans le fantassin, avec les valeurs d'échelle
   remplacées ci-dessous. TOUTES ces valeurs d'échelle sont FICTIVES (choisies pour que les calculs aient un sens à la maille de 500 m),
   aucune n'est tirée d'un texte de doctrine : à vérifier et à calibrer (lot Terrain). Voir _sources.echelon_division. */
const DEF_TERRAIN_DIV = (() => {
 const r = JSON.parse(JSON.stringify(DEF_TERRAIN));
 delete r.fantassin;
 r._sources.echelon_division = "Échelon Division (socle du 01/12/2026) : largeur_couloir_m, surface_min_couloir_km2, ecart_max_axe_m, seuil_goulet_pct, regroupement_ouvrages_m et vue.* sont des valeurs FICTIVES d'échelle (maille de 500 m), sans source doctrinale : à vérifier (largeurs de couloir de brigade et de division : texte de doctrine à consulter, aucun consulté à ce jour). Vitesses, pentes et seuils de franchissement : ceux du GTIA (eux-mêmes fictifs ou de seconde main).";
 Object.assign(r, {
  largeur_couloir_m:3000,         // FICTIF : couloir de mobilité à l'échelle d'une brigade, à vérifier
  surface_min_couloir_km2:9,      // FICTIF : 3 × 3 km
  ecart_max_axe_m:10000,          // FICTIF : couloirs regroupés en axe à moins de 10 km
  seuil_goulet_pct:2,             // FICTIF : 2 % de 4 800 km² ≈ 96 km² isolés
  regroupement_ouvrages_m:200     // FICTIF : chaussées doubles et tronçons d'un même ouvrage, à la maille de 500 m
 });
 Object.assign(r.vue, {portee_m:15000, nb_points_hauts:12, ecart_points_hauts_m:10000});   // FICTIF : observation lointaine (jumelles, optiques de véhicule), à vérifier
 return r;
})();
// Réglages des couloirs de mobilité et des axes d'approche du moteur (déductions tactiques). Échelon Division (décision du 01/12/2026 : l'analyse
// terrain Division ne contient que des faits) : ni écrits dans le document (parametresDocDiv), ni affichés, ni réglables (withDefaultsTerrain
// reprend toujours les valeurs FICTIVES de DEF_TERRAIN_DIV) ; ils restent dans P pour le moteur, dont l'outil Ennemi utilise les couloirs (G.corr).
// Empreinte du terrain inchangée (ME.empreinteTerrain complète les paramètres du document par withDefaultsTerrain).
const PARAMS_DEDUCTIONS = ["largeur_couloir_m", "surface_min_couloir_km2", "ecart_max_axe_m"];
const SOURCE_ECHELON_DIV_DOC = "Échelon Division (socle du 01/12/2026) : seuil_goulet_pct, regroupement_ouvrages_m et vue.* sont des valeurs FICTIVES d'échelle (maille de 500 m), sans source doctrinale : à vérifier. Vitesses, pentes et seuils de franchissement : ceux du GTIA (eux-mêmes fictifs ou de seconde main). Faits de terrain seulement : aucun réglage de couloir ni d'axe.";
// paramètres écrits dans un document (et affichés dans « Modèle et paramètres ») d'une zone Division
function parametresDocDiv(p){
 const r = JSON.parse(JSON.stringify(p)); for (const k of PARAMS_DEDUCTIONS) delete r[k];
 if (r._sources && r._sources.echelon_division) r._sources.echelon_division = SOURCE_ECHELON_DIV_DOC;
 return r;
}
// complète un jeu de paramètres ancien ou partiel (clés inconnues ignorées, sous-objets complétés clé par clé) ;
// echelon "DIV" : complété par DEF_TERRAIN_DIV (pas de clé fantassin) ; sinon par DEF_TERRAIN (comportement d'origine)
function withDefaultsTerrain(p, echelon){
 if (echelon === "DIV" && p && typeof p === "object") { p = Object.assign({}, p); for (const k of PARAMS_DEDUCTIONS) delete p[k]; }   // Division : valeurs de DEF_TERRAIN_DIV, non réglables
 const r = JSON.parse(JSON.stringify(echelon === "DIV" ? DEF_TERRAIN_DIV : DEF_TERRAIN));
 const fusion = (r, p) => { for (const k in p || {}) {
  if (k === "_sources" || !(k in r)) continue;
  if (r[k] && typeof r[k] === "object" && p[k] && typeof p[k] === "object") fusion(r[k], p[k]);
  else if (typeof p[k] === typeof r[k]) r[k] = p[k];
 } };
 fusion(r, p);
 // réglages des produits de l'échelon Division (analyse-division.js, lot Terrain) : gardés tels quels sur une zone Division ;
 // ils sont complétés et contrôlés par AD.parametres. Absents des défauts : une zone GTIA et la démonstration Division restent inchangées.
 if (echelon === "DIV" && p && p.division && typeof p.division === "object" && !Array.isArray(p.division)) r.division = JSON.parse(JSON.stringify(p.division));
 return r;
}
