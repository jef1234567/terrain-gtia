/* Outil Berges : calculs (aucun DOM, testé par `node tests/berges.js`).
   Où franchir une coupure humide : à gué, par pont flottant ami (PFM), par pont posé (SPRAT), par pont flottant ou bac ennemis.
   Méthode (lot 1, 04/12/2026) :
   1. les surfaces en eau (BD TOPO, polygones) sont rastérisées sur une grille de 5 m ;
   2. des points de rive sont pris tous les ~50 m ; de chacun, un rayon perpendiculaire à la rive traverse l'eau jusqu'à la rive d'en face
      → un « franchissement » (largeur du bras, deux points de rive) ; doublons et traversées trop obliques écartés ;
   3. pour chaque rive, profil du sol vers l'intérieur des terres (0 à 30 m, relief IGN RGE ALTI) et deux points dans l'eau
      → hauteur de berge au-dessus de l'eau, pente de berge (0-10 m), pente d'approche (10-30 m) ; route la plus proche (BD TOPO) ;
   4. chaque matériel de la bibliothèque compare ses seuils aux mesures → favorable / favorable avec seuils provisoires / défavorable, avec motifs.
   Ce que l'outil ne sait PAS (dit dans chaque fiche) : profondeur réelle et nature du fond, courant local, portance des rives.
   Une île coupe la traversée : chaque bras est un franchissement distinct (lot 1).
   Globale : MB (et module.exports sous Node). */
(function(racine){
"use strict";
const MB = {};

/* ---------------- bibliothèque de matériels ----------------
   Chaque seuil : {v, src} avec src = source ouverte, ou prov:true (valeur provisoire, sans source ouverte trouvée).
   Seuils possibles : largeurMax, largeurMin (m), courantMax (m/s), profMax (gués, m), hautBergeMax (m), penteBergeMax (%),
   penteApprocheMax (%), accesMax (m, distance de la rive à la route la plus proche). */
const S_PFM_EURO = "Fiche PFM, Eurosatory 2024 (doc_helped_59) : courants jusqu'à 3 m/s, berge jusqu'à 3 m sans préparation";
const S_PFM_2016 = "Plaquette CNIM PFM 2016 : pont 9+2, brèche 90 à 106 m ; portière 4+2, 40 à 56 m, MLC 70T/80W";
const S_SPRAT = "defense.gouv.fr, fiche SPRAT : coupures sèches ou humides de 3 à 24 m";
const S_PMP = "Wikipédia (en), PMP Floating Bridge : 227 m pour 60 t";
const S_PP91 = "Wikipédia (en), PMP Floating Bridge : PP-91 jusqu'à 268 m";
const P = (v) => ({v, prov:true});
const Q = (v, src) => ({v, src});

MB.BIBLIO = [
 // gués (ami ou ennemi : même physique) — aucun seuil trouvé en source ouverte : tout est provisoire
 {id:"gue-pied", camp:"gue", nom:"Gué – fantassin", type:"gue",
  s:{profMax:P(0.8), courantMax:P(1.0), hautBergeMax:P(2.0), penteBergeMax:P(100), accesMax:P(1000)}},
 {id:"gue-roue", camp:"gue", nom:"Gué – véhicule à roues (VBCI, Griffon)", type:"gue",
  s:{profMax:P(1.2), courantMax:P(1.5), hautBergeMax:P(0.6), penteBergeMax:P(40), penteApprocheMax:P(40), accesMax:P(300)}},
 {id:"gue-chen", camp:"gue", nom:"Gué – chenillé (Leclerc)", type:"gue",
  s:{profMax:P(1.0), courantMax:P(1.5), hautBergeMax:P(1.0), penteBergeMax:P(60), penteApprocheMax:P(60), accesMax:P(300)}},
 // ami
 {id:"pfm-pont", camp:"ami", nom:"PFM – pont (9+2)", type:"pont",
  s:{largeurMax:Q(106, S_PFM_2016), courantMax:Q(3.0, S_PFM_EURO), hautBergeMax:Q(3.0, S_PFM_EURO), penteBergeMax:P(30), accesMax:P(300)},
  note:"Courant : 3 m/s retenu (fiche Eurosatory) ; une plaquette CNIM plus ancienne annonce 3,5 m/s. Pente de berge admissible : non trouvée."},
 {id:"pfm-portiere", camp:"ami", nom:"PFM – portière (4+2)", type:"bac",
  s:{largeurMin:Q(40, S_PFM_2016), courantMax:Q(3.0, S_PFM_EURO), hautBergeMax:Q(3.0, S_PFM_EURO), penteBergeMax:P(30), accesMax:P(300)},
  note:"Pas de largeur maximale : la portière fait des allers-retours (débit plus faible qu'un pont)."},
 {id:"sprat", camp:"ami", nom:"SPRAT – pont posé", type:"pose",
  s:{largeurMin:Q(3, S_SPRAT), largeurMax:Q(24, S_SPRAT), hautBergeMax:P(2.0), penteBergeMax:P(20), accesMax:P(300)},
  note:"Les 24 m sont la brèche franchie : il faut en plus des appuis stables sur chaque rive (non évalués)."},
 // ennemi
 {id:"pmp", camp:"eni", nom:"PMP – pont flottant", type:"pont",
  s:{largeurMax:Q(227, S_PMP), courantMax:P(2.0), hautBergeMax:P(1.5), penteBergeMax:P(30), accesMax:P(500)}},
 {id:"pp91", camp:"eni", nom:"PP-91 – pont flottant", type:"pont",
  s:{largeurMax:Q(268, S_PP91), courantMax:P(2.0), hautBergeMax:P(1.5), penteBergeMax:P(30), accesMax:P(500)}},
 {id:"bac-eni", camp:"eni", nom:"Bac automoteur (type PMM-2M)", type:"bac",
  s:{courantMax:P(2.0), hautBergeMax:P(1.0), penteBergeMax:P(30), penteApprocheMax:P(30), accesMax:P(500)},
  note:"Aucune caractéristique trouvée en source ouverte : toutes les valeurs sont provisoires."}
];
MB.SEUILS = {
 largeurMax:{lib:"Largeur maximale", u:"m"}, largeurMin:{lib:"Largeur minimale", u:"m"},
 courantMax:{lib:"Courant maximal", u:"m/s"}, profMax:{lib:"Profondeur maximale (gué)", u:"m"},
 hautBergeMax:{lib:"Hauteur de berge maximale", u:"m"}, penteBergeMax:{lib:"Pente de berge maximale (0-10 m)", u:"%"},
 penteApprocheMax:{lib:"Pente d'approche maximale (10-30 m)", u:"%"}, accesMax:{lib:"Distance maximale à une route", u:"m"}
};
MB.A_RECONNAITRE = "À reconnaître sur place : profondeur et nature du fond, courant local, portance des rives, appuis.";

/* ---------------- géométrie locale (mètres) ---------------- */
MB.proj = (bbox) => {   // bbox = [lonMin, latMin, lonMax, latMax]
 const lat0 = (bbox[1] + bbox[3]) / 2, lon0 = bbox[0], la0 = bbox[1];
 const kx = 111320 * Math.cos(lat0 * Math.PI / 180), ky = 110540;
 return {kx, ky, w:(bbox[2] - bbox[0]) * kx, h:(bbox[3] - bbox[1]) * ky,
  xy:(lon, lat) => [(lon - lon0) * kx, (lat - la0) * ky],
  ll:(x, y) => [lon0 + x / kx, la0 + y / ky]};
};

/* coordonnées GeoJSON : remet dans l'ordre lon, lat si le service a rendu lat, lon (France : lat > 30, lon < 30) */
const ordre = c => (c[0] > 30 && c[1] < 30) ? [c[1], c[0]] : c;
MB.polygones = (features) => {   // → liste de polygones = listes d'anneaux [[lon,lat]...]
 const out = [];
 for (const f of features || []) {
  const g = f && f.geometry; if (!g) continue;
  const polys = g.type === "Polygon" ? [g.coordinates] : g.type === "MultiPolygon" ? g.coordinates : [];
  for (const p of polys) out.push(p.map(r => r.map(ordre)));
 }
 return out;
};
MB.lignes = (features) => {
 const out = [];
 for (const f of features || []) {
  const g = f && f.geometry; if (!g) continue;
  const ls = g.type === "LineString" ? [g.coordinates] : g.type === "MultiLineString" ? g.coordinates : [];
  for (const l of ls) out.push(l.map(ordre));
 }
 return out;
};
/* surfaces en eau retenues : écoulements (fleuves, rivières, canaux), pas les plans d'eau fermés */
MB.estEcoulement = (props) => {
 const n = String((props && (props.nature || props.NATURE)) || "");
 return !/gravi|mare|lac|retenue|r[ée]servoir|bassin|marais|glacier|n[ée]v[ée]|salin/i.test(n);
};

/* ---------------- masque d'eau ---------------- */
MB.masque = (bbox, polys, c = 5) => {
 const P = MB.proj(bbox), nx = Math.ceil(P.w / c), ny = Math.ceil(P.h / c);
 const m = new Uint8Array(nx * ny);
 for (const poly of polys) {
  const ed = [];
  for (const r of poly) for (let i = 0; i < r.length - 1; i++) {
   const a = P.xy(r[i][0], r[i][1]), b = P.xy(r[i + 1][0], r[i + 1][1]);
   if (a[1] !== b[1]) ed.push(a[1] < b[1] ? [a, b] : [b, a]);
  }
  if (!ed.length) continue;
  let y0 = Infinity, y1 = -Infinity;
  for (const e of ed) { y0 = Math.min(y0, e[0][1]); y1 = Math.max(y1, e[1][1]); }
  const j0 = Math.max(0, Math.floor(y0 / c)), j1 = Math.min(ny - 1, Math.ceil(y1 / c));
  for (let j = j0; j <= j1; j++) {
   const y = (j + 0.5) * c, xs = [];
   for (const e of ed) if (y >= e[0][1] && y < e[1][1]) xs.push(e[0][0] + (y - e[0][1]) * (e[1][0] - e[0][0]) / (e[1][1] - e[0][1]));
   xs.sort((p, q) => p - q);
   for (let k = 0; k + 1 < xs.length; k += 2) {
    const i0 = Math.max(0, Math.ceil(xs[k] / c - 0.5)), i1 = Math.min(nx - 1, Math.floor(xs[k + 1] / c - 0.5));
    for (let i = i0; i <= i1; i++) m[j * nx + i] = 1;
   }
  }
 }
 return {m, nx, ny, c, P, bbox};
};

/* ---------------- franchissements ---------------- */
MB.franchissements = (M, o = {}) => {
 const {m, nx, ny, c, P} = M, pas = o.pas || 50, bord = 4, rN = 4, maxL = o.largeurMax || 1500, obliqueMax = o.obliqueMax || 50;
 const eau = (i, j) => i >= 0 && j >= 0 && i < nx && j < ny && m[j * nx + i] === 1;
 const dehors = (x, y) => x < 0 || y < 0 || x >= nx * c || y >= ny * c;
 const normale = (i, j) => {   // vers l'eau
  let sx = 0, sy = 0;
  for (let dj = -rN; dj <= rN; dj++) for (let di = -rN; di <= rN; di++) {
   if (!di && !dj) continue;
   const w = eau(i + di, j + dj) ? 1 : (i + di < 0 || j + dj < 0 || i + di >= nx || j + dj >= ny) ? 0 : -1;
   sx += w * di; sy += w * dj;
  }
  const n = Math.hypot(sx, sy); return n < 3 ? null : [sx / n, sy / n];
 };
 // 1. points de rive espacés de « pas » mètres
 const choisis = [], hash = new Map(), cell = pas;
 const proche = (x, y) => { const gx = Math.floor(x / cell), gy = Math.floor(y / cell);
  for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (const p of hash.get((gx + a) + "," + (gy + b)) || []) if (Math.hypot(p[0] - x, p[1] - y) < pas) return true;
  return false; };
 for (let j = bord; j < ny - bord; j++) for (let i = bord; i < nx - bord; i++) {
  if (!eau(i, j) || (eau(i - 1, j) && eau(i + 1, j) && eau(i, j - 1) && eau(i, j + 1))) continue;
  const x = (i + 0.5) * c, y = (j + 0.5) * c;
  if (proche(x, y)) continue;
  const k = Math.floor(x / cell) + "," + Math.floor(y / cell);
  (hash.get(k) || hash.set(k, []).get(k)).push([x, y]);
  choisis.push([i, j]);
 }
 // 2. rayons à travers l'eau
 let brut = [];
 for (const [i, j] of choisis) {
  const n = normale(i, j); if (!n) continue;
  const x0 = (i + 0.5) * c, y0 = (j + 0.5) * c;
  let d = 0, x = x0, y = y0, ok = false;
  while (d < maxL) {
   d += c / 2; x = x0 + n[0] * d; y = y0 + n[1] * d;
   if (dehors(x, y)) break;
   if (!eau(Math.floor(x / c), Math.floor(y / c))) { ok = true; break; }
  }
  if (!ok) continue;
  // dernier point d'eau avant la rive d'en face
  const xe = x0 + n[0] * (d - c / 2), ye = y0 + n[1] * (d - c / 2);
  const ie = Math.floor(xe / c), je = Math.floor(ye / c);
  if (ie < bord || je < bord || ie >= nx - bord || je >= ny - bord) continue;
  const n2 = normale(ie, je);
  if (!n2) continue;
  const cosA = -(n[0] * n2[0] + n[1] * n2[1]), obl = Math.acos(Math.max(-1, Math.min(1, cosA))) * 180 / Math.PI;
  if (obl > obliqueMax) continue;
  // largeur : de bord d'eau à bord d'eau (centres de cellules + une demi-cellule de chaque côté)
  const L = Math.hypot(xe - x0, ye - y0) + c;
  if (L < (o.largeurMin || 2)) continue;
  brut.push({a:[x0, y0], b:[xe, ye], n, L, obl});
 }
 // 3. doublons : deux traversées dont les milieux sont à moins de pas/2 → la plus courte (la plus perpendiculaire)
 brut.sort((p, q) => p.L - q.L);
 const garde = [], h2 = new Map(), c2 = pas;
 for (const f of brut) {
  const mx = (f.a[0] + f.b[0]) / 2, my = (f.a[1] + f.b[1]) / 2, gx = Math.floor(mx / c2), gy = Math.floor(my / c2);
  let dbl = false;
  for (let a = -1; a <= 1 && !dbl; a++) for (let b = -1; b <= 1 && !dbl; b++) for (const g of h2.get((gx + a) + "," + (gy + b)) || [])
   if (Math.hypot(g[0] - mx, g[1] - my) < pas / 2) { dbl = true; break; }
  if (dbl) continue;
  const k = gx + "," + gy; (h2.get(k) || h2.set(k, []).get(k)).push([mx, my]);
  garde.push(f);
 }
 return garde.map((f, k) => {
  const A = P.ll(f.a[0], f.a[1]), B = P.ll(f.b[0], f.b[1]);
  return {id:"F" + (k + 1), a:A, b:B, ax:f.a, bx:f.b, n:f.n, largeur:Math.round(f.L), oblique:Math.round(f.obl)};
 });
};

/* ---------------- points de profil à demander au service d'altitude ---------------- */
MB.DIST_TERRE = [0, 2, 4, 6, 8, 10, 15, 20, 25, 30];   // m vers l'intérieur des terres, depuis le bord de l'eau
MB.DIST_EAU = [4, 8];                                  // m dans l'eau
MB.pointsProfil = (F, M) => {
 const {P, c} = M, pts = [];
 for (const f of F) {
  // rive A : la terre est à l'opposé de n ; rive B : dans le sens de n. Le bord de l'eau est à c/2 du centre de la dernière cellule d'eau.
  for (const [cote, o, s] of [["a", f.ax, -1], ["b", f.bx, 1]]) {
   const e = [o[0] + s * f.n[0] * c / 2, o[1] + s * f.n[1] * c / 2];
   for (const d of MB.DIST_TERRE) pts.push({f:f.id, cote, t:"terre", d, ll:P.ll(e[0] + s * f.n[0] * d, e[1] + s * f.n[1] * d)});
   for (const d of MB.DIST_EAU) pts.push({f:f.id, cote, t:"eau", d, ll:P.ll(e[0] - s * f.n[0] * d, e[1] - s * f.n[1] * d)});
  }
 }
 return pts;
};

/* ---------------- mesures ---------------- */
const med = a => { const b = a.filter(v => v != null && isFinite(v)).sort((p, q) => p - q); return b.length ? (b.length % 2 ? b[(b.length - 1) / 2] : (b[b.length / 2 - 1] + b[b.length / 2]) / 2) : null; };
const pente = (pr, d0, d1, zE) => {   // pente maximale (en %) entre points successifs du profil dans [d0, d1], hors partie noyée (sous zE)
 let mx = null;
 for (let k = 0; k + 1 < pr.length; k++) {
  const p = pr[k], q = pr[k + 1];
  if (p.d < d0 || q.d > d1 || p.z == null || q.z == null) continue;
  if (zE != null && Math.max(p.z, q.z) <= zE) continue;
  const pz = zE != null ? Math.max(p.z, zE) : p.z, qz = zE != null ? Math.max(q.z, zE) : q.z;
  const v = Math.abs(qz - pz) / (q.d - p.d) * 100; mx = mx == null ? v : Math.max(mx, v); continue;
 }
 return mx;
};
/* F : franchissements ; pts : points de profil avec z (null = sans donnée) ; routes : lignes [[lon,lat]...] ; M : masque */
MB.mesurer = (F, pts, routes, M) => {
 const par = new Map();
 for (const p of pts) { const k = p.f + p.cote; (par.get(k) || par.set(k, []).get(k)).push(p); }
 const idx = MB.indexRoutes(routes || [], M.P);
 for (const f of F) {
  const eau = [], rives = {};
  for (const cote of ["a", "b"]) {
   const L = par.get(f.id + cote) || [];
   const terre = L.filter(p => p.t === "terre").sort((p, q) => p.d - q.d);
   L.filter(p => p.t === "eau").forEach(p => eau.push(p.z));
   const fin = terre[terre.length - 1];
   rives[cote] = {profil:terre.map(p => ({d:p.d, z:p.z == null ? null : Math.round(p.z * 100) / 100})),
    route:fin ? idx.distance(fin.ll) : null};
  }
  f.zEau = med(eau);
  for (const cote of ["a", "b"]) { Object.assign(rives[cote], MB.pentes(rives[cote], f.zEau)); }
  for (const cote of ["a", "b"]) {
   const r = rives[cote], zs = r.profil.filter(p => p.d <= 10 && p.z != null).map(p => p.z);
   r.zBerge = zs.length ? Math.max(...zs) : null;
  }
  f.rives = rives;
  f.donnees = f.zEau != null && rives.a.zBerge != null && rives.b.zBerge != null;
 }
 return F;
};
/* pentes d'une rive pour un niveau d'eau zE (m) : la partie noyée ne compte pas */
MB.pentes = (r, zE) => ({penteBerge:pente(r.profil, 0, 10, zE), penteApproche:pente(r.profil, 10, 30, zE)});
/* index des routes (grille de 200 m) → distance au plus proche tronçon, en m (null si aucune route à moins de 2 km) */
MB.indexRoutes = (routes, P) => {
 const g = new Map(), T = 200;
 for (const l of routes) for (let i = 0; i < l.length - 1; i++) {
  const a = P.xy(l[i][0], l[i][1]), b = P.xy(l[i + 1][0], l[i + 1][1]);
  const x0 = Math.floor(Math.min(a[0], b[0]) / T), x1 = Math.floor(Math.max(a[0], b[0]) / T), y0 = Math.floor(Math.min(a[1], b[1]) / T), y1 = Math.floor(Math.max(a[1], b[1]) / T);
  for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) { const k = x + "," + y; (g.get(k) || g.set(k, []).get(k)).push([a, b]); }
 }
 const dSeg = (p, a, b) => { const vx = b[0] - a[0], vy = b[1] - a[1], L = vx * vx + vy * vy; let t = L ? ((p[0] - a[0]) * vx + (p[1] - a[1]) * vy) / L : 0; t = Math.max(0, Math.min(1, t)); return Math.hypot(p[0] - a[0] - t * vx, p[1] - a[1] - t * vy); };
 return {distance(ll){
  const p = P.xy(ll[0], ll[1]), gx = Math.floor(p[0] / T), gy = Math.floor(p[1] / T);
  let best = Infinity;
  for (let r = 0; r <= 10; r++) {
   for (let x = gx - r; x <= gx + r; x++) for (let y = gy - r; y <= gy + r; y++) {
    if (Math.max(Math.abs(x - gx), Math.abs(y - gy)) !== r) continue;
    for (const [a, b] of g.get(x + "," + y) || []) best = Math.min(best, dSeg(p, a, b));
   }
   if (best <= r * T) break;
  }
  return isFinite(best) ? Math.round(best) : null;
 }};
};

/* ---------------- eau : courant estimé ----------------
   v ≈ Q / (largeur mouillée × profondeur moyenne). Q : débit de la station Hub'Eau (m³/s). Estimation grossière, à reconnaître. */
MB.courantEstime = (Q, largeur, prof) => (Q > 0 && largeur > 0 && prof > 0) ? Math.round(Q / (largeur * prof) * 100) / 100 : null;
MB.largeurRef = (F) => { const L = F.map(f => f.largeur).sort((p, q) => p - q); return L.length ? L[Math.min(L.length - 1, Math.floor(L.length * 0.9))] : null; };

/* ---------------- verdict d'un matériel sur un franchissement ----------------
   eau = {dh : variation du niveau d'eau par rapport au relief (m, + = crue), prof : profondeur supposée (m), courant : m/s}
   → {v:"ok"|"prov"|"non"|"nd", motifs:[…], controles:[{cle, mesure, seuil, ok, prov, src}]} */
MB.verdict = (mat, f, eau) => {
 const ctl = [], s = mat.s || {};
 if (!f.donnees) return {v:"nd", motifs:["Relief indisponible sur ce site (zone sans donnée IGN ?)"], controles:ctl};
 const zE = f.zEau + (eau.dh || 0);
 const hA = Math.max(0, f.rives.a.zBerge - zE), hB = Math.max(0, f.rives.b.zBerge - zE);
 const test = (cle, mesure, ok, lib) => { const t = s[cle]; if (!t) return;
  ctl.push({cle, lib, mesure, seuil:t.v, ok:mesure == null ? null : ok(mesure, t.v), prov:!!t.prov, src:t.src || null}); };
 const fmt = (v, u) => v == null ? "?" : (Math.round(v * 10) / 10).toLocaleString("fr-FR") + " " + u;
 test("largeurMax", f.largeur, (m, v) => m <= v, "largeur " + f.largeur + " m");
 test("largeurMin", f.largeur, (m, v) => m >= v, "largeur " + f.largeur + " m");
 test("courantMax", eau.courant, (m, v) => m <= v, "courant " + fmt(eau.courant, "m/s") + " (estimé)");
 test("profMax", eau.prof, (m, v) => m <= v, "profondeur " + fmt(eau.prof, "m") + " (supposée)");
 for (let [k, r, h] of [["a", f.rives.a, hA], ["b", f.rives.b, hB]]) {
  const R = k === "a" ? "rive 1" : "rive 2", pe = r.profil ? MB.pentes(r, zE) : r;
  r = Object.assign({}, r, pe);
  test("hautBergeMax", h, (m, v) => m <= v, R + " : berge de " + fmt(h, "m"));
  test("penteBergeMax", r.penteBerge, (m, v) => m <= v, R + " : pente de berge " + fmt(r.penteBerge, "%"));
  test("penteApprocheMax", r.penteApproche, (m, v) => m <= v, R + " : approche " + fmt(r.penteApproche, "%"));
  test("accesMax", r.route, (m, v) => m <= v, R + " : route à " + (r.route == null ? "plus de 2 km" : r.route + " m"));
 }
 // une route absente (null) compte comme trop loin
 ctl.forEach(x => { if (x.cle === "accesMax" && x.mesure == null) x.ok = false; });
 const non = ctl.filter(x => x.ok === false);
 const v = non.length ? "non" : ctl.some(x => x.prov || x.ok == null) ? "prov" : "ok";
 return {v, motifs:non.map(x => x.lib + " > " + x.seuil + " " + MB.SEUILS[x.cle].u.replace("%", "%")), controles:ctl, hauteurs:[hA, hB]};
};
MB.LIB_V = {ok:"Favorable", prov:"Favorable – seuils provisoires", non:"Défavorable", nd:"Sans donnée"};
MB.COUL_V = {ok:"#2e7d32", prov:"#e6a100", non:"#c62828", nd:"#8a93a1"};

/* rive de départ : "nord" / "sud" / "est" / "ouest" → "a" ou "b" */
MB.riveDepart = (f, sens) => {
 const [ax, ay] = f.ax, [bx, by] = f.bx;
 if (sens === "nord") return ay >= by ? "a" : "b";
 if (sens === "sud") return ay < by ? "a" : "b";
 if (sens === "est") return ax >= bx ? "a" : "b";
 return ax < bx ? "a" : "b";
};

/* classement des sites pour un matériel : favorables d'abord, puis berges basses et largeur faible */
MB.classer = (F, mat, eau) => F.map(f => ({f, r:MB.verdict(mat, f, eau)}))
 .sort((p, q) => {
  const o = {ok:0, prov:1, non:2, nd:3};
  if (o[p.r.v] !== o[q.r.v]) return o[p.r.v] - o[q.r.v];
  const hp = p.r.hauteurs ? Math.max(...p.r.hauteurs) : 99, hq = q.r.hauteurs ? Math.max(...q.r.hauteurs) : 99;
  return (hp - hq) || (p.f.largeur - q.f.largeur);
 });

/* ---------------- export ---------------- */
MB.exporter = (etat) => ({
 type:"berges-gtia", version:1, date:new Date().toISOString(),
 zone:{bbox:etat.bbox, nom:etat.nom || null},
 sources:["IGN BD TOPO (surfaces hydrographiques, tronçons de route) – WFS Géoplateforme", "IGN RGE ALTI (service de calcul altimétrique, ressource ign_rge_alti_wld)", "Hub'Eau Hydrométrie (hauteur et débit temps réel)"],
 eau:etat.eau, station:etat.station || null,
 bibliotheque:MB.BIBLIO,
 franchissements:etat.F.map(f => ({id:f.id, rive1:f.a, rive2:f.b, largeur:f.largeur, oblique:f.oblique, z_eau:f.zEau,
  rives:{"1":f.rives && f.rives.a, "2":f.rives && f.rives.b},
  verdicts:Object.fromEntries(MB.BIBLIO.map(m => { const r = MB.verdict(m, f, etat.eau); return [m.id, {v:r.v, motifs:r.motifs}]; }))})),
 a_reconnaitre:MB.A_RECONNAITRE
});
MB.importer = (j) => {
 if (!j || j.type !== "berges-gtia") throw new Error("Ce fichier n'est pas un fichier Berges (type berges-gtia attendu).");
 const bbox = j.zone.bbox, P = MB.proj(bbox);
 const F = j.franchissements.map(x => {
  const ax = P.xy(x.rive1[0], x.rive1[1]), bx = P.xy(x.rive2[0], x.rive2[1]), L = Math.hypot(bx[0] - ax[0], bx[1] - ax[1]) || 1;
  return {id:x.id, a:x.rive1, b:x.rive2, ax, bx, n:[(bx[0] - ax[0]) / L, (bx[1] - ax[1]) / L], largeur:x.largeur, oblique:x.oblique, zEau:x.z_eau,
   rives:{a:x.rives["1"], b:x.rives["2"]}, donnees:x.z_eau != null && x.rives["1"] && x.rives["2"] && x.rives["1"].zBerge != null && x.rives["2"].zBerge != null};
 });
 return {bbox, nom:j.zone.nom, eau:j.eau, station:j.station, F};
};

racine.MB = MB;
if (typeof module !== "undefined" && module.exports) module.exports = MB;
})(typeof window !== "undefined" ? window : globalThis);
