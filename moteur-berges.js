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
const S_PFM_EURO = "Fiche PFM, Eurosatory 2024 (doc_helped_59) : courants jusqu'à 3 m/s ; berge jusqu'à 3 m sans préparation particulière";
const S_PFM_AR = "Army Recognition, PFM CNIM : berge de 1,80 m sans reconfiguration (3 m avec la rampe hydraulique)";
const S_PFM_2016 = "Plaquette CNIM PFM 2016 : pont 9+2, brèche 90 à 106 m (éléments de 10 m, rampes de 12,5 m)";
const S_SPRAT = "defense.gouv.fr, fiche SPRAT : coupures sèches ou humides de 3 à 24 m";
const S_SPRAT_P = "Brochure CNIM PTA (SPRAT) 2023 : inclinaison de berge ±5 % / pente ±10 %";
const S_PMP = "Wikipédia (en), PMP Floating Bridge : 227 m pour 60 t";
const S_PMP_C = "GlobalSecurity, Russia river crossing : PMP, courant 2 m/s (2,5 à 3 avec boucliers d'étrave)";
const S_PP91 = "military-review.com, PP-91 : pont 60 t jusqu'à 268 m, courant 3 m/s";
const S_FM9013 = "FM 90-13 ch. 7 et FM 3-90.12 B-19/B-20 : gués, courant < 1,5 m/s, berges < 33 % sur sol ferme";
const S_TPUB = "US Army EN5621, table 1-3 (gués) : fantassin 1 m, approche 1:1";
const S_VBCI = "Brochure VBCI (KNDS) : gué 1,20 m sans préparation";
const S_GRIF = "Wikipédia (en) VBMR Griffon, d'après Areion24 2018 : gué 1,2 m, obstacle vertical 0,5 m";
const S_LEC = "weaponsystems.net, Leclerc : gué 1,0 m sans préparation";
const S_LEC_O = "Army Recognition, Leclerc : obstacle vertical 1,1 m";
const P = (v) => ({v, prov:true});
const Q = (v, src) => ({v, src});

MB.BIBLIO = [
 // gués : la profondeur réelle n'est jamais mesurée → contrôle « à reconnaître », jamais un refus sur la profondeur supposée
 {id:"gue-pied", camp:"gue", nom:"Gué – fantassin", type:"gue",
  s:{profMax:Q(1.0, S_TPUB), courantMax:P(1.0), hautBergeMax:P(1.5), penteBergeMax:Q(100, S_TPUB), accesMax:P(1000)}},
 {id:"gue-roue", camp:"gue", nom:"Gué – véhicule à roues (VBCI, Griffon)", type:"gue",
  s:{profMax:Q(1.2, S_VBCI + " ; " + S_GRIF), courantMax:Q(1.5, S_FM9013), hautBergeMax:Q(0.5, S_GRIF), penteBergeMax:Q(33, S_FM9013), penteApprocheMax:Q(33, S_FM9013), accesMax:P(300)}},
 {id:"gue-chen", camp:"gue", nom:"Gué – chenillé (Leclerc)", type:"gue",
  s:{profMax:Q(1.0, S_LEC), courantMax:Q(1.5, S_FM9013), hautBergeMax:Q(1.1, S_LEC_O), penteBergeMax:Q(33, S_FM9013), penteApprocheMax:Q(33, S_FM9013), accesMax:P(300)}},
 // ami
 {id:"pfm-pont", camp:"ami", nom:"PFM – pont (9+2)", type:"pont",
  s:{largeurMax:Q(106, S_PFM_2016), courantMax:Q(3.0, S_PFM_EURO), hautBergeMax:Q(1.8, S_PFM_AR), penteBergeMax:P(30), accesMax:P(300)},
  note:"Longueur : environ 10·n + 16 m pour n éléments (calcul d'après la plaquette CNIM, non publié) : régler la largeur maximale selon les éléments disponibles. Berge : 1,80 m sans reconfiguration, 3 m avec rampe hydraulique. Courant : 3 m/s (Eurosatory) ; une plaquette plus ancienne annonce 3,5 m/s. Pente de berge : non trouvée (analogue IRB US : 30 %)."},
 {id:"pfm-portiere", camp:"ami", nom:"PFM – portière (4+2)", type:"bac",
  s:{courantMax:Q(3.0, S_PFM_EURO), hautBergeMax:Q(1.8, S_PFM_AR), penteBergeMax:P(30), accesMax:P(300)},
  note:"Pas de largeur limite : la portière fait des allers-retours (débit plus faible qu'un pont)."},
 {id:"sprat", camp:"ami", nom:"SPRAT – pont posé", type:"pose",
  s:{largeurMin:Q(3, S_SPRAT), largeurMax:Q(24, S_SPRAT), hautBergeMax:P(1.0), penteBergeMax:Q(10, S_SPRAT_P), accesMax:P(300)},
  note:"Les 24 m sont la brèche d'arête à arête de berge : la largeur d'eau est un minimum. Il faut des appuis stables sur chaque rive (non évalués) ; dénivelé admissible entre rives : non trouvé."},
 // ennemi
 {id:"pmp", camp:"eni", nom:"PMP – pont flottant", type:"pont",
  s:{largeurMax:Q(227, S_PMP), courantMax:Q(2.0, S_PMP_C), hautBergeMax:P(1.5), penteBergeMax:P(30), accesMax:P(500)}},
 {id:"pp91", camp:"eni", nom:"PP-91 – pont flottant", type:"pont",
  s:{largeurMax:Q(268, S_PP91), courantMax:Q(3.0, S_PP91), hautBergeMax:P(1.5), penteBergeMax:P(30), accesMax:P(500)}},
 {id:"bac-eni", camp:"eni", nom:"Bac automoteur (type PMM-2M)", type:"bac",
  s:{courantMax:P(2.0), hautBergeMax:P(1.0), penteBergeMax:P(30), penteApprocheMax:P(30), accesMax:P(500)},
  note:"Courant, berges et profondeur du PMM-2M : non trouvés en source ouverte (valeurs provisoires)."}
];
MB.SEUILS = {
 largeurMax:{lib:"Largeur maximale", u:"m"}, largeurMin:{lib:"Largeur minimale", u:"m"},
 courantMax:{lib:"Courant maximal", u:"m/s"}, profMax:{lib:"Profondeur maximale (gué)", u:"m"},
 hautBergeMax:{lib:"Hauteur de marche maximale (berge raide ≥ 33 %)", u:"m"}, penteBergeMax:{lib:"Pente de berge maximale (0-10 m)", u:"%"},
 penteApprocheMax:{lib:"Pente d'approche maximale (10-30 m)", u:"%"}, accesMax:{lib:"Distance maximale à une route", u:"m"}
};
MB.A_RECONNAITRE = "À reconnaître sur place : profondeur et nature du fond, courant local, portance des rives, appuis, levées et digues.";
MB.FACTEUR_COURANT = 1.5;   // facteur de planification du courant (FM 90-13 ch. 2)

/* ---------------- géométrie locale (mètres) ---------------- */
MB.proj = (bbox) => {   // bbox = [lonMin, latMin, lonMax, latMax]
 const lat0 = (bbox[1] + bbox[3]) / 2, lon0 = bbox[0], la0 = bbox[1];
 const kx = 111320 * Math.cos(lat0 * Math.PI / 180), ky = 110540;
 return {kx, ky, w:(bbox[2] - bbox[0]) * kx, h:(bbox[3] - bbox[1]) * ky,
  xy:(lon, lat) => [(lon - lon0) * kx, (lat - la0) * ky],
  ll:(x, y) => [lon0 + x / kx, la0 + y / ky]};
};

/* coordonnées GeoJSON : le WFS Géoplateforme rend lon, lat, z (vérifié le 04/12/2026) → on garde lon, lat */
const ordre = c => [c[0], c[1]];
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
/* surfaces en eau retenues : liste blanche des natures BD TOPO v3 d'écoulement (valeurs observées sur le WFS le 04/12/2026 :
   Ecoulement naturel, Ecoulement canalisé, Canal ; Estuaire d'après la documentation). Écartés : Retenue, Réservoir-bassin, Mare, Marais,
   Lagune, Plan d'eau de gravière… et les surfaces intermittentes (persistance). Sans attribut nature (fichier de test), la surface est gardée. */
MB.NATURES_EAU = /^(ecoulement naturel|écoulement naturel|ecoulement canalisé|écoulement canalisé|ecoulement canalise|canal|estuaire)$/i;
MB.estEcoulement = (props) => {
 const n = String((props && (props.nature || props.NATURE)) || "").trim();
 if (props && /intermittent/i.test(String(props.persistance || ""))) return false;
 return !n || MB.NATURES_EAU.test(n);
};
/* routes utiles à un véhicule : pas d'importance 6 (sentiers, escaliers, pistes cyclables, bacs piétons), pas de tronçon fictif ni hors service */
MB.estRoute = (props) => {
 const p = props || {};
 if (String(p.importance) === "6" || p.fictif === true || p.fictif === "true") return false;
 if (p.etat_de_l_objet && !/en service/i.test(p.etat_de_l_objet)) return false;
 return !/sentier|escalier|piste cyclable|bac /i.test(String(p.nature || ""));
};

/* ---------------- masque d'eau ---------------- */
MB.masque = (bbox, polys, c = 5) => {
 const P = MB.proj(bbox), nx = Math.ceil(P.w / c), ny = Math.ceil(P.h / c);
 const m = new Uint8Array(nx * ny), aretes = new Map(), TA = 100;   // arêtes de tous les polygones, grille de 100 m
 for (const poly of polys) {
  const ed = [];
  for (const r of poly) for (let i = 0; i < r.length - 1; i++) {
   const a = P.xy(r[i][0], r[i][1]), b = P.xy(r[i + 1][0], r[i + 1][1]);
   if (a[1] !== b[1]) ed.push(a[1] < b[1] ? [a, b] : [b, a]);
   const gx0 = Math.floor(Math.min(a[0], b[0]) / TA), gx1 = Math.floor(Math.max(a[0], b[0]) / TA), gy0 = Math.floor(Math.min(a[1], b[1]) / TA), gy1 = Math.floor(Math.max(a[1], b[1]) / TA);
   for (let gx = gx0; gx <= gx1; gx++) for (let gy = gy0; gy <= gy1; gy++) { const k = gx + "," + gy; (aretes.get(k) || aretes.set(k, []).get(k)).push([a, b]); }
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
 const M = {m, nx, ny, c, P, bbox, aretes, TA};
 M.ile = MB.iles(M);
 return M;
};
/* îles : terres qui ne touchent pas le bord de la zone (remplissage par segments de ligne depuis le bord : mémoire réduite) → 1 */
MB.iles = (M) => {
 const {m, nx, ny} = M, vu = new Uint8Array(nx * ny), pile = [];
 const graine = (i, j) => { const k = j * nx + i; if (!m[k] && !vu[k]) pile.push(i, j); };
 for (let i = 0; i < nx; i++) { graine(i, 0); graine(i, ny - 1); }
 for (let j = 0; j < ny; j++) { graine(0, j); graine(nx - 1, j); }
 while (pile.length) {
  const j = pile.pop(), i0 = pile.pop(); let k = j * nx + i0;
  if (m[k] || vu[k]) continue;
  let a = i0, b = i0;
  while (a > 0 && !m[k - (i0 - a) - 1] && !vu[k - (i0 - a) - 1]) a--;
  while (b < nx - 1 && !m[k + (b - i0) + 1] && !vu[k + (b - i0) + 1]) b++;
  for (let i = a; i <= b; i++) vu[j * nx + i] = 1;
  for (const jj of [j - 1, j + 1]) {
   if (jj < 0 || jj >= ny) continue;
   let dedans = false;
   for (let i = a; i <= b; i++) { const kk = jj * nx + i, libre = !m[kk] && !vu[kk];
    if (libre && !dedans) { pile.push(i, jj); dedans = true; } else if (!libre) dedans = false; }
  }
 }
 for (let k = 0; k < nx * ny; k++) vu[k] = (!m[k] && !vu[k]) ? 1 : 0;   // le tableau sert de résultat
 return vu;
};
/* ---------------- cadre orienté ----------------
   {centre:[lon,lat], L:largeur (m), H:hauteur (m), az:orientation (degrés, sens horaire ; 0 = côtés nord-sud / est-ouest)} */
MB.CADRE_MAX = {L:30000, H:15000, emprise:700e6};   // emprise : surface du rectangle nord-sud englobant (m²)
const ca = c => { const kx = 111320 * Math.cos(c.centre[1] * Math.PI / 180), ky = 110540, a = (c.az || 0) * Math.PI / 180; return {kx, ky, cs:Math.cos(a), sn:Math.sin(a)}; };
MB.coinsCadre = (c) => { const {kx, ky, cs, sn} = ca(c);
 return [[-1, -1], [1, -1], [1, 1], [-1, 1], [-1, -1]].map(([u, v]) => { const U = u * c.L / 2, V = v * c.H / 2;
  return [c.centre[0] + (U * cs + V * sn) / kx, c.centre[1] + (-U * sn + V * cs) / ky]; }); };
MB.bboxCadre = (c) => { const k = MB.coinsCadre(c); return [Math.min(...k.map(p => p[0])), Math.min(...k.map(p => p[1])), Math.max(...k.map(p => p[0])), Math.max(...k.map(p => p[1]))]; };
MB.local = (c, lon, lat) => { const {kx, ky, cs, sn} = ca(c), x = (lon - c.centre[0]) * kx, y = (lat - c.centre[1]) * ky; return [x * cs - y * sn, x * sn + y * cs]; };   // → [u, v] en m
MB.dansCadre = (c, lon, lat) => { const [u, v] = MB.local(c, lon, lat); return Math.abs(u) <= c.L / 2 && Math.abs(v) <= c.H / 2; };
MB.depuisLocal = (c, u, v) => { const {kx, ky, cs, sn} = ca(c); return [c.centre[0] + (u * cs + v * sn) / kx, c.centre[1] + (-u * sn + v * cs) / ky]; };
MB.cadreDepuisBbox = (b) => { const P = MB.proj(b); return {centre:[(b[0] + b[2]) / 2, (b[1] + b[3]) / 2], L:Math.round(P.w), H:Math.round(P.h), az:0}; };
/* contrôle de taille : null si acceptable, sinon le motif */
MB.controleCadre = (c) => {
 const g = Math.max(c.L, c.H), p = Math.min(c.L, c.H);
 if (g > MB.CADRE_MAX.L + 500 || p > MB.CADRE_MAX.H + 500) return "Cadre trop grand (" + (c.L / 1000).toFixed(1) + " × " + (c.H / 1000).toFixed(1) + " km) : 30 × 15 km au plus.";
 const P = MB.proj(MB.bboxCadre(c));
 if (P.w * P.h > MB.CADRE_MAX.emprise) return "Cadre trop incliné pour sa taille : l'emprise à télécharger fait " + Math.round(P.w * P.h / 1e6) + " km² (700 au plus). Réduire le cadre ou son orientation.";
 return null;
};

/* rive exacte : dernière intersection du rayon (x, y) + t·(ux, uy), t ∈ [0, dmax], avec une arête de polygone ; null si aucune */
MB.bordExact = (M, x, y, ux, uy, dmax) => {
 const {aretes, TA} = M, x1 = x + ux * dmax, y1 = y + uy * dmax; let best = null; const vus = new Set();
 for (let gx = Math.floor(Math.min(x, x1) / TA); gx <= Math.floor(Math.max(x, x1) / TA); gx++)
  for (let gy = Math.floor(Math.min(y, y1) / TA); gy <= Math.floor(Math.max(y, y1) / TA); gy++)
   for (const e of aretes.get(gx + "," + gy) || []) {
    if (vus.has(e)) continue; vus.add(e);
    const [a, b] = e, ex = b[0] - a[0], ey = b[1] - a[1], den = ux * ey - uy * ex;
    if (Math.abs(den) < 1e-12) continue;
    const t = ((a[0] - x) * ey - (a[1] - y) * ex) / den, s2 = ((a[0] - x) * uy - (a[1] - y) * ux) / den;
    if (t >= 0 && t <= dmax && s2 >= 0 && s2 <= 1 && (best == null || t > best)) best = t;
   }
 return best;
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
  // rive exacte : intersection du rayon avec les arêtes des polygones (sinon : demi-cellule)
  const tA = MB.bordExact(M, x0, y0, -n[0], -n[1], 1.5 * c), tB = MB.bordExact(M, xe, ye, n[0], n[1], 1.5 * c);
  const A = [x0 - n[0] * (tA == null ? c / 2 : tA), y0 - n[1] * (tA == null ? c / 2 : tA)];
  const B = [xe + n[0] * (tB == null ? c / 2 : tB), ye + n[1] * (tB == null ? c / 2 : tB)];
  const L = Math.hypot(B[0] - A[0], B[1] - A[1]);
  if (L < (o.largeurMin || 2)) continue;
  // île : la terre au-delà d'une rive ne touche pas le bord de la zone
  const ileEn = (px, py) => { const i2 = Math.floor(px / c), j2 = Math.floor(py / c); return i2 >= 0 && j2 >= 0 && i2 < nx && j2 < ny && M.ile[j2 * nx + i2] === 1; };
  const ile = {a:ileEn(A[0] - n[0] * c, A[1] - n[1] * c), b:ileEn(B[0] + n[0] * c, B[1] + n[1] * c)};
  brut.push({a:A, b:B, n, L, obl, ile});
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
  return {id:"F" + (k + 1), a:A, b:B, ax:f.a, bx:f.b, n:f.n, largeur:Math.round(f.L), oblique:Math.round(f.obl), ile:f.ile};
 });
};

/* ---------------- points de profil à demander au service d'altitude ---------------- */
MB.DIST_TERRE = [0, 2.5, 5, 7.5, 10, 15, 20, 30];   // m vers l'intérieur des terres, depuis le bord de l'eau
MB.DIST_EAU = [4, 8];                                  // m dans l'eau
MB.pointsProfil = (F, M) => {
 const {P, c} = M, pts = [];
 for (const f of F) {
  // rive A : la terre est à l'opposé de n ; rive B : dans le sens de n. Le bord de l'eau est à c/2 du centre de la dernière cellule d'eau.
  for (const [cote, e, s] of [["a", f.ax, -1], ["b", f.bx, 1]]) {   // ax, bx : bord exact de l'eau
   for (const d of MB.DIST_TERRE) pts.push({f:f.id, cote, t:"terre", d, ll:P.ll(e[0] + s * f.n[0] * d, e[1] + s * f.n[1] * d)});
   for (const d of MB.DIST_EAU) pts.push({f:f.id, cote, t:"eau", d, ll:P.ll(e[0] - s * f.n[0] * d, e[1] - s * f.n[1] * d)});
  }
 }
 return pts;
};

/* ---------------- mesures ---------------- */
const med = a => { const b = a.filter(v => v != null && isFinite(v)).sort((p, q) => p - q); return b.length ? (b.length % 2 ? b[(b.length - 1) / 2] : (b[b.length / 2 - 1] + b[b.length / 2]) / 2) : null; };
const pente = (pr, d0, d1, zE) => {   // pente maximale (en %) sur des fenêtres d'au moins 5 m dans [d0, d1] (le relief au mètre est bruité), hors partie noyée (sous zE)
 let mx = null;
 for (let k = 0; k < pr.length; k++) {
  const p = pr[k]; if (p.d < d0 || p.z == null) continue;
  const q = pr.slice(k + 1).find(x => x.d >= p.d + 5 && x.z != null); if (!q || q.d > d1) continue;
  if (zE != null && Math.max(p.z, q.z) <= zE) continue;
  const pz = zE != null ? Math.max(p.z, zE) : p.z, qz = zE != null ? Math.max(q.z, zE) : q.z;
  const v = Math.abs(qz - pz) / (q.d - p.d) * 100; mx = mx == null ? v : Math.max(mx, v);
 }
 return mx;
};
/* F : franchissements ; pts : points de profil avec z (null = sans donnée) ; routes : lignes [[lon,lat]...] ; M : masque
   Niveau d'eau : médiane des points « eau » qui ne sont pas plus hauts que le bord des rives + 0,2 m (un banc de sable ou une île
   ne relève pas l'eau), puis contrôle par les sites voisins (300 m) : écart > 0,5 m → valeur des voisins, signalée (f.zEauCorrige). */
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
   rives[cote] = {profil:terre.map(p => ({d:p.d, z:p.z == null ? null : Math.round(p.z * 100) / 100})), route:fin ? idx.distance(fin.ll) : null};
  }
  const bords = ["a", "b"].map(k => rives[k].profil[0] && rives[k].profil[0].z).filter(z => z != null);
  const plafond = bords.length ? Math.min(...bords) + 0.2 : Infinity;
  f.zEau = med(eau.filter(z => z != null && z <= plafond)) ?? med(eau);
  f.rives = rives;
 }
 // contrôle du niveau par les voisins (300 m)
 const T = 300, g = new Map(), cle = (x, y) => Math.floor(x / T) + "," + Math.floor(y / T), mil = f => [(f.ax[0] + f.bx[0]) / 2, (f.ax[1] + f.bx[1]) / 2];
 for (const f of F) if (f.zEau != null) { const [x, y] = mil(f), k = cle(x, y); (g.get(k) || g.set(k, []).get(k)).push(f); }
 const z0 = new Map(F.map(f => [f.id, f.zEau]));
 for (const f of F) {
  const [x, y] = mil(f), v = [];
  for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (const h of g.get((Math.floor(x / T) + a) + "," + (Math.floor(y / T) + b)) || [])
   if (h !== f) { const [hx, hy] = mil(h); if (Math.hypot(hx - x, hy - y) <= T) v.push(z0.get(h.id)); }
  const mv = v.length >= 3 ? med(v) : null;
  if (mv != null && (f.zEau == null || Math.abs(f.zEau - mv) > 0.5)) { f.zEauCorrige = f.zEau == null ? "sans valeur" : Math.round(f.zEau * 100) / 100; f.zEau = mv; }
 }
 for (const f of F) {
  for (const cote of ["a", "b"]) {
   const r = f.rives[cote], zs = r.profil.filter(p => p.d <= 10 && p.z != null).map(p => p.z);
   r.zBerge = zs.length ? Math.max(...zs) : null;
   Object.assign(r, MB.pentes(r, f.zEau));
  }
  f.donnees = f.zEau != null && f.rives.a.zBerge != null && f.rives.b.zBerge != null;
 }
 return F;
};
/* rive pour un niveau d'eau zE : distance où le sol sort de l'eau (dN, null = noyé sur tout le profil), hauteur de marche raide
   (dénivelé cumulé des segments ≥ pMin % à partir de dN, maximum sur 0-10 m au-delà), dénivelé 0-10 m, pentes de la partie émergée */
MB.rive = (r, zE, pMin = 33) => {
 const pr = (r.profil || []).filter(p => p.z != null);
 let dN = null;
 for (let k = 0; k < pr.length; k++) {
  if (pr[k].z > zE) { if (k === 0) dN = pr[0].d; else { const a = pr[k - 1], b = pr[k]; dN = a.d + (b.d - a.d) * (zE - a.z) / (b.z - a.z); } break; }
 }
 if (dN == null) return {dN:null, noyee:pr.length > 0, marche:null, deniv:null, penteBerge:null, penteApproche:null};
 let marche = 0, cour = 0, prev = {d:dN, z:zE};
 for (const p of pr) {
  if (p.d <= dN) continue;
  if (p.d > dN + 10) break;
  const pente = (p.z - prev.z) / (p.d - prev.d) * 100;
  if (pente >= pMin) { cour += p.z - prev.z; marche = Math.max(marche, cour); } else cour = 0;
  prev = p;
 }
 const zs = pr.filter(p => p.d >= dN && p.d <= dN + 10).map(p => p.z);
 const pe = MB.pentes({profil:pr.map(p => ({d:p.d - dN, z:p.z}))}, zE);
 return {dN, noyee:false, marche:Math.round(marche * 100) / 100, deniv:zs.length ? Math.max(0, Math.max(...zs) - zE) : 0,
  penteBerge:pe.penteBerge, penteApproche:pe.penteApproche};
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
MB.courantEstime = (Q, largeur, prof) => (Q > 0 && largeur > 0 && prof > 0) ? Math.round(Q / (largeur * prof) * MB.FACTEUR_COURANT * 100) / 100 : null;
MB.largeurRef = (F) => { const L = F.map(f => f.largeur).sort((p, q) => p - q); return L.length ? L[Math.min(L.length - 1, Math.floor(L.length * 0.9))] : null; };

/* ---------------- verdict d'un matériel sur un franchissement ----------------
   eau = {dh : variation du niveau (m, + = crue), prof : profondeur supposée (m, null = inconnue), courant : m/s (null = inconnu)}
   Crue : la rive recule jusqu'où le sol sort de l'eau (dN) ; largeur en crue = largeur + dN des deux rives ; rive noyée sur 30 m = refus.
   Gués : la profondeur supposée ne fait jamais refuser (elle n'est pas mesurée) : contrôle « à reconnaître », avec alerte si elle dépasse.
   → {v:"ok"|"prov"|"non"|"nd", motifs:[…], controles:[{cle, lib, mesure, seuil, ok, prov, src}], hauteurs:[a, b], largeur} */
MB.verdict = (mat, f, eau) => {
 const ctl = [], s = mat.s || {};
 if (!f.donnees) return {v:"nd", motifs:["Relief indisponible sur ce site (zone sans donnée IGN ?)"], controles:ctl};
 const zE = f.zEau + (eau.dh || 0), R = {a:MB.rive(f.rives.a, zE), b:MB.rive(f.rives.b, zE)};
 const fmt = (v, u) => v == null ? "?" : (Math.round(v * 10) / 10).toLocaleString("fr-FR") + " " + u;
 const test = (cle, mesure, ok, lib, force) => { const t = s[cle]; if (!t) return;
  ctl.push({cle, lib, mesure, seuil:t.v, ok:force !== undefined ? force : mesure == null ? null : ok(mesure, t.v), prov:!!t.prov, src:t.src || null}); };
 const noyee = ["a", "b"].filter(k => R[k].noyee);
 noyee.forEach(k => ctl.push({cle:"noyee", lib:(k === "a" ? "rive 1" : "rive 2") + " noyée sur plus de 30 m à ce niveau d'eau", ok:false}));
 const L = Math.round(f.largeur + (R.a.dN || 0) + (R.b.dN || 0));
 const lL = "largeur " + L + " m" + (L !== f.largeur ? " (en crue)" : "");
 test("largeurMax", L, (m, v) => m <= v, lL);
 test("largeurMin", L, (m, v) => m >= v, lL);
 test("courantMax", eau.courant, (m, v) => m <= v, "courant " + fmt(eau.courant, "m/s") + " (estimé)");
 if (s.profMax) test("profMax", eau.prof, null, "profondeur à reconnaître" + (eau.prof != null && eau.prof > s.profMax.v ? " – la profondeur supposée (" + fmt(eau.prof, "m") + ") dépasse le seuil" : ""), null);
 for (const k of ["a", "b"]) {
  if (R[k].noyee) continue;
  const n = k === "a" ? "rive 1" : "rive 2", r = Object.assign({}, R[k], {route:f.rives[k].route});
  test("hautBergeMax", r.marche, (m, v) => m <= v, n + " : marche de " + fmt(r.marche, "m") + " (dénivelé 0-10 m : " + fmt(r.deniv, "m") + ")");
  test("penteBergeMax", r.penteBerge, (m, v) => m <= v, n + " : pente de berge " + fmt(r.penteBerge, "%"));
  test("penteApprocheMax", r.penteApproche, (m, v) => m <= v, n + " : approche " + fmt(r.penteApproche, "%"));
  test("accesMax", r.route, (m, v) => m <= v, n + " : route à " + (r.route == null ? "plus de 2 km" : r.route + " m"), r.route == null ? false : undefined);
 }
 if (f.ile && (f.ile.a || f.ile.b)) ctl.push({cle:"ile", lib:"aboutit sur une île : à enchaîner avec le bras voisin", ok:null});
 if (f.zEauCorrige != null) ctl.push({cle:"zeau", lib:"niveau d'eau repris des sites voisins (valeur locale : " + f.zEauCorrige + ")", ok:null});
 const non = ctl.filter(x => x.ok === false);
 const v = non.length ? "non" : ctl.some(x => x.prov || x.ok == null) ? "prov" : "ok";
 return {v, motifs:non.map(x => x.lib + (x.seuil != null ? " > " + x.seuil + " " + MB.SEUILS[x.cle].u : "")), controles:ctl,
  hauteurs:[R.a.marche, R.b.marche], largeur:L, rives:R};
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

/* classement : favorables d'abord ; gués : sections larges d'abord (moins profondes à débit égal) ; autres : marches basses puis largeur faible */
MB.classer = (F, mat, eau) => F.map(f => ({f, r:MB.verdict(mat, f, eau)}))
 .sort((p, q) => {
  const o = {ok:0, prov:1, non:2, nd:3};
  if (o[p.r.v] !== o[q.r.v]) return o[p.r.v] - o[q.r.v];
  if (mat.type === "gue") return q.f.largeur - p.f.largeur;
  const h = r => r.hauteurs ? Math.max(...r.hauteurs.map(x => x == null ? 99 : x)) : 99;
  return (h(p.r) - h(q.r)) || (p.f.largeur - q.f.largeur);
 });

/* ---------------- export ---------------- */
MB.exporter = (etat) => ({
 type:"berges-gtia", version:1, date:new Date().toISOString(),
 zone:{bbox:etat.bbox, nom:etat.nom || null, cadre:etat.cadre || null},
 sources:["IGN BD TOPO (surfaces hydrographiques, tronçons de route) – WFS Géoplateforme", "IGN RGE ALTI (service de calcul altimétrique, ressource ign_rge_alti_wld)", "Hub'Eau Hydrométrie (hauteur et débit temps réel)"],
 eau:etat.eau, station:etat.station || null,
 bibliotheque:MB.BIBLIO,
 franchissements:etat.F.map(f => ({id:f.id, rive1:f.a, rive2:f.b, largeur:f.largeur, oblique:f.oblique, z_eau:f.zEau, ile:f.ile || null,
  rives:{"1":f.rives && f.rives.a, "2":f.rives && f.rives.b},
  verdicts:Object.fromEntries(MB.BIBLIO.map(m => { const r = MB.verdict(m, f, etat.eau); return [m.id, {v:r.v, motifs:r.motifs}]; }))})),
 a_reconnaitre:MB.A_RECONNAITRE
});
MB.importer = (j) => {
 if (!j || j.type !== "berges-gtia") throw new Error("Ce fichier n'est pas un fichier Berges (type berges-gtia attendu).");
 const bbox = j.zone && j.zone.bbox, ok4 = Array.isArray(bbox) && bbox.length === 4 && bbox.every(v => isFinite(+v));
 if (!ok4 || !Array.isArray(j.franchissements)) throw new Error("Fichier Berges incomplet (zone ou sites manquants).");
 const P = MB.proj(bbox.map(Number)), num = v => (v == null || !isFinite(+v)) ? null : +v;
 const pt = v => Array.isArray(v) && v.length >= 2 && isFinite(+v[0]) && isFinite(+v[1]) ? [+v[0], +v[1]] : null;
 const rive = r => r && Array.isArray(r.profil) ? {profil:r.profil.map(p => ({d:num(p.d), z:num(p.z)})).filter(p => p.d != null), route:num(r.route)} : null;
 const F = [];
 j.franchissements.forEach((x, k) => {
  const a = pt(x.rive1), b = pt(x.rive2); if (!a || !b) return;
  const ax = P.xy(a[0], a[1]), bx = P.xy(b[0], b[1]), L = Math.hypot(bx[0] - ax[0], bx[1] - ax[1]) || 1;
  const f = {id:/^F\d+$/.test(String(x.id)) ? String(x.id) : "F" + (k + 1), a, b, ax, bx, n:[(bx[0] - ax[0]) / L, (bx[1] - ax[1]) / L],
   largeur:num(x.largeur) ?? Math.round(L), oblique:num(x.oblique) ?? 0, zEau:num(x.z_eau), ile:{a:!!(x.ile && x.ile.a), b:!!(x.ile && x.ile.b)},
   rives:{a:rive(x.rives && x.rives["1"]), b:rive(x.rives && x.rives["2"])}};
  if (f.rives.a && f.rives.b) for (const c of ["a", "b"]) { const zs = f.rives[c].profil.filter(p => p.d <= 10 && p.z != null).map(p => p.z); f.rives[c].zBerge = zs.length ? Math.max(...zs) : null; }
  f.donnees = f.zEau != null && !!f.rives.a && !!f.rives.b && f.rives.a.zBerge != null && f.rives.b.zBerge != null;
  F.push(f);
 });
 const eau = j.eau ? {dh:num(j.eau.dh) ?? 0, prof:num(j.eau.prof), courant:num(j.eau.courant)} : null;
 return {bbox:bbox.map(Number), nom:typeof j.zone.nom === "string" ? j.zone.nom : null, eau, station:j.station && typeof j.station === "object" ? j.station : null, F,
  bibliotheque:Array.isArray(j.bibliotheque) ? j.bibliotheque : null,
  cadre:(() => { const c = j.zone.cadre; return c && Array.isArray(c.centre) && [c.centre[0], c.centre[1], c.L, c.H].every(v => isFinite(+v)) ? {centre:[+c.centre[0], +c.centre[1]], L:+c.L, H:+c.H, az:+c.az || 0} : MB.cadreDepuisBbox(bbox.map(Number)); })()};
};

racine.MB = MB;
if (typeof module !== "undefined" && module.exports) module.exports = MB;
})(typeof window !== "undefined" ? window : globalThis);
