/* Tests de bout en bout dans un vrai navigateur (Chromium via Playwright).
   Lancer :  node tests/run.js [filtre]     (voir tests/README.md)
   Chaque test ouvre les pages comme un utilisateur (clics, appuis tactiles) et vérifie le résultat. */
const fs = require("fs"), path = require("path");
const H = require("./helpers.js");
const OUT = path.join(__dirname, "out"); fs.mkdirSync(OUT, {recursive:true});
const pw = require(process.env.PLAYWRIGHT_MODULE || "playwright"), PHONE = pw.devices["Pixel 7"];
const DEMO = path.join(H.ROOT, "terrain-demo.json");
const T_MAP = {timeout:60000};
const PIXEL = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==", "base64");   // PNG 1×1

const echecs = [], tests = [];
const test = (nom, fn) => tests.push({nom, fn});
async function contexte(T, phone, opts){ const c = await T.b.newContext(Object.assign(phone ? {...PHONE} : {viewport:{width:1500, height:900}}, opts || {}));
 await c.addInitScript(() => { try { ["prepa","conduite","ennemi","implantation","radars"].forEach(k => localStorage.setItem("tuto-" + k, "1")); } catch(e){} });
 await c.route(/geopf\.fr|tile\.openstreetmap\.org/, r => r.fulfill({status:200, contentType:"image/png", body:PIXEL})); return c; }   // fond de carte neutre : plus rapide et stable
function page(ctx, T){ return ctx.newPage().then(p => { p.erreurs = []; p.on("pageerror", e => p.erreurs.push(e.message)); T.pages.push(p); return p; }); }
const prets = p => p.waitForFunction(() => typeof mapReady !== "undefined" && mapReady, null, T_MAP);
const terrainOuvert = p => p.waitForFunction(() => /Terrain «|Zone «.*chargée|Échec/.test(document.getElementById("status").textContent) && typeof G !== "undefined" && G, null, T_MAP);
const px = (p, u, v) => p.evaluate(([u, v]) => { const d = typeof RD !== "undefined" && typeof MODE !== "undefined" && MODE === "radar" ? RD : G, b = d.b, q = map.project([b.w + (b.e - b.w)*u, b.n - (b.n - b.s)*v]); return [q.x, q.y]; }, [u, v]);
const tap = (p, phone, sel) => phone ? p.tap(sel) : p.click(sel);
// outil Ennemi (ennemi.html) : fin des calculs du moteur (calcul par étapes)
const calme = async p => { await p.waitForTimeout(60); await p.waitForFunction(() => typeof calmeEnnemi === "function" && calmeEnnemi(), null, {timeout:120000}); await p.waitForTimeout(150); };
const touche = (p, phone, xy) => phone ? p.touchscreen.tap(...xy) : p.mouse.click(...xy);

/* ---------- 1. toutes les pages s'ouvrent, sans erreur, sans défilement horizontal ---------- */
for (const phone of [false, true]) test("pages : ouverture sans erreur (" + (phone ? "téléphone" : "PC") + ")", async T => {
 const ctx = await contexte(T, phone);
 for (const f of ["app", "index", "ennemi", "ennemi-prepa", "ennemi-conduite", "implantation", "radars"]) {
  const p = await page(ctx, T); await p.goto(T.base + f + ".html"); await p.waitForTimeout(1800);
  T.ok(p.erreurs.length === 0, f + " : aucune erreur de script " + p.erreurs.join(" | "));
  if (phone) T.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), f + " : pas de défilement horizontal"); }
 await ctx.close(); });

/* ---------- 2. planification (ex-« prépa mission », ennemi.html) : saisie, axes, horaires, scénarios, annulation, export / import ---------- */
test("ennemi, planification : parcours complet (PC)", async T => {
 const ctx = await contexte(T, false), p = await page(ctx, T);
 await p.goto(T.base + "ennemi.html?mode=planification"); await prets(p); await p.click("#demoBtn"); await terrainOuvert(p); await calme(p);
 await p.click('#tools button[data-t=dep]'); await p.mouse.click(...await px(p, 0.1, 0.3));
 await p.click('#tools button[data-t=obj]'); await p.mouse.click(...await px(p, 0.9, 0.7));
 await p.click('#tools button[data-t=ami]'); await p.mouse.click(...await px(p, 0.7, 0.2)); await calme(p);
 const axes = await p.evaluate(() => { const r = RP.unites[curU().id]; return r.axes.map(a => [a.genre, a.plausibilite, a.temps_min, a === r.choisi ? r.hor.jalons.length : null]); });
 T.ok(axes.length >= 2, "au moins 2 axes (" + JSON.stringify(axes) + ")"); T.ok(axes.some(a => a[1] === "forte"), "un axe de plausibilité forte");
 T.ok(axes.every(a => a[2] > 0) && axes.some(a => a[3] >= 3), "horaires et jalons présents");
 await p.evaluate(() => { const r = document.getElementById("clockR"); r.value = (+r.min + +r.max)/2 | 0; r.dispatchEvent(new Event("input")); });
 T.ok(/km du départ/.test(await p.textContent("#clockInfo")), "le curseur d'heure place la colonne");
 await p.click(".tabs button[data-tab=sai]"); await p.click("#scDup"); await calme(p); await p.selectOption("#uClasse", "fantassin"); await calme(p);
 T.ok(await p.evaluate(() => ET.planification.scenarios.length === 2 && curU().classe === "fantassin" && RP.unites[curU().id].ue.classe === "fantassin"), "scénario copié puis modifié (classe fantassin, recalculé)");
 await p.click("#undoBtn"); await calme(p); T.ok(await p.evaluate(() => curU().classe === "chenille"), "annulation");
 await p.click(".tabs button[data-tab=res]"); const [dl] = await Promise.all([p.waitForEvent("download"), p.click("#exp")]); await dl.saveAs(path.join(OUT, "planification.json"));
 const j = JSON.parse(fs.readFileSync(path.join(OUT, "planification.json"), "utf8")), s0 = j.planification.scenarios[0];
 T.ok(j.format === "ennemi-gtia" && j.version === 3 && j.planification.scenarios.length === 2 && j.resultats.axes[s0.id][s0.unites[0].id].length >= 2, "export .json complet (ennemi-gtia v3, 2 scénarios, axes joints)");
 const q = await page(ctx, T); await q.goto(T.base + "ennemi.html?zone=inexistante"); await terrainOuvert(q); await q.setInputFiles("#imp", path.join(OUT, "planification.json"));
 await q.waitForFunction(() => typeof ET !== "undefined" && ET.planification.scenarios.length === 2 && calmeEnnemi() && RP && Object.values(RP.unites).some(r => r.axes.length >= 2), null, T_MAP);
 // réimport : mêmes scénarios (id, nom, classe, départ, objectifs) que le fichier, sur son terrain, sans avertissement, axes recalculés
 const resume = sc => sc.map(s => [s.id, s.nom, s.mode_action, s.unites.map(u => [u.id, u.classe, (u.depart || []).map(x => x.toFixed(7)), (u.objectifs || []).map(o => o.map(x => x.toFixed(7)))])]);
 const ri = await q.evaluate(() => ({sc:ET.planification.scenarios, g:G.id, warn:document.getElementById("refWarn").textContent, axes:Object.values(RP.unites).map(r => r.axes.length)}));
 T.ok(JSON.stringify(resume(ri.sc)) === JSON.stringify(resume(j.planification.scenarios)), "réimport du .json : mêmes scénarios, unités, classes, départs et objectifs que le fichier");
 T.ok(ri.g === j.terrain.id && !ri.warn && ri.axes.every(n => n >= 1), "réimport du .json : sur son terrain (" + ri.g + "), sans avertissement, axes recalculés (" + ri.axes.join(", ") + ")");
 T.ok(p.erreurs.length + q.erreurs.length === 0, "aucune erreur de script " + p.erreurs.concat(q.erreurs).join(" | ")); await ctx.close(); });

/* ---------- 3. conduite (ennemi.html) : contact, zones à survoler, ennemi inconnu, export ---------- */
test("ennemi, conduite : contact, zones à survoler, export (PC)", async T => {
 const ctx = await contexte(T, false), p = await page(ctx, T);
 await p.goto(T.base + "ennemi.html?mode=conduite"); await prets(p); await p.click("#demoBtn"); await terrainOuvert(p); await calme(p);
 await p.click('#tools button[data-t=con]'); await p.mouse.click(...await px(p, 0.5, 0.45)); await p.waitForTimeout(300);
 await p.fill(".pf [data-v]", "2"); await p.fill(".pf [data-h]", "14:00"); await p.click(".pf [data-ok]"); await calme(p);
 const z = await p.evaluate(() => RC.pres.zones.map(z => [z.niveau, z.part_pct]));
 T.ok(z.length >= 3 && z.every(x => ["forte", "moyenne", "faible"].includes(x[0])), "zones à survoler avec niveau (" + z.length + ")");
 T.ok(z[0][1] >= z[z.length - 1][1], "zones classées par priorité");
 await p.evaluate(() => { const r = document.getElementById("clockR"); r.value = 40; r.dispatchEvent(new Event("input")); }); await calme(p);
 T.ok(await p.evaluate(() => UI.tx === 40 && RC.t === mins(ET.conduite.heure) + 40), "le temps écoulé élargit la carte (calcul à T+40)");
 await p.click(".tabs button[data-tab=sai]"); await p.click("#mArret"); await calme(p); T.ok(await p.evaluate(() => RC.pres.zones.length > 0 && !ET.conduite.unites[0].en_mouvement), "mode à l'arrêt");
 await p.click(".tabs button[data-tab=res]"); const [dl] = await Promise.all([p.waitForEvent("download"), p.click("#exp")]); await dl.saveAs(path.join(OUT, "conduite.json"));
 T.ok(JSON.parse(fs.readFileSync(path.join(OUT, "conduite.json"), "utf8")).resultats.zones_a_survoler.length >= 3, "export .json (zones à survoler jointes)");
 T.ok(p.erreurs.length === 0, "aucune erreur de script " + p.erreurs.join(" | ")); await ctx.close(); });

/* ---------- 4. navigation téléphone : barre du bas, feuille courte, pastilles ---------- */
test("téléphone : barre d'onglets, feuille, pastilles", async T => {
 const ctx = await contexte(T, true);
 // outil Ennemi unique : 5 onglets (Terrain, Planification, Conduite, Résultats, Affichage) ; les deux anciennes pages redirigent vers lui
 for (const [f, cles] of [["index", ["zone", "carte", "outil", "synth"]], ["ennemi", ["terr", "plan", "cond", "res", "aff"]], ["implantation", ["terr", "reg", "res", "aff"]], ["radars", ["terr", "reseau", "cherch", "res", "aff"]]]) {
  const p = await page(ctx, T); await p.goto(T.base + f + ".html"); await p.waitForTimeout(1800);
  T.ok(JSON.stringify(await p.evaluate(() => [...document.querySelectorAll("#navBar button")].map(b => b.dataset.k))) === JSON.stringify(cles), f + " : " + cles.length + " onglets");
  T.ok(await p.evaluate(() => document.body.classList.contains("sheet")), f + " : feuille ouverte au départ");
  await p.tap("#navBar button:nth-child(2)"); await p.waitForTimeout(300); T.ok(await p.evaluate(() => document.getElementById("panel").dataset.pane) === cles[1], f + " : 2e onglet");
  await p.tap("#navBar button:nth-child(2)"); await p.waitForTimeout(300); T.ok(!(await p.evaluate(() => document.body.classList.contains("sheet"))), f + " : second appui = fermeture");
  const h = await p.evaluate(() => Math.round(document.getElementById("panel").getBoundingClientRect().height)); T.ok(h === 0, f + " : panneau fermé");
  T.ok(p.erreurs.length === 0, f + " : aucune erreur de script"); }
 await ctx.close(); });

/* ---------- 5. outil terrain : outils, « Effacer », annulation ---------- */
test("outil terrain : annulation et effacement (PC)", async T => {
 const ctx = await contexte(T, false), p = await page(ctx, T);
 await p.goto(T.base + "index.html"); await p.waitForTimeout(1500); await p.setInputFiles("#imp", DEMO);
 await p.waitForFunction(() => /Zone «.*chargée/.test(document.getElementById("status").textContent), null, T_MAP); await p.waitForTimeout(1500);
 const st = () => p.evaluate(() => ({c:G.couloirs.length, o:G.obs.length, undo:UNDO.length}));
 await p.evaluate(() => document.querySelector("[data-tool=obs]").click());
 await p.mouse.click(...await px(p, 0.3, 0.3)); await p.waitForTimeout(500); await p.mouse.click(...await px(p, 0.6, 0.5)); await p.waitForTimeout(500);
 T.ok((await st()).o === 2, "2 observations"); await p.click("#undoMap"); await p.waitForTimeout(500); T.ok((await st()).o === 1, "annulation d'une observation");
 await p.evaluate(() => document.getElementById("clearObs").click()); await p.waitForTimeout(400); T.ok((await st()).o === 0, "« Effacer » vide les observations");
 await p.keyboard.press("Control+z"); await p.waitForTimeout(500); T.ok((await st()).o === 1, "Ctrl+Z annule l'effacement");
 const grille = await p.evaluate(() => [...document.querySelectorAll(".toolgrid button")].map(b => b.textContent.trim()));
 T.ok(grille.length === 7 && grille[1] === "Couloir A→B" && /Effacer/.test(grille[2]) && grille[3] === "Point d'observation" && /Effacer/.test(grille[4]) && /Qui voit/.test(grille[5]) && /Effacer/.test(grille[6]), "chaque outil est suivi de son « Effacer » (" + grille.join(" | ") + ")");
 T.ok(p.erreurs.length === 0, "aucune erreur de script"); await ctx.close(); });

/* ---------- 6. zone courante et travail conservé entre les outils ---------- */
/* ---------- rendu lissé, légende sur la carte, cours d'eau en lignes ---------- */
test("outil terrain : rendu lissé, légende sur la carte, cours d'eau (PC)", async T => {
 const ctx = await contexte(T, false), p = await page(ctx, T);
 await p.goto(T.base + "index.html"); await p.waitForTimeout(1500); await p.setInputFiles("#imp", DEMO);
 await p.waitForFunction(() => /Zone «.*chargée/.test(document.getElementById("status").textContent), null, T_MAP); await p.waitForTimeout(1500);
 const regle = (id, v) => p.evaluate(([id, v]) => { const e = document.getElementById(id); if (typeof v === "boolean") e.checked = v; else e.value = v; e.onchange({target:e}); }, [id, v]);   // réglages du panneau, quel que soit l'onglet ouvert
 const larg = id => p.evaluate(id => new Promise(r => { const i = new Image(); i.onload = () => r(i.width); i.src = map.getSource(id).url; }), id);
 const n = await p.evaluate(() => G.n);
 T.ok(await p.isChecked("#lay-liss"), "rendu lissé coché par défaut");
 T.ok(await larg("ov") === await p.evaluate(() => tailleLisse(G.n)) && await larg("ov") > n, "fond de mobilité lissé : image plus fine que la grille");
 T.ok(await p.evaluate(() => map.getPaintProperty("ov", "raster-resampling")) === "linear", "rééchantillonnage linéaire");
 T.ok(Math.abs(await p.evaluate(() => map.getPaintProperty("ov", "raster-opacity")) - 0.35) < 0.01, "opacité par défaut 35 %");
 T.ok(/Chenillé/.test(await p.textContent("#mapLeg")) && /SLOW-GO/.test(await p.textContent("#mapLeg")) && await p.isVisible("#mapLeg"), "légende visible sur la carte");
 await p.evaluate(() => document.querySelector('input[name=cls][value=fantassin]').click()); await regle("sol", "humide"); await p.waitForFunction(() => /Recalculé : sol humide/.test(document.getElementById("status").textContent), null, T_MAP); await p.waitForTimeout(300);
 { const lg = await p.textContent("#mapLeg"); T.ok(/Fantassin.* – sol humide/.test(lg), "la légende suit l'arme et l'état du sol (" + lg.slice(0, 40) + ")"); }
 await regle("sol", "sec"); await p.waitForFunction(() => /Recalculé : sol sec/.test(document.getElementById("status").textContent), null, T_MAP); await p.waitForTimeout(300); await p.evaluate(() => document.querySelector('input[name=cls][value=chenille]').click()); await p.waitForTimeout(800);
 const riv = await p.evaluate(() => !!G.rivs && G.rivs.length > 0);
 T.ok(await p.evaluate(() => map.getLayoutProperty("rivv", "visibility")) === (riv ? "visible" : "none"), "rivières en lignes si leur tracé est connu");
 // lissage fidèle : au centre de chaque maille, la classe affichée est celle de la maille (hors mailles isolées)
 const fid = await p.evaluate(() => { const n = G.n, C = tailleLisse(n), F = C/n, cl = G.cls.chenille, lab = Uint8Array.from(cl, v => v === 0 ? 0 : v === 3 ? 3 : v === 2 ? 2 : 1), up = plusFort(champsDe(lab, n, 4, true), n, C, 0, 0);
  let ok = 0; for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) if (up[Math.floor((j + 0.5)*F)*C + Math.floor((i + 0.5)*F)] === lab[j*n + i]) ok++; return ok/(n*n); });
 T.ok(fid > 0.97, "le lissage garde la classe au centre des mailles (" + Math.round(fid*1000)/10 + " %)");
 await p.screenshot({path:path.join(OUT, "terrain-lisse.png")});
 for (const m of ["qpo", "score", "arme"]) { await regle("mode", m); await p.waitForTimeout(500); }
 for (const id of ["lay-cov", "lay-vue"]) await regle(id, true); await p.waitForTimeout(800);
 await regle("lay-liss", false); await p.waitForTimeout(800);
 T.ok(await larg("ov") === n && await p.evaluate(() => map.getPaintProperty("ov", "raster-resampling")) === "nearest", "décoché : retour aux mailles");
 T.ok(await p.evaluate(() => map.getLayoutProperty("rivv", "visibility")) === "none", "décoché : cours d'eau en trame");
 await p.screenshot({path:path.join(OUT, "terrain-mailles.png")});
 await regle("lay-liss", true); await p.waitForTimeout(800);
 // grande zone : le lissage d'une grille de 500 × 500 (50 km) reste rapide
 const ms = await p.evaluate(() => { const n = 500, lab = new Uint8Array(n*n); for (let c = 0; c < n*n; c++) lab[c] = ((c % n) >> 4 ^ (c / n) >> 4) & 3; const t = performance.now(); plusFort(champsDe(lab, n, 4, true), n, tailleLisse(n), 0, 0); return performance.now() - t; });
 T.ok(ms < 3000, "lissage 50 km en " + Math.round(ms) + " ms");
 T.ok(p.erreurs.length === 0, "aucune erreur de script " + p.erreurs.join(" | "));
 await ctx.close(); });

/* ---------- MGRS seul, filtre des points de franchissement, légende sur la carte, rendu lissé au zoom fort ---------- */
test("outil terrain : MGRS seul, filtre des points, légende, zoom fort (PC)", async T => {
 const ctx = await contexte(T, false); await H.brancherRelief(ctx, H.reliefSynthetique());
 // rivière est-ouest (largeur OSM « 5-10 » : 10 m), route nord-sud avec un pont, voie ferrée avec passage à niveau
 const g = (lat, lon) => ({lat, lon}), rep = {elements:[
  {type:"way", id:1, tags:{highway:"secondary", name:"D1"}, nodes:[11, 12, 13], geometry:[g(47.23, -0.08), g(47.24, -0.08), g(47.248, -0.08)]},
  {type:"way", id:2, tags:{highway:"secondary", name:"D1", bridge:"yes"}, nodes:[13, 14], geometry:[g(47.248, -0.08), g(47.252, -0.08)]},
  {type:"way", id:3, tags:{highway:"secondary", name:"D1"}, nodes:[14, 15, 16], geometry:[g(47.252, -0.08), g(47.27, -0.08), g(47.29, -0.08)]},
  {type:"way", id:4, tags:{waterway:"river", name:"Rivière test", width:"5-10"}, nodes:[41, 42], geometry:[g(47.25, -0.125), g(47.25, -0.03)]},
  {type:"way", id:5, tags:{railway:"rail"}, nodes:[51, 15, 52], geometry:[g(47.27, -0.125), g(47.27, -0.08), g(47.27, -0.03)]},
  {type:"node", id:15, lat:47.27, lon:-0.08, tags:{railway:"level_crossing"}}]};
 await ctx.route(/dresel\.systems|overpass-api\.de|private\.coffee|kumi\.systems/, r => r.fulfill({status:200, contentType:"application/json", body:JSON.stringify(rep)}));
 const p = await page(ctx, T);
 await p.goto(T.base + "index.html"); await prets(p); await p.waitForTimeout(1500);
 await p.fill("#nom", ""); await p.selectOption("#size", {index:0}); await p.click("#go");
 await p.waitForFunction(() => /Terminé et enregistré|Échec|indisponible/.test(document.getElementById("status").textContent), null, {timeout:120000});
 T.ok(/Terminé et enregistré/.test(await p.textContent("#status")), "analyse terminée");
 await p.waitForTimeout(1500);
 // 1. MGRS seul : aucun motif de latitude / longitude décimale (ex. 47.2512, -0.0801, 47,25° N)
 const DEC = /-?\d{1,3}[.,]\d{4,}|\d{1,3}[.,]\d{2,}\s*°\s*[NSEO]/;
 const nom = await p.evaluate(() => G.nom);
 T.ok(/^Zone \d{1,2}[C-X] [A-Z]{2} \d+ \d+ – \d+ km$/.test(nom) && !DEC.test(nom), "nom de zone automatique en MGRS (" + nom + ")");
 T.ok(!DEC.test(await p.inputValue("#nom")), "champ Nom sans coordonnées décimales");
 const [cx, cy] = await px(p, 0.4, 0.4); await p.mouse.move(cx, cy); await p.mouse.move(cx + 5, cy + 5); await p.waitForTimeout(400);
 const barre = await p.textContent(".cg-coord");
 T.ok(/^\d{1,2}[C-X] [A-Z]{2} \d+ \d+/.test(barre) && !DEC.test(barre), "barre de survol : MGRS seul (" + barre.slice(0, 50) + ")");
 const fiches = await p.evaluate(() => { const t = [];
  G.feats.forEach((f, i) => { featPopup(i, {lng:f.lon, lat:f.lat}); const e = document.querySelector(".maplibregl-popup"); t.push(e ? e.textContent : ""); if (e) e.remove(); });
  G.hp.slice(0, 3).forEach((h, i) => { const ll = cellLL(h.c); hpPopup(i, {lng:ll[0], lat:ll[1]}); const e = document.querySelector(".maplibregl-popup"); t.push(e ? e.textContent : ""); if (e) e.remove(); });
  return t; });
 T.ok(fiches.length > 1 && fiches.every(t => t.length > 10 && !DEC.test(t)), "fiches de point (" + fiches.length + ") : aucune coordonnée décimale " + (fiches.find(t => DEC.test(t)) || "").slice(0, 80));
 T.ok(fiches.some(t => /\d{1,2}[C-X] [A-Z]{2} \d+ \d+/.test(t)), "fiches de point : position en MGRS");
 await p.mouse.click(cx, cy); await p.waitForTimeout(600);
 { const t = await p.evaluate(() => { const e = document.querySelector(".maplibregl-popup"); return e ? e.textContent : ""; }); T.ok(t.length > 10 && !DEC.test(t), "fiche d'une maille : aucune coordonnée décimale"); }
 await p.evaluate(() => document.querySelectorAll(".maplibregl-popup").forEach(e => e.remove()));
 // 2. filtre des points de franchissement par type
 const types = await p.evaluate(() => G.feats.map(f => f.type));
 T.ok(types.includes("pont"), "un pont détecté (" + types.join(", ") + ")");
 // lecture des symboles affichés : rendu de la carte forcé d'abord (Chromium sans écran peut le différer)
 // mise à jour des symboles asynchrone (worker, fondu) : attente bornée, une capture d'écran fait avancer le rendu de la carte
 const vis = async attente => { for (let t = 0; t < 20; t++) { await p.waitForTimeout(300); await p.screenshot();
   if (await p.evaluate(() => map.queryRenderedFeatures({layers:["feats"]}).some(f => f.properties.type === "pont")) === (attente === "avec")) break; }
  return p.evaluate(() => { return {feats:map.queryRenderedFeatures({layers:["feats"]}).map(f => f.properties.type), cuts:map.queryRenderedFeatures({layers:["cuts"]}).map(f => f.properties.type), leg:document.getElementById("mapLeg").textContent}; }); };
 await p.evaluate(() => { const f = G.feats.find(f => f.type === "pont"); map.jumpTo({center:[f.lon, f.lat], zoom:13}); }); await p.waitForTimeout(1200);
 const v0 = await vis("avec");
 T.ok(v0.feats.includes("pont") && /Pont/.test(v0.leg), "pont affiché sur la carte et dans la légende");
 await p.evaluate(() => { const c = document.querySelector('.ptt[value="pont"]'); c.checked = false; c.dispatchEvent(new Event("change")); }); await p.waitForTimeout(800);
 const v1 = await vis("sans");
 T.ok(!v1.feats.includes("pont") && !v1.cuts.includes("pont"), "« pont » masqué : plus aucun symbole de pont (" + v1.feats.join(", ") + ")");
 T.ok(v0.feats.filter(t => t !== "pont").length === v1.feats.length, "les autres types restent affichés (" + v0.feats.join(",") + " → " + v1.feats.join(",") + ")");
 T.ok(!/\bPont\b/.test(v1.leg), "« pont » masqué : retiré de la légende");
 await p.evaluate(() => document.getElementById("ptTous").click()); await p.waitForTimeout(800);
 T.ok((await vis("avec")).feats.includes("pont"), "« Tous » : pont de nouveau affiché");
 // 3. légende sur la carte : visible, libellés distincts (voie ferrée obstacle / passage)
 T.ok(await p.isVisible("#mapLeg"), "légende visible sur la carte");
 const libs = await p.evaluate(() => [...document.querySelectorAll("#mapLeg .leg > span")].map(s => s.textContent.trim()));
 T.ok(libs.includes("GO") && libs.includes("NO-GO") && libs.includes("Eau"), "légende : GO, NO-GO, Eau (" + libs.join(" | ") + ")");
 T.ok(new Set(libs).size === libs.length, "légende : aucun libellé en double");
 T.ok(libs.includes("Voie ferrée (obstacle)"), "légende : « Voie ferrée (obstacle) » pour le trait");
 if (types.includes("fer")) T.ok(libs.includes("Passage voie ferrée"), "légende : « Passage voie ferrée » pour le pictogramme");
 // 4. rendu lissé au zoom fort : vue recalculée à la résolution de l'écran, aplats sans couleur intermédiaire
 await p.evaluate(() => { const f = G.feats.find(f => f.type === "pont"); map.jumpTo({center:[f.lon, f.lat], zoom:16}); });
 await p.waitForFunction(() => map.getLayer("ovz") && map.getLayoutProperty("ovz", "visibility") === "visible" && VUEZ_ON.ov && Math.abs(VUEZ_ON.ov.z - map.getZoom()) < 0.01, null, {timeout:10000}).catch(() => {});
 const z = await p.evaluate(() => { const cv = map.getSource("ovz") && map.getSource("ovz").getCanvas(); if (!cv) return null;
  const d = cv.getContext("2d").getImageData(0, 0, cv.width, cv.height).data, ok = new Set([COL.eau, COL.no, COL.slow, COL.go].map(c => c.join(","))); let autres = 0, pleins = 0;
  for (let o = 0; o < d.length; o += 4) { if (!d[o+3]) continue; pleins++; if (!ok.has(d[o] + "," + d[o+1] + "," + d[o+2])) autres++; }
  const c = VUEZ_ON.ov, ecran = c ? map.project([c.e, c.n]).x - map.project([c.w, c.n]).x : 0;   // largeur de la partie calculée, en pixels d'écran (image à demi-résolution)
  return {w:cv.width, ecran:Math.round(ecran), ov:map.getLayoutProperty("ov", "visibility"), autres, pleins}; });
 T.ok(z && z.ov === "none" && Math.abs(z.w - z.ecran/2) <= 0.05*z.ecran + 2, "zoom 16 : fond de mobilité recalculé pour la vue (" + JSON.stringify(z) + ")");
 T.ok(z && z.pleins > 0 && z.autres === 0, "zoom 16 : uniquement les couleurs de la légende (aucun dégradé GO / NO-GO)");
 T.ok(await p.evaluate(() => map.getLayer("obsz") && map.getLayoutProperty("obsz", "visibility") === "visible" && map.getLayoutProperty("obs", "visibility") === "none"), "zoom 16 : obstacles recalculés pour la vue");
 await p.screenshot({path:path.join(OUT, "terrain-zoom16.png")});
 await p.evaluate(() => map.jumpTo({zoom:11})); await p.waitForTimeout(1200);
 T.ok(await p.evaluate(() => map.getLayoutProperty("ov", "visibility") === "visible" && map.getLayoutProperty("ovz", "visibility") === "none"), "zoom 11 : retour à l'image de la zone entière");
 await p.evaluate(() => { const e = document.getElementById("lay-liss"); e.checked = false; e.onchange(); map.jumpTo({zoom:16}); }); await p.waitForTimeout(1200);
 T.ok(await p.evaluate(() => map.getLayoutProperty("ovz", "visibility") === "none" && map.getLayoutProperty("ov", "visibility") === "visible"), "rendu lissé décoché : mailles, pas de recalcul de la vue");
 T.ok(p.erreurs.length === 0, "aucune erreur de script " + p.erreurs.join(" | "));
 await ctx.close(); });

/* ---------- téléchargement OpenStreetMap : ordre des serveurs, repli, tracé des ruisseaux ---------- */
test("outil terrain : analyse avec repli de serveur Overpass (PC)", async T => {
 const ctx = await contexte(T, false); await H.brancherRelief(ctx, H.reliefSynthetique());
 const vus = [], rep = {elements:[
  {type:"way", id:1, tags:{highway:"secondary", name:"D1"}, nodes:[11, 12, 13], geometry:[{lat:47.23, lon:-0.13}, {lat:47.26, lon:-0.077}, {lat:47.29, lon:-0.02}]},
  {type:"way", id:2, tags:{waterway:"stream"}, nodes:[21, 22, 23], geometry:[{lat:47.28, lon:-0.12}, {lat:47.27, lon:-0.09}, {lat:47.275, lon:-0.05}]},
  {type:"way", id:3, tags:{waterway:"river", name:"Rivière test"}, nodes:[31, 32], geometry:[{lat:47.24, lon:-0.12}, {lat:47.245, lon:-0.03}]}]};
 await ctx.route(/dresel\.systems/, r => { vus.push("europe"); r.fulfill({status:502, body:"Bad Gateway"}); });
 await ctx.route(/overpass-api\.de/, r => { vus.push("principal"); r.fulfill({status:200, contentType:"application/json", body:JSON.stringify(rep)}); });
 await ctx.route(/private\.coffee|kumi\.systems|mail\.ru/, r => { vus.push("autre"); r.abort(); });
 const p = await page(ctx, T);
 await p.goto(T.base + "index.html"); await prets(p); await p.waitForTimeout(1500);
 await p.fill("#nom", "Essai repli"); await p.selectOption("#size", {index:0}); await p.click("#go");
 await p.waitForFunction(() => /Terminé et enregistré|Échec|indisponible/.test(document.getElementById("status").textContent), null, {timeout:120000});
 const st = await p.textContent("#status");
 T.ok(/Terminé et enregistré/.test(st), "analyse terminée malgré la panne du premier serveur (" + st.slice(0, 60) + ")");
 T.ok(vus[0] === "europe" && vus[1] === "principal" && !vus.includes("autre"), "serveur Europe d'abord, puis le principal (" + vus.join(", ") + ")");
 T.ok(await p.evaluate(() => OVERPASS.every(v => !/mail\.ru/.test(v.u))), "pas de serveur russe dans la liste");
 T.ok(await p.evaluate(() => G.rus && G.rus.length === 1 && G.rivs.length === 1), "tracés conservés : 1 ruisseau, 1 rivière");
 T.ok(await p.evaluate(() => map.getLayoutProperty("rusv", "visibility") === "visible" && map.getSource("eauv")._data.features.length >= 2), "ruisseau et rivière dessinés en lignes");
 T.ok(await p.evaluate(() => !OVERPASS[0].zone({s:31, n:31.5, w:34.5, e:35}) && OVERPASS[0].zone({s:40.7, n:41.2, w:14, e:14.6})), "serveur Europe écarté hors d'Europe, gardé pour Naples");
 T.ok(p.erreurs.length === 0, "aucune erreur de script " + p.erreurs.join(" | "));
 await ctx.close(); });

/* ---------- saisie sur un tronçon de cours d'eau, seuils réglables, export / rechargement ---------- */
test("outil terrain : saisie sur un cours d'eau, seuils de franchissement (PC)", async T => {
 const ctx = await contexte(T, false, {acceptDownloads:true}); await H.brancherRelief(ctx, H.reliefSynthetique());
 const kx = 111320*Math.cos(47.26*Math.PI/180), ky = 110574, L0 = -0.077, B0 = 47.245, q = (dx, dy) => ({lon:L0 + dx/kx, lat:B0 + dy/ky});
 const rep = {elements:[
  {type:"way", id:3, tags:{waterway:"river", name:"Rivière test", width:"10"}, nodes:[31, 32], geometry:[q(-9000, 0), q(9000, 0)]},   // largeur OSM 10 m, profondeur absente
  {type:"way", id:5, tags:{waterway:"river", name:"Rivière large"}, nodes:[51, 52], geometry:[q(-9000, -5000), q(9000, -5000)]},
  {type:"way", id:6, tags:{natural:"water", water:"river"}, nodes:[], geometry:[q(-9000, -5030), q(9000, -5030), q(9000, -4970), q(-9000, -4970), q(-9000, -5030)]}]};   // dessinée en surface : 60 m
 await ctx.route(/dresel\.systems|overpass-api\.de/, r => r.fulfill({status:200, contentType:"application/json", body:JSON.stringify(rep)}));
 const p = await page(ctx, T);
 await p.goto(T.base + "index.html"); await prets(p); await p.waitForTimeout(1200);
 await p.fill("#nom", "Essai cours d'eau"); await p.selectOption("#size", "20"); await p.click("#go");
 await p.waitForFunction(() => /Terminé et enregistré|Échec|indisponible/.test(document.getElementById("status").textContent), null, {timeout:180000});
 T.ok(/Terminé et enregistré/.test(await p.textContent("#status")), "analyse terminée");
 const riv = await p.evaluate(() => G.rivs.map(r => ({id:r.id, w:r.w, wm:r.wm})));
 T.ok(riv.length === 2 && riv[0].id === "eau:w3" && riv[1].wm >= 60 && riv[1].wm <= 62, "tronçons identifiés, largeur mesurée sur la surface (" + JSON.stringify(riv) + ")");
 const ver = k => p.evaluate(k => verdictEau(G.rivs[0], k).ok, k);
 const clic = async (lon, lat) => { await p.evaluate(([lon, lat]) => map.jumpTo({center:[lon, lat], zoom:15}), [lon, lat]); await p.waitForTimeout(1500);
  const xy = await p.evaluate(([lon, lat]) => { const r = map.getCanvas().getBoundingClientRect(), pt = map.project([lon, lat]); return [r.left + pt.x, r.top + pt.y]; }, [lon, lat]); await p.mouse.click(...xy); await p.waitForTimeout(500); };
 // fiche du tronçon : valeurs et leur origine, verdict par classe
 await clic(L0 + 3000/kx, B0);
 let fiche = await p.textContent(".ficheEau").catch(() => "");
 T.ok(/Rivière « Rivière test »/.test(fiche) && /voie OSM 3/.test(fiche), "la fiche du tronçon s'ouvre au toucher du cours d'eau");
 T.ok(/largeur 10 m \(étiquette OSM\)/.test(fiche) && /profondeur inconnue \(bloquant par prudence/.test(fiche), "origine des valeurs : étiquette OSM, inconnue bloquante");
 T.ok(/Chenillé|chenillé/.test(fiche) && /NO-GO/.test(fiche) && !/toutes armes/i.test(fiche), "verdict par classe nommée, NO-GO");
 T.ok(!/\b\d{1,3}\.\d{3,}\s*[,;]\s*-?\d{1,3}\.\d{3,}/.test(fiche) && !/eau:@/.test(fiche), "aucune coordonnée décimale dans la fiche (MGRS)");
 T.ok(!(await ver("chenille")), "avant saisie : chenillé NO-GO");
 await p.fill(".ficheEau [data-p]", "abc"); await p.click(".ficheEau [data-ok]"); await p.waitForTimeout(300);
 T.ok(/Saisie refusée/.test(await p.textContent(".ficheEau [data-err]")), "saisie invalide refusée avec un message");
 await p.fill(".ficheEau [data-p]", "0,6"); await p.fill(".ficheEau [data-s]", "reco génie");
 fs.mkdirSync("/tmp/saisie", {recursive:true}); await p.screenshot({path:"/tmp/saisie/fiche-saisie.png"});
 await p.click(".ficheEau [data-ok]");
 await p.waitForFunction(() => /profondeur 0,6 m/.test(document.getElementById("status").textContent), null, T_MAP); await p.waitForTimeout(500);
 T.ok(await ver("chenille") && !(await ver("logistique")), "après saisie de 0,6 m : chenillé passe à gué, logistique NO-GO");
 T.ok(await p.evaluate(() => G.saisiesEau.length === 1 && G.saisiesEau[0].troncon === "eau:w3" && JSON.stringify(map.getFilter("rivsais")).includes("[0]")), "saisie rattachée au tronçon, surlignée");
 await clic(L0 + 3000/kx, B0); fiche = await p.textContent(".ficheEau");
 T.ok(/profondeur 0,6 m \(saisie\)/.test(fiche) && /reco génie/.test(fiche) && /passe à gué/.test(fiche), "fiche : profondeur « saisie », verdict changé");
 await p.screenshot({path:"/tmp/saisie/fiche-apres-saisie.png"});
 await p.keyboard.press("Escape");
 // tronçon dessiné en surface : largeur mesurée
 await clic(L0 + 3000/kx, B0 - 5000/ky); fiche = await p.textContent(".ficheEau").catch(() => "");
 T.ok(/mesurée sur le tracé OSM/.test(fiche), "rivière en surface : largeur « mesurée sur le tracé »");
 await p.keyboard.press("Escape");
 // annuler / rétablir
 await p.click("#undoMap"); await p.waitForTimeout(1500); T.ok(!(await ver("chenille")) && await p.evaluate(() => G.saisiesEau.length === 0), "Annuler : saisie retirée, chenillé NO-GO");
 await p.click("#redoMap"); await p.waitForTimeout(1500); T.ok(await ver("chenille") && await p.evaluate(() => G.saisiesEau.length === 1), "Rétablir : saisie revenue");
 // seuils réglables : profondeur max du chenillé à 0,5 m → NO-GO sur ce tronçon renseigné
 await p.click(".ptabs button[data-k=outil]");
 const champ = '#seuilsEau input[data-k=chenille][data-f=eau_profondeur_max_m]';
 T.ok(await p.inputValue(champ) === "1", "tableau des seuils : chenillé profondeur max 1 m");
 T.ok(/Valeurs fictives, à valider/.test(await p.textContent("#panel")), "mention « valeurs fictives, à valider »");
 await p.fill(champ, "-2"); await p.press(champ, "Tab"); await p.waitForTimeout(300);
 T.ok(/refusée/.test(await p.textContent("#status")) && await p.evaluate(() => P.chenille.eau_profondeur_max_m === 1), "valeur négative refusée, rien n'est appliqué");
 await p.fill(champ, "0,5"); await p.press(champ, "Tab");
 await p.waitForFunction(() => /Accessibilité recalculée/.test(document.getElementById("status").textContent), null, T_MAP); await p.waitForTimeout(500);
 T.ok(!(await ver("chenille")) && await p.evaluate(() => JSON.parse(document.getElementById("params").value).chenille.eau_profondeur_max_m === 0.5), "profondeur max chenillé 0,5 m : verdict NO-GO, JSON des paramètres synchronisé");
 await p.fill(champ, "1"); await p.press(champ, "Tab"); await p.waitForFunction(() => P.chenille.eau_profondeur_max_m === 1 && /Accessibilité recalculée/.test(document.getElementById("status").textContent), null, T_MAP); await p.waitForTimeout(500);
 T.ok(await ver("chenille"), "retour à 1 m : chenillé passe de nouveau");
 await p.fill('#seuilsEau input[data-k=roue][data-f=eau_profondeur_max_m]', "0,7"); await p.press('#seuilsEau input[data-k=roue][data-f=eau_profondeur_max_m]', "Tab");
 await p.waitForFunction(() => P.roue.eau_profondeur_max_m === 0.7, null, T_MAP); await p.waitForTimeout(800);
 // export puis rechargement dans un navigateur vierge
 await p.click(".ptabs button[data-k=zone]");
 const [dl] = await Promise.all([p.waitForEvent("download"), p.click("#exp")]); const fic = path.join(OUT, "terrain-saisie.json"); await dl.saveAs(fic);
 const j = JSON.parse(fs.readFileSync(fic, "utf8"));
 T.ok(j.saisies_eau && j.saisies_eau.length === 1 && j.saisies_eau[0].troncon === "eau:w3" && j.saisies_eau[0].profondeur_m === 0.6 && j.saisies_eau[0].source === "reco génie", "export : champ saisies_eau");
 T.ok(j.parametres.roue.eau_profondeur_max_m === 0.7 && j.faits.cours_eau[1].wm >= 60, "export : seuil modifié et largeur mesurée");
 const ctx2 = await contexte(T, false), p2 = await page(ctx2, T); await p2.goto(T.base + "index.html"); await prets(p2); await p2.waitForTimeout(800);
 await p2.setInputFiles("#imp", fic); await p2.waitForFunction(() => /Zone «.*chargée/.test(document.getElementById("status").textContent), null, T_MAP); await p2.waitForTimeout(800);
 T.ok(await p2.evaluate(() => G.saisiesEau.length === 1 && G.saisiesEau[0].i === 0 && verdictEau(G.rivs[0], "chenille").ok && !verdictEau(G.rivs[0], "logistique").ok), "rechargement : saisie conservée, même verdict");
 T.ok(await p2.evaluate(() => P.roue.eau_profondeur_max_m === 0.7) && await p2.inputValue('#seuilsEau input[data-k=roue][data-f=eau_profondeur_max_m]') === "0,7", "rechargement : seuil modifié conservé et affiché");
 // hors ligne, zone chargée : la saisie fonctionne (aucun appel réseau nécessaire)
 await ctx2.setOffline(true);
 await p2.evaluate(() => saisirEau(0, null, 1.2, "renseignement")); await p2.waitForFunction(() => /profondeur 1,2 m/.test(document.getElementById("status").textContent), null, T_MAP);
 T.ok(await p2.evaluate(() => !verdictEau(G.rivs[0], "chenille").ok), "hors ligne : nouvelle saisie (1,2 m) appliquée, chenillé NO-GO");
 await p2.waitForTimeout(800); await p2.reload().catch(() => {}); await ctx2.setOffline(false);
 T.ok(p.erreurs.length + p2.erreurs.length === 0, "aucune erreur de script " + p.erreurs.concat(p2.erreurs).join(" | "));
 await ctx2.close(); await ctx.close(); });

test("zone courante, travail conservé, reprise de la planification en conduite", async T => {
 const ctx = await contexte(T, true); let p = await page(ctx, T);
 await p.goto(T.base + "index.html"); await p.waitForTimeout(1500); await p.setInputFiles("#imp", DEMO);
 await p.waitForFunction(() => /Zone «.*chargée/.test(document.getElementById("status").textContent), null, T_MAP); await p.waitForTimeout(2500);
 const zid = await p.evaluate(() => localStorage.getItem("terrain-gtia-zone-courante")); T.ok(!!zid && zid === await p.evaluate(() => G.id), "la zone courante est mémorisée"); await p.close();
 p = await page(ctx, T); await p.goto(T.base + "ennemi.html?mode=planification"); await terrainOuvert(p); T.ok(await p.evaluate(zid => G.id === zid, zid), "l'outil Ennemi ouvre seul la zone courante");
 await prets(p); await calme(p); await p.tap('#tools button[data-t=dep]'); await p.touchscreen.tap(...await px(p, 0.15, 0.4));
 await p.tap('#tools button[data-t=obj]'); await p.touchscreen.tap(...await px(p, 0.85, 0.7)); await calme(p); await p.waitForTimeout(900); await p.close();
 p = await page(ctx, T); await p.goto(T.base + "ennemi.html?mode=planification"); await terrainOuvert(p); await calme(p);
 T.ok(await p.evaluate(() => !!curU().depart && curU().objectifs.length === 1 && RP.unites[curU().id].axes.length >= 2), "la planification retrouve son travail (et ses axes)"); await p.close();
 p = await page(ctx, T); await p.goto(T.base + "ennemi.html?mode=conduite"); await terrainOuvert(p); await calme(p);
 T.ok(await p.evaluate(() => MODE === "conduite" && !document.getElementById("cAddCon").disabled && /Scénario 1/.test(document.getElementById("cRef").textContent)), "la conduite propose l'unité planifiée comme ennemi connu");
 await p.evaluate(() => document.getElementById("cAddCon").click()); await calme(p);
 T.ok(await p.evaluate(() => ET.conduite.unites.length === 1 && !!ET.conduite.unites[0].scenario_ref && UI.repere === ET.planification.scenarios[0].id), "planification reprise sans fichier (ennemi connu, scénario repère)"); await p.close();
 p = await page(ctx, T); await p.goto(T.base + "index.html"); await p.waitForTimeout(6000);
 T.ok(await p.evaluate(() => typeof G !== "undefined" && !!G), "l'outil terrain rouvre la zone courante");
 const q = await page(ctx, T); await q.goto(T.base + "ennemi.html?zone=abc"); await terrainOuvert(q);
 T.ok(await q.evaluate(zid => G.id === zid && !/Échec/.test(document.getElementById("status").textContent), zid), "ennemi.html : zone demandée absente → ouvre la zone courante");
 T.ok(q.erreurs.length === 0, "ennemi.html : aucune erreur de script " + q.erreurs.join(" | "));
 await ctx.close(); });

/* ---------- 6a. les deux anciennes pages redirigent vers l'outil unique, avec le mode ---------- */
test("anciennes pages ennemi-prepa / ennemi-conduite : redirection avec ?mode=", async T => {
 const ctx = await contexte(T, false), p = await page(ctx, T);
 for (const [f, m] of [["ennemi-prepa", "planification"], ["ennemi-conduite", "conduite"]]) {
  await p.goto(T.base + f + ".html?zone=z1#x"); await p.waitForURL(/\/ennemi\.html/); await prets(p);
  const u = new URL(p.url());
  T.ok(u.searchParams.get("mode") === m && u.searchParams.get("zone") === "z1" && u.hash === "#x", f + ".html → ennemi.html?mode=" + m + " (zone et ancre gardées)");
  T.ok(await p.evaluate(m => document.body.dataset.mode === m, m), f + " : outil ouvert en mode " + m); }
 T.ok(p.erreurs.length === 0, "aucune erreur de script " + p.erreurs.join(" | ")); await ctx.close(); });

/* ---------- 6b. outil Ennemi unique (étape 0) : squelette, bascule de mode, terrain par étapes ---------- */
for (const phone of [false, true]) test("ennemi : squelette, modes, terrain de démonstration par étapes (" + (phone ? "téléphone" : "PC") + ")", async T => {
 const ctx = await contexte(T, phone), p = await page(ctx, T);
 await p.goto(T.base + "ennemi.html"); await prets(p);
 T.ok(await p.evaluate(() => typeof ME === "object" && typeof RE === "object" && typeof CE === "object" && DOCTRINE.version === 1 && D.source === DOCTRINE.source), "scripts chargés : doctrine, moteur ennemi, rendu ennemi, commun ennemi");
 T.ok(await p.evaluate(() => document.body.dataset.mode === "planification" && document.querySelector("#modeSeg [data-m=planification]").classList.contains("on")), "mode Planification par défaut");
 await p.evaluate(() => { window.__etapes = []; new MutationObserver(() => { const t = document.getElementById("status").textContent; if (/%/.test(t)) __etapes.push(t); }).observe(document.getElementById("status"), {childList:true, characterData:true, subtree:true}); });
 if (phone) await p.evaluate(() => document.getElementById("demoBtn").click()); else await p.click("#demoBtn");
 await terrainOuvert(p);
 T.ok(await p.evaluate(() => /Terrain «/.test(document.getElementById("status").textContent) && /empreinte e[0-9a-f]{8}/.test(document.getElementById("status").textContent)), "terrain de démonstration ouvert, empreinte affichée");
 T.ok(await p.evaluate(() => __etapes.length >= 2), "progression affichée pendant le calcul (" + await p.evaluate(() => __etapes.length) + " messages)");
 T.ok(await p.evaluate(() => G.rivs.some(r => r.id === "eau:w900100") && G.feats.length === 8 && !!map.getSource("en-axes") && !!map.getSource("frame")), "terrain v3 de démonstration (ru, 8 ouvrages) et couches de l'outil créées");
 if (phone) { await p.tap("#navBar button[data-k=cond]"); await p.waitForTimeout(300); } else await p.click("#modeSeg [data-m=conduite]");
 T.ok(await p.evaluate(() => document.body.dataset.mode === "conduite" && /mode=conduite/.test(location.search)), "bascule en mode Conduite (adresse mise à jour)");
 await p.reload(); await prets(p); T.ok(await p.evaluate(() => document.body.dataset.mode === "conduite"), "le mode est gardé au rechargement");
 if (phone) T.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), "pas de défilement horizontal");
 T.ok(p.erreurs.length === 0, "aucune erreur de script " + p.erreurs.join(" | ")); await ctx.close(); });

/* ---------- 7. terrain visible par défaut ; bascule du fond IGN vers OSM (outil Ennemi, deux modes) ---------- */
test("terrain visible et bascule IGN vers OSM", async T => {
 const ctx = await T.b.newContext({viewport:{width:1500, height:900}}); await ctx.addInitScript(() => { try { ["prepa","conduite","ennemi"].forEach(k => localStorage.setItem("tuto-" + k, "1")); } catch(e){} }); await ctx.route(/geopf\.fr/, r => r.abort());
 for (const m of ["planification", "conduite"]) { const p = await page(ctx, T); await p.goto(T.base + "ennemi.html?mode=" + m); await prets(p); await p.waitForTimeout(500);
  await p.evaluate(() => document.getElementById("demoBtn").click()); await terrainOuvert(p); await p.waitForTimeout(3000);   // le 2e onglet peut avoir déjà repris le terrain : clic direct
  T.ok(await p.evaluate(() => map.getLayoutProperty("roads", "visibility") === "visible"), m + " : routes visibles par défaut");
  T.ok(await p.evaluate(() => document.getElementById("base").value) === "osm", m + " : fond IGN indisponible → OSM");
  T.ok(!(await p.evaluate(() => RE.couchesVisibles(map).includes("en-terrain"))), m + " : mobilité du terrain masquée au départ");
  await p.click("#terBtn"); await p.waitForTimeout(400);
  T.ok(await p.evaluate(() => RE.couchesVisibles(map).includes("en-terrain") && (map.getLayoutProperty("en-terrain", "visibility") === "visible" || map.getLayoutProperty("en-terrain-z", "visibility") === "visible") && document.getElementById("terBtn").classList.contains("on")), m + " : bouton Terrain (couche de mobilité du rendu Ennemi)");
  T.ok(p.erreurs.length === 0, m + " : aucune erreur de script " + p.erreurs.join(" | ")); }
 await ctx.close(); });

/* ---------- 8. radars (radars.html) : grande zone, réseau mixte, recherche, plan, bibliothèque, reprise ---------- */
// point de la zone en coordonnées de la PAGE (la carte est décalée par le panneau de commande : map.project est relatif à son conteneur)
const pxZ = (p, u, v) => p.evaluate(([u, v]) => { const b = Z.b, q = map.project([b.w + (b.e - b.w)*u, b.n - (b.n - b.s)*v]), r = map.getContainer().getBoundingClientRect(); return [q.x + r.left, q.y + r.top]; }, [u, v]);
const calmeR = async p => { await p.waitForTimeout(80); await p.waitForFunction(() => typeof calmeRadars === "function" && calmeRadars() && (!Z || !postes().length || RESEAU), null, {timeout:150000}); await p.waitForTimeout(150); };
test("radars : grande zone, réseau mixte, recherche, plan à 2, bibliothèque, reprise (PC)", async T => {
 const ctx = await contexte(T, false); await H.brancherRelief(ctx, H.reliefSynthetique({lon0:0.0, lat0:47.26}));
 let p = await page(ctx, T); await p.goto(T.base + "radars.html"); await prets(p); await p.waitForTimeout(500);
 // modes : Ami, Ennemi (lot 2) et Contre-batterie (lot 3) actifs
 const modes = await p.evaluate(() => [...document.querySelectorAll("#modeSeg button")].map(b => [b.dataset.m, b.disabled, b.textContent]));
 T.ok(JSON.stringify(modes.map(m => [m[0], m[1]])) === JSON.stringify([["ami", false], ["ennemi", false], ["cb", false]]) && !modes.some(m => /à venir/.test(m[2])), "modes : Ami, Ennemi et Contre-batterie actifs");
 await p.check("input[name=zm][value=grande]"); await p.waitForTimeout(300);
 T.ok(/chargez le relief/i.test(await p.textContent("#masque")), "grande zone : le bandeau des masques demande le relief");
 await p.click("#rdLoad"); await p.waitForFunction(() => /Relief chargé|Échec/.test(document.getElementById("status").textContent), null, {timeout:90000}); await calmeR(p);
 T.ok(await p.evaluate(() => !!RD && RD.n === 200 && Z && Z.kind === "grande" && Z.H === Z.el && !Z.couv), "relief chargé (200 × 200), grille « grande zone » sans forêts ni bâti");
 T.ok(/relief seul/.test(await p.textContent("#masque")) && /relief seul/.test(await p.textContent("#legend")), "masques utilisés affichés (panneau et légende) : relief seul");
 // réseau mixte : MURIN au pied de la colline, Giraffe 1X en plaine ; cible drone bas
 await p.selectOption("#cibleSel", "drone50"); await p.selectOption("#poseSel", "murin");
 await p.mouse.click(...await pxZ(p, 0.45, 0.5)); await p.keyboard.press("Escape");
 await p.selectOption("#poseSel", "giraffe1x"); await p.mouse.click(...await pxZ(p, 0.15, 0.2)); await p.keyboard.press("Escape"); await calmeR(p);
 const r1 = await p.evaluate(() => ({n:postes().length, types:postes().map(r => r.type), vu:RESEAU.vuKm2, info:RESEAU.info.map(x => [x.f.id, Math.round(x.vuKm2), !!x.s && x.s.connue]), tr:RESEAU.trousKm2, nt:RESEAU.trous.liste.length}));
 T.ok(r1.n === 2 && r1.types.join() === "murin,giraffe1x" && r1.info.every(x => x[1] > 0), "réseau mixte : 2 radars de types différents, chacun voit (" + JSON.stringify(r1.info) + ")");
 T.ok(r1.vu > Math.max(...r1.info.map(x => x[1])) && r1.vu <= r1.info.reduce((a, x) => a + x[1], 0) + 1, "couverture cumulée entre le meilleur radar et la somme (" + Math.round(r1.vu) + " km²)");
 await p.click(".tabs button[data-tab=res]"); const res = await p.textContent("#resBody");
 T.ok(/portée inconnue pour cette cible : portée maximale utilisée/.test(res), "portée inconnue pour la cible signalée (optimiste)");
 T.ok(/Trous du réseau/.test(res) && r1.nt >= 1 && r1.tr > 0, "trous du réseau : surface et liste (" + Math.round(r1.tr) + " km², " + r1.nt + ")");
 // plancher : couche chiffrée en mètres
 await p.click("#couSeg [data-c=plancher]"); await p.waitForTimeout(400);
 const lg = await p.textContent("#legend"); T.ok(/Plancher de détection/.test(lg) && /≤ 10/.test(lg) && /1 000–3 000|1000–3000/.test(lg.replace(/ /g, " ")) && await p.evaluate(() => map.getLayoutProperty("floor", "visibility") === "visible" && map.getLayoutProperty("vu", "visibility") === "none"), "plancher de détection : légende chiffrée en mètres, couche affichée seule");
 T.ok(await p.evaluate(() => { const c = gCell(Z, postes()[0].ll[0], postes()[0].ll[1]); return RESEAU.plancher[c] === 0; }), "plancher nul au pied du radar");
 await p.screenshot({path:path.join(OUT, "radars-plancher.png")}); await p.click("#couSeg [data-c=vu]");
 // contre-batterie : COBRA (secteur de 90° vers l'est), cible obus ; le MURIN ne voit pas les obus
 await p.click(".tabs button[data-tab=reseau]"); await p.selectOption("#cibleSel", "obus"); await p.selectOption("#poseSel", "cobra"); await p.mouse.click(...await pxZ(p, 0.3, 0.7)); await p.waitForTimeout(300);
 await p.fill(".pf [data-k=orient_deg]", "90"); await p.dispatchEvent(".pf [data-k=orient_deg]", "change"); await p.keyboard.press("Escape"); await calmeR(p);
 const cb = await p.evaluate(() => { const x = RESEAU.info.find(i => i.f.id === "cobra"), c0 = gCell(Z, x.r.ll[0], x.r.ll[1]), n = Z.n, pl = CACHE.get(JSON.stringify([x.s, "cobra"]));
  return {murin:!RESEAU.info.find(i => i.f.id === "murin").s, sec:x.s.secteur_deg, or:x.s.orient_deg, est:pl[c0 + 20], ouest:pl[c0 - 20]}; });
 T.ok(cb.murin && cb.sec === 90 && cb.or === 90 && cb.est !== Infinity && cb.ouest === Infinity, "COBRA : secteur de 90° orienté à l'est (ouest hors secteur) ; le MURIN ne voit pas les obus");
 await p.click("#undoBtn"); await calmeR(p); T.ok(await p.evaluate(() => postes()[2] && postes()[2].orient_deg === 0), "annuler : retour à l'orientation précédente");
 await p.keyboard.press("Control+z"); await calmeR(p); T.ok(await p.evaluate(() => postes().length === 2), "Ctrl+Z : radar retiré");
 // recherche : MURIN, piéton... cible drone bas, 2 radars en complément
 await p.selectOption("#cibleSel", "drone50"); await calmeR(p);
 await p.click(".tabs button[data-tab=cherch]"); await p.selectOption("#rchType", "murin"); await p.selectOption("#rchNb", "2"); await p.click("#rchBtn");
 await p.waitForFunction(() => /Recherche terminée|arrêtée|Erreur/.test(document.getElementById("status").textContent), null, {timeout:150000}); await calmeR(p);
 const rc = await p.evaluate(() => ({tops:RCH.tops.map(t => [t.gainKm2, t.totKm2, t.z, t.pct]), plan:RCH.plan.map(x => [x.gainKm2, x.cumKm2]), compl:RCH.complement, vue:ST.vue, aj:RESEAU.ajoutKm2}));
 T.ok(rc.tops.length >= 3 && rc.tops.every((t, i) => !i || t[0] <= rc.tops[i - 1][0]), "emplacements classés par surface nouvelle (" + rc.tops.length + ")");
 T.ok(rc.compl && rc.tops[0][0] <= rc.tops[0][1] && rc.tops[0][3] > 0 && rc.tops[0][3] <= 100.5, "en complément du réseau : surface nouvelle ≤ surface vue, part plausible");
 T.ok(rc.plan.length === 2 && rc.plan[1][1] > rc.plan[0][1], "plan à 2 radars : le 2e ajoute de la surface");
 T.ok(rc.vue === "top:0" && rc.aj > 0 && await p.evaluate(() => map.getLayoutProperty("heat", "visibility") === "visible"), "l'emplacement proposé est montré : surface ajoutée en vert, carte de chaleur");
 await p.screenshot({path:path.join(OUT, "radars-recherche.png")});
 const v0 = await p.evaluate(() => RESEAU.vuKm2);
 await p.click("[data-add='0']"); await calmeR(p);
 T.ok(await p.evaluate(v0 => postes().length === 3 && RESEAU.vuKm2 > v0, v0), "« Ajouter au réseau » pose le radar proposé, la couverture augmente");
 // « Tester ici »
 await p.click(".tabs button[data-tab=reseau]"); await p.selectOption("#poseSel", "murin"); await p.click("#tools [data-t=test]"); await p.mouse.click(...await pxZ(p, 0.6, 0.35)); await calmeR(p); await p.keyboard.press("Escape");
 await p.click(".tabs button[data-tab=res]"); await p.waitForTimeout(300);
 T.ok(await p.evaluate(() => ST.vue === "test" && !!ST.test && document.querySelectorAll("#resBody table.hor tr").length === 6), "« Tester ici » : tableau des 5 cibles du MURIN");
 // bibliothèque : sources, valeur modifiée (fiabilité « saisie »), JSON invalide refusé
 await p.click("#gear"); await p.waitForTimeout(300);
 const bib = await p.evaluate(() => ({liens:[...document.querySelectorAll("#bibFiches a")].map(a => a.href), txt:document.getElementById("bibFiches").textContent}));
 T.ok(bib.liens.some(h => /defense\.gouv\.fr/.test(h)) && /MURIN/.test(bib.txt) && /GM400/.test(bib.txt) && /PAS un radar de niveau GTIA/.test(bib.txt), "bibliothèque : fiches amies avec sources (defense.gouv.fr), GM400α signalé hors niveau GTIA");
 await p.click("#bibFiltre [data-f=ennemi]"); T.ok(/Zoopark/.test(await p.textContent("#bibFiches")) && /Fara/.test(await p.textContent("#bibFiches")), "bibliothèque : radars ennemis (Fara, Zoopark…)");
 await p.click("#bibFiltre [data-f=ami]");
 const vAvant = await p.evaluate(() => RESEAU.info[0].vuKm2);
 await p.fill('#bibFiches input[data-f=murin][data-k=portee_max_km]', "8"); await p.dispatchEvent('#bibFiches input[data-f=murin][data-k=portee_max_km]', "change"); await calmeR(p);
 T.ok(await p.evaluate(vA => fiche("murin").portee_max_km.fiab === "saisie" && fiche("murin").portee_max_km.v === 8 && RESEAU.info[0].vuKm2 < vA && /radars-gtia-bib/.test(Object.keys(localStorage).join()), vAvant), "valeur modifiée : marquée « saisie », recalcul, bibliothèque enregistrée");
 await p.fill("#bibJson", "{ pas du json"); await p.click("#bibApply"); T.ok(/JSON illisible/.test(await p.textContent("#bibErr")), "JSON illisible refusé");
 await p.click("#drawerClose");
 await p.waitForTimeout(800); await p.close();
 // reprise : relief, réseau, recherche, bibliothèque retrouvés
 p = await page(ctx, T); await p.goto(T.base + "radars.html"); await p.waitForFunction(() => typeof Z !== "undefined" && Z && Z.kind === "grande" && postes().length === 3, null, T_MAP); await calmeR(p);
 T.ok(await p.evaluate(() => !!RD.el && RCH && RCH.tops.length >= 3 && fiche("murin").portee_max_km.v === 8 && RESEAU.vuKm2 > 0), "reprise : relief, réseau de 3 radars, recherche et bibliothèque retrouvés");
 T.ok(/\d{2}[A-Z] [A-Z]{2} \d{5} \d{5}/.test(await p.evaluate(() => listeTexte())), "liste copiable en MGRS");
 T.ok(p.erreurs.length === 0, "aucune erreur de script " + p.erreurs.join(" | ")); await ctx.close(); });

/* ---------- 8b. radars sur la zone de l'outil terrain (forêts et bâti), téléphone ---------- */
test("radars : zone terrain, forêts et bâti, téléphone", async T => {
 const ctx = await contexte(T, true), p = await page(ctx, T); await p.goto(T.base + "radars.html"); await prets(p); await p.waitForTimeout(500);
 T.ok(await p.evaluate(() => document.body.classList.contains("sheet") && document.getElementById("panel").dataset.pane === "terr"), "feuille « Zone » ouverte au départ");
 await p.tap("#demoBtn"); await p.waitForFunction(() => typeof Z !== "undefined" && Z && Z.kind === "terrain", null, T_MAP); await calmeR(p);
 const m = await p.textContent("#masque"); T.ok(/forêts \(15 m\)/.test(m) && /bâti \(8 m\)/.test(m) && /maille 100 m/.test(m), "masques : relief + forêts + bâti à hauteur forfaitaire, maille fine (" + m.slice(0, 60) + ")");
 // les forêts réduisent ce que voit un radar, par rapport au relief seul
 const f = await p.evaluate(() => { let c0 = -1; for (let c = 0; c < Z.n*Z.n && c0 < 0; c++) if (Z.ok(c) && (c % Z.n) > 40 && ((c/Z.n) | 0) > 40) c0 = c;
  const s = MR.site(fiche("murin"), {}, "pieton", c0), a = MR.balayage(Z, s, {k:4/3, couvert:true}), b = MR.balayage(Object.assign({}, Z, {H:Z.el, couv:null}), s, {k:4/3});
  let va = 0, vb = 0, nf = 0; for (let c = 0; c < Z.n*Z.n; c++) { if (a[c] <= 1.8) va++; if (b[c] <= 1.8) vb++; if (Z.couv[c] > 0) nf++; } return {va, vb, nf}; });
 T.ok(f.nf > 0 && f.va < f.vb, "forêts et bâti masquent : " + f.va + " mailles vues contre " + f.vb + " en relief seul");
 // poser un radar au toucher (outil « Poser » par défaut), feuille fermée
 await p.tap("#navBar button[data-k=reseau]"); await p.waitForTimeout(300); await p.selectOption("#cibleSel", "pieton"); await p.tap("#poseBtn"); await p.waitForTimeout(300);
 T.ok(!(await p.evaluate(() => document.body.classList.contains("sheet"))), "« Poser sur la carte » ferme la feuille");
 const xy = await pxZ(p, 0.5, 0.45); await p.touchscreen.tap(...xy); await p.waitForTimeout(400); await p.evaluate(() => closePopup()); await calmeR(p);
 const r = await p.evaluate(() => ({n:postes().length, vu:RESEAU && RESEAU.vuKm2, pct:RESEAU && RESEAU.info[0].pct}));
 T.ok(r.n === 1 && r.vu > 0 && r.pct > 0 && r.pct <= 100, "radar posé au toucher, couverture calculée (" + Math.round(r.vu) + " km², " + Math.round(r.pct) + " % de sa portée)");
 // « Infos » : couvert et plancher au point touché
 await p.tap("#tools [data-t=info]"); await p.touchscreen.tap(...await pxZ(p, 0.3, 0.3)); await p.waitForTimeout(400);
 const info = await p.evaluate(() => document.querySelector(".maplibregl-popup-content").textContent);
 T.ok(/Plancher de détection/.test(info) && /(forêt|bâti|terrain découvert)/.test(info) && /\d{2}[A-Z] [A-Z]{2}/.test(info), "« Infos » : couvert, plancher, MGRS");
 await p.evaluate(() => closePopup());
 await p.tap("#navBar button[data-k=res]"); await p.waitForTimeout(300);
 T.ok(/Couverture du réseau/.test(await p.textContent("#resBody")) && await p.evaluate(() => document.getElementById("panel").dataset.pane === "res"), "onglet Résultats sur téléphone");
 T.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), "pas de défilement horizontal");
 await p.tap("#navBar button[data-k=res]"); await p.waitForTimeout(300); await p.screenshot({path:path.join(OUT, "radars-telephone.png")});
 T.ok(p.erreurs.length === 0, "aucune erreur de script " + p.erreurs.join(" | ")); await ctx.close(); });

/* ---------- 8c. radars, mode Ennemi (lot 2) : grande zone, radars repérés / supposés, incertitude, défilement, itinéraires (PC) ---------- */
const itinPret = async p => { await p.waitForTimeout(80); await p.waitForFunction(() => calmeRadars() && RESEAU && (!itinAB().A || !itinAB().B || ITIN), null, {timeout:150000}); await p.waitForTimeout(150); };
test("radars, mode Ennemi : défilement et itinéraires défilés, grande zone (PC)", async T => {
 const ctx = await contexte(T, false); await H.brancherRelief(ctx, H.reliefSynthetique({lon0:0.0, lat0:47.26}));
 let p = await page(ctx, T); await p.goto(T.base + "radars.html"); await prets(p); await p.waitForTimeout(500);
 await p.check("input[name=zm][value=grande]"); await p.selectOption("#rdTaille", "100"); await p.click("#rdLoad");
 await p.waitForFunction(() => /Relief chargé|Échec/.test(document.getElementById("status").textContent), null, {timeout:90000}); await calmeR(p);
 // un radar ami reste dans le mode Ami
 await p.selectOption("#poseSel", "murin"); await p.mouse.click(...await pxZ(p, 0.2, 0.2)); await p.keyboard.press("Escape"); await calmeR(p);
 await p.click("#modeSeg [data-m=ennemi]"); await p.waitForTimeout(300); await calmeR(p);
 const ui = await p.evaluate(() => ({mode:MODE, n:postes().length, outils:[...document.querySelectorAll("#tools button")].map(b => b.dataset.t), opts:[...document.querySelectorAll("#poseSel option")].map(o => o.value), onglet:document.querySelector(".tabs button[data-tab=cherch]").textContent, h:document.getElementById("hCible").textContent}));
 T.ok(ui.mode === "ennemi" && ui.n === 0 && ui.outils.join() === "poser,A,B,info" && ui.opts.includes("kredom1") && !ui.opts.includes("murin") && ui.onglet === "2. Itinéraire" && /cacher/.test(ui.h), "mode Ennemi : radars à part, outils Départ A / Arrivée B, types ennemis seuls, onglet « 2. Itinéraire » (" + JSON.stringify(ui) + ")");
 // E1 Kredo-M1 repéré au nord de la colline ; E2 Fara supposé, position à 3 km près
 await p.selectOption("#cibleSel", "vehicule"); await p.selectOption("#poseSel", "kredom1"); await p.mouse.click(...await pxZ(p, 0.55, 0.15)); await p.keyboard.press("Escape");
 await p.selectOption("#poseSel", "fara"); await p.selectOption("#ennStatut", "suppose"); await p.fill("#ennIncert", "3000"); await p.dispatchEvent("#ennIncert", "change");
 await p.mouse.click(...await pxZ(p, 0.25, 0.6)); await p.waitForTimeout(300);
 await p.fill(".pf [data-k=orient_deg]", "90"); await p.dispatchEvent(".pf [data-k=orient_deg]", "change"); await p.evaluate(() => closePopup()); await calmeR(p);
 const e1 = await p.evaluate(() => ({noms:postes().map(r => nomRadar(r)), st:postes().map(r => r.statut + ":" + r.incert_m), def:RESEAU.def, inc:RESEAU.info.map(x => x.inc), vu:RESEAU.info.map(x => Math.round(x.vuKm2)), trous:RESEAU.trous.liste.length, cercle:map.getSource("ringP")._data.features.length}));
 T.ok(e1.noms.join() === "E1,E2?" && e1.st.join() === "repere:0,suppose:3000" && e1.inc.join() === "0,3000" && e1.cercle === 1, "radars ennemis : E1 repéré, E2? supposé à 3 km près (cercle d'incertitude dessiné)");
 T.ok(e1.def.defileKm2 > 0 && e1.def.vuKm2 > 0 && Math.abs(e1.def.vuKm2 + e1.def.defileKm2 + e1.def.horsKm2 - e1.def.zoneKm2) < 1 && e1.trous >= 1, "zones de défilement : vu " + Math.round(e1.def.vuKm2) + ", défilé " + Math.round(e1.def.defileKm2) + ", hors de portée " + Math.round(e1.def.horsKm2) + " km²");
 const env = await p.evaluate(() => { const x = RESEAU.info[1], c = gCell(Z, x.r.ll[0], x.r.ll[1]), s = MR.site(x.f, x.r, "vehicule", c), pl = MR.boucher(MR.balayage(Z, s, optsCalc()), Z.n); let a = 0, b = 0; for (let k = 0; k < pl.length; k++) { if (pl[k] <= 2.5) a++; if (x.pl[k] <= 2.5) b++; } return [a, b]; });
 T.ok(env[1] > env[0], "incertitude de position : enveloppe pessimiste plus large que depuis le centre (" + env[1] + " mailles contre " + env[0] + ")");
 await p.click(".tabs button[data-tab=res]"); const r0 = await p.textContent("#resBody");
 T.ok(/Zones de défilement/.test(r0) && /défilé derrière les masques/.test(r0) && /Plus grandes zones défilées/.test(r0) && /on y passe sans être vu jusqu'à/.test(r0) && /supposé, position à 3 000 m près/.test(r0.replace(/[\u00a0\u202f]/g, " ")), "résultats : surfaces, liste des zones défilées avec plancher, statut et incertitude");
 await p.click("#resBody .card[data-trou]"); await p.waitForTimeout(300); T.ok(await p.evaluate(() => ST.trou != null), "zone défilée cliquable"); await p.evaluate(() => fitData()); await p.waitForTimeout(300);
 // radars supposés non comptés
 await p.click(".tabs button[data-tab=reseau]"); const vu0 = e1.def.vuKm2; await p.uncheck("#ennSupp"); await calmeR(p);
 T.ok(await p.evaluate(v => RESEAU.def.vuKm2 < v && RESEAU.info[1].ignore && /non compté/.test(document.getElementById("liste").textContent), vu0), "radars supposés exclus : moins de surface vue, « non compté »");
 await p.check("#ennSupp"); await calmeR(p);
 // itinéraires : A à l'ouest, B à l'est, de part et d'autre de la portée de E1 (Kredo-M1, véhicule 16 km)
 await p.click(".tabs button[data-tab=cherch]"); T.ok(/SIMPLIFIÉE/.test(await p.textContent("#itMob")) && await p.locator("#itMob input[data-ma=roue][data-mk=kmh]").count() === 1, "grande zone : mobilité simplifiée signalée, valeurs modifiables");
 await p.selectOption("#itArme", "roue"); await p.click("#posA"); await p.mouse.click(...await pxZ(p, 0.3, 0.2));
 T.ok(await p.evaluate(() => tool === "B"), "après A, l'outil passe à « Arrivée B »");
 await p.mouse.click(...await pxZ(p, 0.8, 0.2)); await itinPret(p);
 T.ok(await p.evaluate(() => tool === "info"), "après B, retour à l'outil « Infos »");
 const it = await p.evaluate(() => ({m:ITIN.manque, s:ITIN.simplifie, r:[ITIN.rapide.longueur_km, ITIN.rapide.temps_min, ITIN.rapide.vu_km, ITIN.rapide.troncons.length], d:[ITIN.defile.longueur_km, ITIN.defile.temps_min, ITIN.defile.vu_km], pen:ITIN.penalite, lignes:map.getSource("itin")._data.features.length, vis:map.getLayoutProperty("itin", "visibility")}));
 T.ok(!it.m && it.s && it.pen === 20 && it.r[0] > 10 && it.lignes >= 1 && it.vis === "visible", "itinéraires calculés (mobilité simplifiée), tracés sur la carte (" + JSON.stringify(it) + ")");
 T.ok(it.r[2] > 0 && it.d[2] < it.r[2] && it.d[1] >= it.r[1] - 1e-9 && it.r[3] >= 1, "le plus défilé : moins vu, pas plus rapide (" + it.d[2].toFixed(1) + " km vus contre " + it.r[2].toFixed(1) + ")");
 await p.click(".tabs button[data-tab=res]"); const r1 = await p.textContent("#resBody");
 T.ok(/Le plus (rapide|défilé)/.test(r1) && /Sous vue radar/.test(r1) && /mobilité SIMPLIFIÉE/.test(r1) && (it.r[3] === 0 || /Tronçon vu 1 : de \d{2}[A-Z] [A-Z]{2} \d{5} \d{5} à/.test(r1)), "résultats : longueur, durée, temps sous vue, tronçons exposés en MGRS");
 await p.screenshot({path:path.join(OUT, "radars-ennemi-pc.png")});
 // pénalité nulle : chemins identiques
 await p.click(".tabs button[data-tab=cherch]"); await p.fill("#itPen", "0"); await p.dispatchEvent("#itPen", "change"); await itinPret(p);
 T.ok(await p.evaluate(() => ITIN.penalite === 1 && ITIN.identiques && /même chemin que le plus rapide/.test(document.getElementById("resBody").textContent)), "pénalité nulle (× 1) : le plus défilé est le plus rapide");
 await p.fill("#itPen", "5"); await p.dispatchEvent("#itPen", "change"); await itinPret(p);
 // arme et cible qui ne vont pas ensemble
 await p.selectOption("#itArme", "fantassin"); await itinPret(p);
 T.ok(await p.evaluate(() => ITIN.arme === "fantassin" && /ne correspond pas à l'arme/.test(document.getElementById("resBody").textContent)), "fantassin avec la cible « véhicule » : avertissement");
 // annuler le déplacement de B (Ctrl+Z)
 const B0 = await p.evaluate(() => itinAB().B.slice()); await p.click("#tools [data-t=B]"); await p.mouse.click(...await pxZ(p, 0.75, 0.6)); await itinPret(p);
 await p.keyboard.press("Control+z"); await itinPret(p);
 T.ok(await p.evaluate(b => JSON.stringify(itinAB().B) === JSON.stringify(b), B0), "Ctrl+Z : arrivée B remise à sa place");
 T.ok(/Itinéraires \(Fantassin/.test(await p.evaluate(() => listeTexte())) && /tronçon vu 1|Le plus rapide = le plus défilé|sous vue radar 0/.test(await p.evaluate(() => listeTexte())), "liste copiable : radars ennemis, zones défilées, itinéraires");
 await p.waitForTimeout(800); await p.close();
 // reprise : mode, radars ennemis, A et B, itinéraires recalculés ; le mode Ami garde son radar
 p = await page(ctx, T); await p.goto(T.base + "radars.html"); await p.waitForFunction(() => typeof Z !== "undefined" && Z && Z.kind === "grande" && MODE === "ennemi" && postes().length === 2, null, T_MAP); await itinPret(p);
 T.ok(await p.evaluate(() => !!ITIN && !ITIN.manque && itinAB().A && D.ennemi.arme === "fantassin" && postes()[1].incert_m === 3000), "reprise : mode Ennemi, radars, incertitude, A et B, itinéraires recalculés");
 await p.waitForFunction(() => mapReady, null, T_MAP); T.ok(await p.evaluate(() => map.getSource("itin")._data.features.length >= 1 && map.getLayoutProperty("itin", "visibility") === "visible"), "reprise : itinéraires redessinés");
 await p.click("#modeSeg [data-m=ami]"); await calmeR(p);
 await p.waitForFunction(() => mapReady, null, T_MAP); const am = await p.evaluate(() => [MODE, postes().map(r => r.type).join(), map.getLayoutProperty("itin", "visibility")]);
 T.ok(am[0] === "ami" && am[1] === "murin" && am[2] === "none", "retour au mode Ami : son réseau, itinéraires masqués (" + am.join(" ; ") + ")");
 T.ok(p.erreurs.length === 0, "aucune erreur de script " + p.erreurs.join(" | ")); await ctx.close(); });

/* ---------- 8d. radars, mode Ennemi sur la zone terrain (mobilité du moteur terrain), téléphone ---------- */
test("radars, mode Ennemi : itinéraire défilé sur la zone terrain, téléphone", async T => {
 const ctx = await contexte(T, true), p = await page(ctx, T); await p.goto(T.base + "radars.html"); await prets(p); await p.waitForTimeout(500);
 await p.tap("#demoBtn"); await p.waitForFunction(() => typeof Z !== "undefined" && Z && Z.kind === "terrain", null, T_MAP); await calmeR(p);
 await p.tap("#modeSeg [data-m=ennemi]"); await p.waitForTimeout(300);
 T.ok(await p.evaluate(() => MODE === "ennemi" && /Itinéraire/.test(document.querySelector("#navBar button[data-k=cherch]").textContent)), "téléphone : mode Ennemi, onglet « Itinéraire » dans la barre du bas");
 await p.tap("#navBar button[data-k=reseau]"); await p.waitForTimeout(300); await p.selectOption("#cibleSel", "vehicule"); await p.selectOption("#poseSel", "kredom1"); await p.tap("#poseBtn"); await p.waitForTimeout(300);
 await p.touchscreen.tap(...await pxZ(p, 0.305, 0.305)); await p.waitForTimeout(400); await p.evaluate(() => closePopup()); await calmeR(p);
 T.ok(await p.evaluate(() => postes().length === 1 && RESEAU.def && RESEAU.def.vuKm2 > 0), "radar ennemi posé au toucher, vue calculée");
 await p.tap("#navBar button[data-k=cherch]"); await p.waitForTimeout(300);
 T.ok(/outil terrain/.test(await p.textContent("#itMob")) && /aucune/.test(await p.textContent("#itMob")), "zone terrain : mobilité de l'outil terrain, coupures de la zone listées");
 await p.selectOption("#itArme", "roue"); await p.tap("#posA"); await p.waitForTimeout(300);
 T.ok(!(await p.evaluate(() => document.body.classList.contains("sheet"))), "« Poser le départ A » ferme la feuille");
 await p.touchscreen.tap(...await pxZ(p, 0.205, 0.505)); await p.waitForTimeout(300); await p.touchscreen.tap(...await pxZ(p, 0.855, 0.505)); await itinPret(p);
 const it = await p.evaluate(() => ({m:ITIN.manque, s:ITIN.simplifie, k:ITIN.kind, ponts:ITIN.rapide.ouvrages.map(o => o.nom), r:[ITIN.rapide.temps_min, ITIN.rapide.vu_min], d:[ITIN.defile.temps_min, ITIN.defile.vu_min]}));
 T.ok(!it.m && !it.s && it.k === "terrain" && it.ponts.length >= 1, "itinéraires sur la mobilité du moteur terrain (roue), ouvrages franchis : " + it.ponts.join(", "));
 T.ok(it.r[1] > 0 && it.d[1] < it.r[1] && it.d[0] >= it.r[0] - 1e-9, "le plus défilé moins vu (" + it.d[1].toFixed(1) + " min contre " + it.r[1].toFixed(1) + "), plus long (" + it.d[0].toFixed(1) + " min contre " + it.r[0].toFixed(1) + ")");
 await p.screenshot({path:path.join(OUT, "radars-ennemi-telephone-carte.png")});
 await p.tap("#navBar button[data-k=res]"); await p.waitForTimeout(300);
 const r = await p.textContent("#resBody");
 T.ok(/Zones de défilement/.test(r) && /Le plus défilé/.test(r) && /Tronçon vu 1 : de \d{2}[A-Z] [A-Z]{2} \d{5} \d{5}/.test(r) && /coupures d'ouvrages de la zone prises en compte/.test(r), "résultats sur téléphone : zones, itinéraires, tronçons en MGRS, coupures");
 T.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), "pas de défilement horizontal");
 await p.screenshot({path:path.join(OUT, "radars-ennemi-telephone.png")});
 await p.tap("#resBody .tr[data-tr]"); await p.waitForTimeout(500); T.ok(await p.evaluate(() => !!ST.itin), "tronçon vu cliquable");
 T.ok(p.erreurs.length === 0, "aucune erreur de script " + p.erreurs.join(" | ")); await ctx.close(); });

/* ---------- 8e. radars, mode Contre-batterie (lot 3) : grande zone, deux points de vue, export puis import dans un navigateur vierge (PC) ---------- */
const cbPret = async p => { await p.waitForTimeout(80); await p.waitForFunction(() => calmeRadars() && (!Z || MODE !== "cb" || (CBR && CBR.vue === vueCB())), null, {timeout:150000}); await p.waitForTimeout(150); };
const canon = o => JSON.stringify(o, (k, v) => v && typeof v === "object" && !Array.isArray(v) ? Object.keys(v).sort().reduce((r, x) => (r[x] = v[x], r), {}) : v);
test("radars, mode Contre-batterie : positions de tir repérables, export et import (PC)", async T => {
 const ctx = await contexte(T, false, {acceptDownloads:true}); await H.brancherRelief(ctx, H.reliefSynthetique({lon0:0.0, lat0:47.26}));
 let p = await page(ctx, T); await p.goto(T.base + "radars.html"); await prets(p); await p.waitForTimeout(500);
 await p.check("input[name=zm][value=grande]"); await p.selectOption("#rdTaille", "100"); await p.click("#rdLoad");
 await p.waitForFunction(() => /Relief chargé|Échec/.test(document.getElementById("status").textContent), null, {timeout:90000}); await calmeR(p);
 // un radar dans chacun des autres modes (pour l'export des trois modes)
 await p.selectOption("#poseSel", "murin"); await p.mouse.click(...await pxZ(p, 0.2, 0.8)); await p.keyboard.press("Escape"); await calmeR(p);
 await p.click("#modeSeg [data-m=ennemi]"); await calmeR(p); await p.selectOption("#poseSel", "fara"); await p.mouse.click(...await pxZ(p, 0.8, 0.8)); await p.keyboard.press("Escape"); await calmeR(p);
 // mode Contre-batterie, point de vue « radars ennemis → nos tirs »
 await p.click("#modeSeg [data-m=cb]"); await cbPret(p);
 const ui = await p.evaluate(() => ({mode:MODE, vue:vueCB(), n:postes().length, outils:[...document.querySelectorAll("#tools button")].map(b => b.dataset.t), opts:[...document.querySelectorAll("#poseSel option")].map(o => o.value),
  onglet:document.querySelector(".tabs button[data-tab=cherch]").textContent, cible:getComputedStyle(document.getElementById("boxCible")).display, enn:getComputedStyle(document.getElementById("boxEnnPose")).display, et:document.getElementById("etapes").textContent}));
 T.ok(ui.mode === "cb" && ui.vue === "ennemi" && ui.n === 0 && ui.outils.join() === "poser,obj,info" && ui.opts.includes("zoopark") && ui.opts.includes("aistyonok") && !ui.opts.includes("fara") && !ui.opts.includes("murin") && ui.onglet === "2. Tir" && ui.cible === "none" && ui.enn !== "none" && /Poser l'objectif/.test(ui.et),
  "mode Contre-batterie : radars de contre-batterie ennemis seuls, outils Poser / Objectif / Infos, onglet « 2. Tir », statut et incertitude (" + JSON.stringify(ui) + ")");
 // E1 Zoopark repéré à l'est, secteur orienté vers l'ouest ; E2 Aistyonok supposé à 2 km près
 await p.selectOption("#poseSel", "zoopark"); await p.mouse.click(...await pxZ(p, 0.75, 0.5)); await p.waitForTimeout(300);
 await p.fill(".pf [data-k=orient_deg]", "270"); await p.dispatchEvent(".pf [data-k=orient_deg]", "change"); await p.evaluate(() => closePopup());
 await p.selectOption("#poseSel", "aistyonok"); await p.selectOption("#ennStatut", "suppose"); await p.fill("#ennIncert", "2000"); await p.dispatchEvent("#ennIncert", "change");
 await p.mouse.click(...await pxZ(p, 0.7, 0.3)); await p.evaluate(() => closePopup()); await cbPret(p);
 T.ok(await p.evaluate(() => CBR && /Posez l'objectif/.test(CBR.manque || "")), "sans objectif : demandé en clair");
 // système CAESAR (défaut), objectif à l'est
 await p.click(".tabs button[data-tab=cherch]"); const sysTxt = await p.textContent("#cbSysInfo");
 T.ok(await p.evaluate(() => document.getElementById("cbSys").value === "caesar") && /40/.test(sysTxt) && /forte/.test(sysTxt) && /knds/.test(await p.evaluate(() => document.querySelector("#cbSysInfo a").href)) && /équivalente/.test(sysTxt), "système CAESAR : portées sourcées (KNDS, forte), vitesse équivalente estimée");
 await p.click("#cbObjBtn"); T.ok(await p.evaluate(() => tool === "obj"), "« Poser l'objectif » : outil Objectif");
 await p.mouse.click(...await pxZ(p, 0.92, 0.45)); await cbPret(p);
 const r1 = await p.evaluate(() => ({k:CBR.cb.km2, pas:CBR.cb.pas, ev:CBR.cb.evaluees, tops:CBR.cb.tops.map(t => [t.classe, t.marge, t.tVu]), zone:Z.n*Z.n*Z.cell*Z.cell/1e6, info:CBR.R.info.map(x => [x.r.type, !!x.pl, !!x.sansProj, x.inc]), obj:ET.cb.ennemi.obj}));
 const tot = r1.k.vu + r1.k.peu + r1.k.non + r1.k.hors + r1.k.sans;
 T.ok(Math.abs(tot - r1.zone) < 1 && r1.k.vu > 0 && r1.k.non > 0 && r1.ev > 1000, "carte des positions de tir : repérable " + Math.round(r1.k.vu) + ", peu " + Math.round(r1.k.peu) + ", non repérable " + Math.round(r1.k.non) + ", hors de portée " + Math.round(r1.k.hors) + " km² (" + r1.ev + " positions, une maille sur " + r1.pas + ")");
 T.ok(JSON.stringify(r1.info) === JSON.stringify([["zoopark", true, false, 0], ["aistyonok", false, true, 2000]]), "Zoopark compté ; Aistyonok (mortiers seulement) ne voit pas les obus (" + JSON.stringify(r1.info) + ")");
 T.ok(r1.tops.length >= 3 && r1.tops[0][0] === 1 && r1.tops.every((t, i) => !i || t[0] !== 1 || r1.tops[i - 1][0] === 1), "meilleures positions : non repérables d'abord (" + JSON.stringify(r1.tops.map(t => t[0])) + ")");
 // cohérence avec le moteur : même calcul refait directement
 T.ok(await p.evaluate(() => { const X = CBR, R = MR.contreBatterie(Z, X.idx.map(k => ({pl:X.R.info[k].pl})), {v0:X.v0, angle:X.angle, portee_min_m:X.rmin*1000, portee_max_m:X.rmax*1000, visee:X.v, duree_min_s:X.duree_min_s, tir:Z.tir});
  return R.classe.every((k, c) => k === X.cb.classe[c]); }), "classes identiques au moteur (MR.contreBatterie)");
 await p.click(".tabs button[data-tab=res]"); const res = await p.textContent("#resBody");
 T.ok(/Radars ennemis → nos tirs/.test(res) && /non repérable/.test(res) && /Meilleures positions de tir/.test(res) && /ne voit pas ce projectile/.test(res) && /parabole sans traînée/.test(res) && /Limites/.test(res) && /\d{2}[A-Z] [A-Z]{2} \d{5} \d{5}/.test(res), "résultats : surfaces, meilleures positions en MGRS avec explication, radar qui ne voit pas le projectile, limites");
 T.ok(await p.evaluate(() => { const X = CBR, sans = !/cbSynthese/.test(resultsHTML()); CBR = Object.assign({}, X, {cb:Object.assign({}, X.cb, {km2:Object.assign({}, X.cb.km2, {non:0})})});
  const h = resultsHTML(); CBR = X; return sans && /Aucune position de tir non repérable/.test(h) && h.indexOf("cbSynthese") < h.indexOf("Positions de tir amies"); }), "contre-batterie : phrase de synthèse en tête quand aucune position n'est non repérable (absente sinon)");
 await p.click("#resBody .card[data-tir]"); await p.waitForTimeout(400);
 const tj = await p.evaluate(() => ({tir:ST.tir, f:map.getSource("traj")._data.features.length, vis:map.getLayoutProperty("trajL", "visibility"), lg:document.getElementById("legend").textContent}));
 T.ok(tj.tir != null && tj.f >= 1 && tj.vis === "visible" && /Trajectoire/.test(tj.lg), "position choisie : trajectoire tracée sur la carte, légende");
 await p.screenshot({path:path.join(OUT, "radars-cb-pc.png")});
 await p.evaluate(() => fitData()); await p.waitForTimeout(300);
 // « Infos » sur une position à découvert devant le radar
 await p.click("#tools [data-t=info]"); await p.mouse.click(...await pxZ(p, 0.6, 0.5)); await p.waitForTimeout(400);
 const inf = await p.evaluate(() => document.querySelector(".maplibregl-popup-content").textContent); T.ok(/Tir vers l'objectif/.test(inf) && /(vue|Jamais vue)/.test(inf) && /plancher/.test(inf), "« Infos » : trajectoire expliquée en ce point"); await p.evaluate(() => closePopup());
 // tir courbe : sommet plus haut, plus de positions repérables ; temps vu minimal très long : « peu repérable »
 await p.click(".tabs button[data-tab=cherch]"); await p.selectOption("#cbAngle", "haut"); await cbPret(p);
 const k2 = await p.evaluate(() => Object.assign({a:CBR.angle}, CBR.cb.km2)); T.ok(k2.vu > r1.k.vu && k2.a === "haut", "tir courbe : plus de positions repérables (" + Math.round(r1.k.vu) + " → " + Math.round(k2.vu) + " km²)");
 await p.selectOption("#cbAngle", "auto"); await p.fill("#cbDuree", "60"); await p.dispatchEvent("#cbDuree", "change"); await cbPret(p);
 const k3 = await p.evaluate(() => CBR.cb.km2); T.ok(k3.vu < r1.k.vu && k3.peu > r1.k.peu, "temps vu minimal de 60 s : moins de « repérable », plus de « peu repérable »");
 await p.fill("#cbDuree", "3"); await p.dispatchEvent("#cbDuree", "change"); await cbPret(p);
 // mortier 120 mm : l'Aistyonok voit les mortiers
 await p.selectOption("#cbSys", "mo120"); await cbPret(p);
 T.ok(await p.evaluate(() => CBR.proj === "mortier" && CBR.angle === "haut" && CBR.R.info[1].pl && !CBR.R.info[1].sansProj && CBR.cb.km2.hors > 0), "mortier 120 mm : tir courbe, l'Aistyonok le voit, objectif hors de portée au-delà de 8,1 km");
 // azimut et portée (toutes les positions tirent)
 await p.selectOption("#cbSys", "caesar"); await p.selectOption("#cbVisee", "azimut"); await p.fill("#cbAz", "90"); await p.dispatchEvent("#cbAz", "change"); await p.fill("#cbPortee", "15"); await p.dispatchEvent("#cbPortee", "change"); await cbPret(p);
 T.ok(await p.evaluate(() => CBR.v.type === "azimut" && CBR.cb.km2.hors === 0 && CBR.cb.km2.vu > 0), "azimut 90° et portée 15 km : toutes les positions tirent");
 await p.selectOption("#cbVisee", "objectif"); await cbPret(p);
 // point de vue ami : notre COBRA, tirs ennemis (2S19) dirigés vers lui
 await p.check("input[name=cbv][value=ami]"); await cbPret(p);
 T.ok(await p.evaluate(() => vueCB() === "ami" && postes().length === 0 && document.getElementById("cbSys").value === "msta" && [...document.querySelectorAll("#poseSel option")].some(o => o.value === "cobra") && /radar ami/.test(CBR.manque || "")), "vue amie : radars à part, système ennemi (2S19), COBRA proposé");
 await p.click(".tabs button[data-tab=reseau]"); await p.selectOption("#poseSel", "cobra"); await p.mouse.click(...await pxZ(p, 0.3, 0.5)); await p.waitForTimeout(300);
 await p.fill(".pf [data-k=orient_deg]", "90"); await p.dispatchEvent(".pf [data-k=orient_deg]", "change"); await p.evaluate(() => closePopup()); await cbPret(p);
 const am = await p.evaluate(() => ({v:CBR.visee, obj:CBR.obj, ll:postes()[0].ll, k:CBR.cb.km2, res:resultsHTML()}));
 T.ok(am.v === "radar" && JSON.stringify(am.obj) === JSON.stringify(am.ll) && am.k.vu > 0 && /localisé/.test(am.res) && /Notre radar → tirs ennemis/.test(am.res), "vue amie : tirs ennemis vers le COBRA, positions d'où ils sont localisés (" + Math.round(am.k.vu) + " km²)");
 await p.keyboard.press("Control+z"); await cbPret(p); T.ok(await p.evaluate(() => postes().length === 1 && postes()[0].orient_deg === 0), "Ctrl+Z : orientation annulée");
 await p.keyboard.press("Control+z"); await cbPret(p); T.ok(await p.evaluate(() => postes().length === 0), "Ctrl+Z : COBRA retiré");
 await p.click(".tabs button[data-tab=reseau]"); await p.selectOption("#poseSel", "cobra"); await p.mouse.click(...await pxZ(p, 0.3, 0.5)); await p.evaluate(() => closePopup()); await cbPret(p);
 await p.click(".tabs button[data-tab=cherch]"); await p.check("input[name=cbv][value=ennemi]"); await cbPret(p);
 T.ok(/Contre-batterie : radars ennemis → nos tirs/.test(await p.evaluate(() => listeTexte())) && /Position 1 \| \d{2}[A-Z]/.test(await p.evaluate(() => listeTexte())), "liste copiable : radars, surfaces, positions en MGRS");
 // export (trois modes) puis import dans un navigateur vierge
 await p.click(".tabs button[data-tab=res]"); const [dl] = await Promise.all([p.waitForEvent("download"), p.click("#exp")]); const f1 = path.join(OUT, "radars-cb.json"); await dl.saveAs(f1);
 const j = JSON.parse(fs.readFileSync(f1, "utf8")), rs = j.reseaux;
 T.ok(j.format === "radars-gtia" && j.version === 1 && j.zone.type === "grande" && j.zone.grande.relief_m && rs.ami.radars.length === 1 && rs.ennemi.radars.length === 1 && rs.contre_batterie.ennemi.radars.length === 2 && rs.contre_batterie.ami.radars.length === 1 && rs.contre_batterie.ennemi.radars[1].statut === "suppose" && rs.contre_batterie.ennemi.radars[1].incertitude_m === 2000 && rs.contre_batterie.ennemi.objectif.mgrs,
  "export radars-gtia v1 : grande zone (relief), radars des trois modes (statut, incertitude), objectif en MGRS");
 T.ok(j.resultats.ami && j.resultats.ami.rasters.vus && j.resultats.ennemi && j.resultats.ennemi.defilement && j.resultats.contre_batterie && j.resultats.contre_batterie.meilleures_positions.length >= 3 && j.resultats.contre_batterie.rasters.classes && j.bibliotheque.radars.some(f => f.id === "zoopark" && f.cibles.mortier.src), "export : résultats des trois modes (rasters compacts), bibliothèque sourcée");
 T.ok(p.erreurs.length === 0, "aucune erreur de script " + p.erreurs.join(" | "));
 const ctx2 = await contexte(T, false); const q = await page(ctx2, T); await q.goto(T.base + "radars.html"); await prets(q); await q.waitForTimeout(500);
 await q.setInputFiles("#imp", f1); await q.waitForFunction(() => Z && Z.kind === "grande" && MODE === "cb" && postes().length === 2, null, T_MAP); await cbPret(q);
 const ri = await q.evaluate(async () => ({et:ET, st:document.getElementById("status").textContent, doc:await documentRadars()}));
 fs.writeFileSync(path.join(OUT, "radars-cb-reimport.json"), JSON.stringify(ri.doc));
 T.ok(/Travail importé/.test(ri.st) && canon(ri.doc.reseaux) === canon(j.reseaux), "import dans un navigateur vierge : mêmes radars, objectifs et points de vue (" + ri.st.slice(0, 60) + ")");
 T.ok(canon(ri.doc.resultats) === canon(j.resultats), "import puis export : résultats identiques (contre-batterie, défilement, couverture)");
 T.ok(canon(ri.doc.bibliotheque) === canon(j.bibliotheque) && ri.doc.reglages.cb.sys_ennemi === "caesar", "bibliothèque et réglages repris");
 await q.screenshot({path:path.join(OUT, "radars-cb-import.png")});
 T.ok(q.erreurs.length === 0, "aucune erreur de script (import) " + q.erreurs.join(" | ")); await ctx2.close(); await ctx.close(); });

/* ---------- 8g. radars : panneau unique (gauche, haut, replié, mémorisé), totaux du réseau posé, couleurs, rendu lissé, consigne, Échap, nom de fichier (PC) ---------- */
const imgLarg = (p, id) => p.evaluate(id => new Promise(r => { const i = new Image(); i.onload = () => r(i.width); i.onerror = () => r(-1); i.src = map.getSource(id).url; }), id);
const bleuHorsEau = cols => cols.filter(c => { const m = c.match(/\d+/g); if (!m) return false; const [r, g, b] = m.map(Number); return b > r + 40 && b > g + 20 && c.replace(/\s/g, "") !== "rgb(30,90,200)"; });
test("radars : panneau unique, totaux, couleurs, rendu lissé, consigne, Échap, export (PC)", async T => {
 const ctx = await contexte(T, false, {viewport:{width:1440, height:900}, acceptDownloads:true}); let p = await page(ctx, T); await p.goto(T.base + "radars.html"); await prets(p); await p.waitForTimeout(500);
 // panneau unique à gauche : toutes les commandes dedans, carte à côté
 const pa = await p.evaluate(() => { const P = document.getElementById("panel"), r = P.getBoundingClientRect(), dans = ["modeSeg", "tools", "couSeg", "gear", "status", "busy", "stop", "rdLoad", "zoneSel", "exp"].every(id => P.contains(document.getElementById(id)));
  return {g:P.classList.contains("cgp-gauche"), h:P.classList.contains("cgp-haut"), dans, tabs:P.contains(document.querySelector(".tabs")), aller:P.contains(document.querySelector(".cg-aller")), droite:Math.round(r.right), carte:Math.round(map.getContainer().getBoundingClientRect().left),
   entete:getComputedStyle(document.getElementById("entete")).display, accent:getComputedStyle(document.getElementById("rdLoad")).backgroundColor}; });
 T.ok(pa.g && !pa.h && pa.dans && pa.tabs && pa.aller && Math.abs(pa.droite - pa.carte) <= 1, "panneau unique à gauche : modes, outils, Vu / Plancher, bibliothèque, état, Arrêter, onglets, Aller à ; carte à côté (" + JSON.stringify(pa) + ")");
 T.ok(pa.entete !== "none", "sans zone : en-tête (présentation, choix de zone, masques) déplié");
 T.ok(await p.evaluate(() => { const b = document.createElement("button"); b.className = "btn main"; document.body.appendChild(b); const c = getComputedStyle(b).backgroundColor; b.remove(); return c === "rgb(43, 95, 217)"; }), "bouton principal à la couleur --accent");
 // clic sur la carte sans zone : message clair
 await p.mouse.click(900, 450); await p.waitForTimeout(200);
 T.ok(/Aucune zone ouverte/.test(await p.textContent("#toast")) && await p.isVisible("#toast"), "clic sur la carte sans zone : message clair");
 // démonstration : en-tête replié en une ligne « Zone : … [changer] », liste des zones « (démonstration) »
 await p.click("#demoBtn"); await p.waitForFunction(() => typeof Z !== "undefined" && Z && Z.kind === "terrain", null, T_MAP); await calmeR(p);
 const zl = await p.evaluate(() => ({ent:getComputedStyle(document.getElementById("entete")).display, l:document.getElementById("zoneLigne").textContent, opt:document.getElementById("zoneSel").selectedOptions[0].textContent}));
 T.ok(zl.ent === "none" && /^Zone :/.test(zl.l) && /\(démonstration\)/.test(zl.l) && /changer/.test(zl.l) && /\(démonstration\)/.test(zl.opt), "zone ouverte : en-tête replié en « Zone : … (démonstration) [changer] », liste des zones à jour (" + zl.opt + ")");
 await p.click("#zoneChg"); T.ok(await p.isVisible("#entete") && /replier/.test(await p.textContent("#zoneLigne")), "« changer » redéplie l'en-tête"); await p.click("#zoneChg");
 // consigne « Cliquez » (PC), masquée après la première action
 const h0 = await p.evaluate(() => ({t:document.getElementById("hint").textContent, v:getComputedStyle(document.getElementById("hint")).display !== "none"}));
 T.ok(h0.v && /^Cliquez sur la carte/.test(h0.t) && !/[Tt]ouchez/.test(h0.t), "consigne « Cliquez sur la carte… » sur PC (" + h0.t.slice(0, 40) + ")");
 T.ok(!/[Tt]ouchez/.test(await p.textContent("#panel")), "aucun « Touchez » dans le panneau sur PC");
 await p.selectOption("#cibleSel", "pieton"); await p.mouse.click(...await pxZ(p, 0.5, 0.45)); await p.waitForTimeout(400);
 T.ok(!(await p.isVisible("#hint")), "consigne masquée après la première action");
 // Échap : la fenêtre du radar se ferme au premier appui, même le curseur dans un champ
 await p.focus(".pf [data-k=nom]"); await p.keyboard.type("Nord"); await p.keyboard.press("Escape"); await p.waitForTimeout(200);
 T.ok(await p.evaluate(() => !document.querySelector(".maplibregl-popup") && postes()[0].nom === "Nord"), "Échap (curseur dans un champ) : fenêtre du radar fermée au premier appui, saisie gardée");
 await p.mouse.click(...await pxZ(p, 0.25, 0.7)); await p.waitForTimeout(300); await p.keyboard.press("Escape"); await p.waitForTimeout(200);
 T.ok(await p.evaluate(() => !document.querySelector(".maplibregl-popup")), "Échap : fenêtre fermée au premier appui"); await calmeR(p);
 // rendu lissé : interpolation et image plus fine que la grille ; décoché : les mailles
 const ls = await p.evaluate(() => ({r:map.getPaintProperty("vu", "raster-resampling"), e:map.getPaintProperty("eau", "raster-resampling"), n:Z.n, coche:document.getElementById("lay-liss").checked}));
 const w1 = await imgLarg(p, "vu"), we = await imgLarg(p, "eau");
 T.ok(ls.coche && ls.r === "linear" && ls.e === "linear" && w1 > ls.n && we > ls.n, "rendu lissé par défaut (rendu-lisse.js) : interpolation, image " + w1 + " px pour " + ls.n + " mailles");
 await p.click(".tabs button[data-tab=aff]"); await p.uncheck("#lay-liss"); await p.waitForTimeout(400);
 T.ok(await p.evaluate(() => map.getPaintProperty("vu", "raster-resampling") === "nearest") && await imgLarg(p, "vu") === ls.n, "« Rendu lissé » décoché : les mailles");
 await p.check("#lay-liss"); await p.waitForTimeout(300);
 // couleurs : vu vert, trous rouges, eau bleue expliquée ; aucun autre bleu dans la légende et les couches
 const cl = await p.evaluate(() => ({lg:document.getElementById("legend").textContent, sw:[...document.querySelectorAll("#legend .sw, .lay .sw")].map(e => getComputedStyle(e).backgroundColor), vu:getComputedStyle(document.getElementById("swVu")).backgroundColor,
  heatSansRouge:COL_HEAT.every(c => !(c[0] > 180 && c[1] < 100)), plSansBleuRouge:COL_PL.every(c => !(c[2] > c[0] + 40 && c[2] > c[1] + 20) && !(c[0] > 180 && c[1] < 100))}));
 T.ok(cl.vu === "rgb(46, 160, 67)" && /vu/.test(cl.lg) && /trou/.test(cl.lg) && /eau \(cours d'eau/.test(cl.lg) && bleuHorsEau(cl.sw).length === 0, "couleurs : vu en vert, trous en rouge, eau en bleu expliquée, aucun autre bleu (" + bleuHorsEau(cl.sw).join(" ") + ")");
 T.ok(cl.heatSansRouge && cl.plSansBleuRouge, "qualité des emplacements sans rouge ; plancher sans bleu ni rouge");
 // totaux : consulter un emplacement proposé ne change pas les chiffres du réseau posé
 await p.click(".tabs button[data-tab=cherch]"); await p.selectOption("#rchType", "murin"); await p.selectOption("#rchNb", "1"); await p.click("#rchBtn");
 await p.waitForFunction(() => /Recherche terminée|arrêtée|Erreur/.test(document.getElementById("status").textContent), null, {timeout:150000}); await calmeR(p);
 const cons = await p.evaluate(() => ({vue:ST.vue, v:[RESEAU.vuKm2, RESEAU.envKm2, RESEAU.trousKm2], avec:RESEAU.avec && [RESEAU.avec.vuKm2, RESEAU.avec.ajoutKm2], pose:document.getElementById("totPose").textContent, av:(document.getElementById("totAvec") || {}).textContent || "",
  mk:getComputedStyle(document.querySelector(".mk-top")).backgroundColor, lg:document.getElementById("legend").textContent, st:document.getElementById("status").textContent}));
 await p.click("#resBody .card[data-vue=reseau]"); await calmeR(p);
 const pose = await p.evaluate(() => [RESEAU.vuKm2, RESEAU.envKm2, RESEAU.trousKm2, !!RESEAU.avec]);
 T.ok(cons.vue === "top:0" && JSON.stringify(cons.v) === JSON.stringify(pose.slice(0, 3)) && !pose[3], "emplacement consulté : vu, portée et trous du réseau posé inchangés (" + pose.slice(0, 3).map(Math.round).join(", ") + " km²)");
 T.ok(/^Réseau posé : vu/.test(cons.pose) && /Avec l'emplacement proposé \(\+\d+ km²\)/.test(cons.av.replace(/[  ]/g, " ")) && cons.avec && cons.avec[0] > cons.v[0], "résultats : « Réseau posé » et « Avec l'emplacement proposé (+X km²) » séparés");
 T.ok(cons.mk === "rgb(249, 168, 37)" && /emplacements proposés/.test(cons.lg) && /Qualité des emplacements/.test(cons.lg), "emplacements proposés en or (distinct du sol-air #6a1b9a), dans la légende");
 T.ok(/évalués en (moins de 0,1 s|\d+,\d s|\d+ s)/.test(cons.st) && !/ en 0 s/.test(cons.st) && await p.evaluate(() => secs(0.01) === "moins de 0,1 s"), "durée de calcul : jamais « 0 s » (" + cons.st.slice(-30) + ")");
 // libellés
 T.ok(await p.evaluate(() => { const f = BIB.radars.find(x => x.portee_min_km.v == null); return !f || /Portée : \? à /.test(infoType(f)); }), "« Portée : ? à … km » quand la portée minimale est inconnue");
 // contre-batterie : eau dans la légende, classes sans bleu
 await p.click("#modeSeg [data-m=cb]"); await p.waitForTimeout(500);
 const cb = await p.evaluate(() => ({lg:document.getElementById("legend").textContent, sw:[...document.querySelectorAll("#legend .sw, .lay .sw")].map(e => getComputedStyle(e).backgroundColor), eau:map.getLayoutProperty("eau", "visibility")}));
 T.ok(/eau/.test(cb.lg) && cb.eau === "visible" && bleuHorsEau(cb.sw).length === 0 && await p.evaluate(() => COL_CB.ami.every(c => !c || c[2] <= c[0] + 40 || c[2] <= c[1])), "contre-batterie : eau en bleu (plus de bandes blanches), expliquée ; classes sans bleu (vue amie comprise)");
 await p.click("#modeSeg [data-m=ami]"); await calmeR(p);
 // export : nom de fichier sans accents (CG.nomFichier), libellés
 await p.click(".tabs button[data-tab=res]");
 T.ok((await p.textContent("#exp")).trim() === "Enregistrer (.json)" && (await p.textContent("#impBtn")).trim() === "Ouvrir (.json)", "libellés « Enregistrer (.json) » / « Ouvrir (.json) »");
 const [dl] = await Promise.all([p.waitForEvent("download"), p.click("#exp")]); const nomF = dl.suggestedFilename(), att = await p.evaluate(() => "radars-" + CG.nomFichier(Z.nom) + ".json");
 T.ok(nomF === att && /^[\w\-.]+$/.test(nomF), "export : nom par CG.nomFichier (" + nomF + ")");
 // panneau en haut, replié, mémorisé
 await p.click(".cgp-pos"); await p.waitForTimeout(500);
 const ht = await p.evaluate(() => { const P = document.getElementById("panel"), r = P.getBoundingClientRect(); return {h:P.classList.contains("cgp-haut"), g:P.classList.contains("cgp-gauche"), bas:Math.round(r.bottom), top:Math.round(map.getContainer().getBoundingClientRect().top), larg:Math.round(r.width)}; });
 T.ok(ht.h && !ht.g && Math.abs(ht.bas - ht.top) <= 1 && ht.larg >= 1400, "panneau en haut (bandeau), carte dessous, jamais les deux (" + JSON.stringify(ht) + ")");
 await p.screenshot({path:path.join(OUT, "radars-panneau-haut.png")});
 await p.click(".cgp-plier"); await p.waitForTimeout(500);
 const rp = await p.evaluate(() => ({h:Math.round(document.getElementById("panel").getBoundingClientRect().height), vis:getComputedStyle(document.getElementById("modeSeg")).display, top:Math.round(map.getContainer().getBoundingClientRect().top)}));
 T.ok(rp.h < 60 && rp.top < 60, "panneau replié en fine barre, carte agrandie (" + JSON.stringify(rp) + ")");
 await p.reload(); await prets(p); await p.waitForTimeout(800);
 T.ok(await p.evaluate(() => { const P = document.getElementById("panel"); return P.classList.contains("cgp-haut") && P.classList.contains("cgp-replie"); }), "place et repli du panneau mémorisés après rechargement");
 await p.click(".cgp-plier"); await p.click(".cgp-pos"); await p.waitForTimeout(500);
 T.ok(await p.evaluate(() => document.getElementById("panel").classList.contains("cgp-gauche")), "retour à gauche");
 await p.screenshot({path:path.join(OUT, "radars-panneau-gauche.png")});
 T.ok(p.erreurs.length === 0, "aucune erreur de script " + p.erreurs.join(" | ")); await ctx.close(); });

/* ---------- 8h. radars, téléphone : état et Arrêter visibles feuille ouverte, une seule bulle, légende compacte repliable ---------- */
test("radars : téléphone, état visible, une seule bulle, légende compacte", async T => {
 const ctx = await contexte(T, true), p = await page(ctx, T); await p.goto(T.base + "radars.html"); await prets(p); await p.waitForTimeout(500);
 await p.tap("#demoBtn"); await p.waitForFunction(() => typeof Z !== "undefined" && Z && Z.kind === "terrain", null, T_MAP); await calmeR(p);
 await p.tap("#navBar button[data-k=reseau]"); await p.waitForTimeout(300); await p.tap("#poseBtn"); await p.waitForTimeout(300);
 const b1 = await p.evaluate(() => ({t:document.getElementById("toast").textContent, n:["toast", "hint"].filter(id => getComputedStyle(document.getElementById(id)).display !== "none").length}));
 T.ok(/^Touchez la carte/.test(b1.t) && b1.n === 1, "téléphone : consigne « Touchez… » en bulle unique (" + b1.t.slice(0, 30) + ")");
 await p.evaluate(() => toast("Autre message")); T.ok(await p.evaluate(() => document.querySelectorAll("#toast").length === 1 && document.getElementById("toast").textContent === "Autre message" && getComputedStyle(document.getElementById("hint")).display === "none"), "un nouveau message remplace la bulle (pas de superposition)");
 await p.touchscreen.tap(...await pxZ(p, 0.5, 0.45)); await p.waitForTimeout(400); await p.evaluate(() => closePopup()); await calmeR(p);
 // calcul en cours, feuille ouverte sur un autre onglet : état, progression et « Arrêter » visibles au-dessus de la feuille
 await p.tap("#navBar button[data-k=aff]"); await p.waitForTimeout(300);
 await p.evaluate(() => { occupe(true, "Essai", 0.4); status("Calcul en cours…"); });
 const et = await p.evaluate(() => { const e = document.getElementById("etat").getBoundingClientRect(), s = document.getElementById("stop").getBoundingClientRect(), P = document.getElementById("panel").getBoundingClientRect();
  return {pile:document.getElementById("etat").parentNode.id, h:Math.round(e.height), stop:Math.round(s.height), bas:Math.round(e.bottom), feuille:Math.round(P.top), sheet:document.body.classList.contains("sheet")}; });
 T.ok(et.pile === "pile" && et.sheet && et.h > 20 && et.stop > 20 && et.bas <= et.feuille + 1, "état, progression et « Arrêter » visibles au-dessus de la feuille ouverte (" + JSON.stringify(et) + ")");
 await p.evaluate(() => { occupe(false); status(""); });
 // légende compacte, repliée par défaut, dépliable
 const lg = await p.evaluate(() => { const l = document.getElementById("legend"); return {vis:getComputedStyle(l).display !== "none", ferme:l.classList.contains("ferme"), h:Math.round(l.getBoundingClientRect().height)}; });
 T.ok(lg.vis && lg.ferme && lg.h < 40, "téléphone : légende visible, compacte et repliée (" + JSON.stringify(lg) + ")");
 await p.tap("#navBar button[data-k=aff]"); await p.waitForTimeout(200); await p.tap("#legend .lg-t"); await p.waitForTimeout(200);
 T.ok(await p.evaluate(() => !document.getElementById("legend").classList.contains("ferme") && /eau/.test(document.getElementById("legend").textContent)), "légende dépliée : couleurs et eau expliquées");
 await p.screenshot({path:path.join(OUT, "radars-telephone-legende.png")});
 T.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), "pas de défilement horizontal");
 T.ok(p.erreurs.length === 0, "aucune erreur de script " + p.erreurs.join(" | ")); await ctx.close(); });

/* ---------- 8f. radars, mode Contre-batterie sur la zone terrain, téléphone ; import d'un fichier dont la zone terrain est à ouvrir ---------- */
test("radars, mode Contre-batterie : zone terrain, mortier, téléphone, import", async T => {
 const ctx = await contexte(T, true, {acceptDownloads:true}), p = await page(ctx, T); await p.goto(T.base + "radars.html"); await prets(p); await p.waitForTimeout(500);
 await p.tap("#demoBtn"); await p.waitForFunction(() => typeof Z !== "undefined" && Z && Z.kind === "terrain", null, T_MAP); await calmeR(p);
 await p.tap("#modeSeg [data-m=cb]"); await cbPret(p);
 T.ok(await p.evaluate(() => MODE === "cb" && /Tir/.test(document.querySelector("#navBar button[data-k=cherch]").textContent)), "téléphone : mode Contre-batterie, onglet « Tir » dans la barre du bas");
 await p.tap("#navBar button[data-k=cherch]"); await p.waitForTimeout(300); await p.selectOption("#cbSys", "mo120"); await p.waitForTimeout(200);
 await p.tap("#navBar button[data-k=reseau]"); await p.waitForTimeout(300); await p.selectOption("#poseSel", "aistyonok"); await p.tap("#poseBtn"); await p.waitForTimeout(300);
 await p.touchscreen.tap(...await pxZ(p, 0.75, 0.3)); await p.waitForTimeout(400); await p.evaluate(() => closePopup());
 await p.tap("#tools [data-t=obj]"); await p.touchscreen.tap(...await pxZ(p, 0.85, 0.2)); await cbPret(p);
 T.ok(await p.evaluate(() => tool === "info"), "après l'objectif, retour à l'outil « Infos »");
 const r = await p.evaluate(() => ({k:CBR.cb.km2, pas:CBR.cb.pas, a:CBR.angle, p:CBR.proj, n:CBR.cb.tops.length, info:CBR.R.info.map(x => !!x.pl)}));
 T.ok(r.p === "mortier" && r.a === "haut" && r.info[0] && r.k.vu > 0 && r.k.hors > 0 && r.n >= 1, "zone terrain, mortier 120 mm (tir courbe), Aistyonok : repérable " + r.k.vu.toFixed(1) + " km², objectif hors de portée " + r.k.hors.toFixed(1) + " km²");
 await p.screenshot({path:path.join(OUT, "radars-cb-telephone-carte.png")});
 await p.tap("#navBar button[data-k=res]"); await p.waitForTimeout(300); const t = await p.textContent("#resBody");
 T.ok(/Positions de tir amies/.test(t) && /Meilleures positions de tir/.test(t) && /forêts et bâti/.test(t), "résultats sur téléphone");
 await p.tap("#resBody .card[data-tir]"); await p.waitForTimeout(400); T.ok(await p.evaluate(() => ST.tir != null && map.getSource("traj")._data.features.length >= 1), "position touchée : trajectoire tracée");
 T.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), "pas de défilement horizontal");
 await p.tap("#navBar button[data-k=res]"); await p.waitForTimeout(300); await p.screenshot({path:path.join(OUT, "radars-cb-telephone.png")});
 await p.tap("#navBar button[data-k=res]"); await p.waitForTimeout(300);
 const [dl] = await Promise.all([p.waitForEvent("download"), p.tap("#exp")]); const f1 = path.join(OUT, "radars-cb-terrain.json"); await dl.saveAs(f1);
 const j = JSON.parse(fs.readFileSync(f1, "utf8"));
 T.ok(j.zone.type === "terrain" && j.zone.terrain.id && /^e[0-9a-f]{8}$/.test(j.zone.terrain.empreinte) && !j.zone.grande && !j.faits, "export zone terrain : référence (identifiant " + j.zone.terrain.id + ", empreinte " + j.zone.terrain.empreinte + "), terrain non inclus");
 T.ok(p.erreurs.length === 0, "aucune erreur de script " + p.erreurs.join(" | "));
 // navigateur vierge : le fichier demande sa zone terrain ; on ouvre la démonstration, le travail y est posé
 const ctx2 = await contexte(T, true), q = await page(ctx2, T); await q.goto(T.base + "radars.html"); await prets(q); await q.waitForTimeout(500);
 await q.setInputFiles("#imp", f1); await q.waitForTimeout(500);
 T.ok(/ouvrez la zone terrain/.test(await q.evaluate(() => document.getElementById("status").textContent)), "zone terrain absente : demandée en clair");
 await q.evaluate(() => { if (window.openPane) openPane("terr"); }); await q.tap("#demoBtn"); await q.waitForFunction(() => Z && Z.kind === "terrain" && MODE === "cb" && postes().length === 1, null, T_MAP); await cbPret(q);
 const d2 = await q.evaluate(async () => await documentRadars());
 T.ok(canon(d2.reseaux) === canon(j.reseaux) && canon(d2.resultats.contre_batterie) === canon(j.resultats.contre_batterie) && d2.zone.terrain.empreinte === j.zone.terrain.empreinte, "démonstration ouverte : travail posé, résultats de contre-batterie identiques, même empreinte");
 T.ok(q.erreurs.length === 0, "aucune erreur de script (import) " + q.erreurs.join(" | ")); await ctx2.close(); await ctx.close(); });

/* ---------- 8g. anciens fichiers : export implantation-gtia v1 des lots 1 et 2 (migration) ---------- */
test("radars : import d'un ancien fichier implantation-gtia v1 (migration)", async T => {
 const ctx = await contexte(T, false); await H.brancherRelief(ctx, H.reliefSynthetique({lon0:0.0, lat0:47.26}));
 const p = await page(ctx, T); await p.goto(T.base + "radars.html"); await prets(p); await p.waitForTimeout(500);
 const v1 = {format:"implantation-gtia", version:1, date:"13/11/2026 10:00", mode:"radar-ennemi", outil:"radars.html", reglages:{taille_km:100, cible:"vehicule"}, zone:{type:"grande", nom:"100 km", maille_m:500}, cible:{id:"vehicule"},
  reseau:[{nom:"E1", type:"kredom1", lonlat:[0.1, 47.3], orient_deg:0, antenne_m:null, statut:"suppose", incertitude_m:1000}]};
 const f = path.join(OUT, "radars-ancien-v1.json"); fs.writeFileSync(f, JSON.stringify(v1));
 await p.setInputFiles("#imp", f); await p.waitForTimeout(500);
 T.ok(/chargez le relief/.test(await p.textContent("#status")) && await p.evaluate(() => ZM === "grande" && MODE === "ennemi"), "ancien fichier : relief à recharger demandé, mode Ennemi");
 await p.click("#rdLoad"); await p.waitForFunction(() => Z && Z.kind === "grande" && postes().length === 1, null, {timeout:90000}); await calmeR(p);
 T.ok(await p.evaluate(() => postes()[0].type === "kredom1" && postes()[0].statut === "suppose" && postes()[0].incert_m === 1000 && D.cible === "vehicule" && RESEAU && RESEAU.def), "migration : radar ennemi, statut, incertitude et cible repris, vue recalculée");
 T.ok(p.erreurs.length === 0, "aucune erreur de script " + p.erreurs.join(" | ")); await ctx.close(); });

/* ---------- 9. implantation : chars sur la zone de l'outil terrain ---------- */
const PC_IMPL = {viewport:{width:1440, height:900}};
const calcImpl = async p => { await p.waitForFunction(() => /Calcul terminé|Aucun|arrêté/.test(document.getElementById("status").textContent) && !RUN_EN_COURS(), null, {timeout:150000}).catch(() => {}); await p.waitForTimeout(400); };
const lancerImpl = async p => { await p.evaluate(() => { window.RUN_EN_COURS = () => $("chStop").style.display !== "none"; }); await p.evaluate(() => document.querySelector('.tabs button[data-tab=reg]').click()); await p.click("#chCalc"); await calcImpl(p); };
const demoImpl = async (p, phone) => { if (phone) { await p.tap('#navBar button[data-k="terr"]').catch(() => {}); await p.evaluate(() => { if (!document.body.classList.contains("sheet")) openPane("terr"); }); await p.tap("#demoBtn"); } else await p.click("#demoBtn");
 await p.waitForFunction(() => typeof G !== "undefined" && G && TREF && TREF.type === "demo" && /ouvert|importé/.test(document.getElementById("status").textContent), null, T_MAP); await p.waitForTimeout(600); };
const resumeTops = p => p.evaluate(() => RES.char ? topsChar().map(o => [CG.mgrs(o.ll[0], o.ll[1]), Math.round(o.sect*1000), Math.round(o.surf), Math.round(o.vmax)]) : null);
const finVol = p => p.waitForFunction(() => !map.isMoving(), null, {timeout:15000}).then(() => p.waitForTimeout(150));
// empreinte de la démonstration calculée hors navigateur par le moteur Ennemi (ME.empreinteTerrain, même calcul que l'outil)
function empreinteDemo(){ const vm = require("vm"), ctx = vm.createContext({console, atob, btoa, performance, setTimeout});
 vm.runInContext("var G = null, P = null;", ctx); for (const f of ["moteur-terrain.js", "doctrine.js", "moteur-ennemi.js"]) vm.runInContext(fs.readFileSync(path.join(H.ROOT, f), "utf8"), ctx, {filename:f});
 ctx.demo = JSON.parse(fs.readFileSync(DEMO, "utf8")); return vm.runInContext("ME.empreinteTerrain(demo)", ctx); }
// le point (lon, lat) est-il dans la partie visible de la carte (hors panneau) ?
const visibleSurCarte = (p, ll) => p.evaluate(ll => { const q = map.project(ll), c = map.getContainer().getBoundingClientRect(), pan = document.getElementById("panel").getBoundingClientRect(), X = c.left + q.x, Y = c.top + q.y;
 const sousPanneau = X >= pan.left && X <= pan.right && Y >= pan.top && Y <= pan.bottom; return {ok:q.x > 20 && q.y > 20 && q.x < c.width - 20 && q.y < c.height - 20 && !sousPanneau, z:map.getZoom()}; }, ll);

test("implantation : chars, panneau unique, couleurs, rendu lissé, plusieurs chars (PC)", async T => {
 const ctx = await contexte(T, false, PC_IMPL), p = await page(ctx, T); await p.goto(T.base + "implantation.html"); await prets(p); await p.waitForTimeout(500);
 // navigation et résidus radars
 const nav = await p.evaluate(() => [...document.querySelectorAll("#liensNav a")].map(a => a.textContent));
 T.ok(JSON.stringify(nav) === JSON.stringify(["Glossaire", "Aide", "Accueil", "Terrain", "Ennemi", "Radars"]), "navigation par CG.liensOutils (" + nav.join(" · ") + ")");
 T.ok(await p.locator("#rdLoad, #modeSeg, #toRadars, #gear, #drawer, #clock, #bar").count() === 0 && await p.locator("a[href='radars.html']").count() === 1, "plus de sélecteur de mode ni de résidus radars ; un seul lien Radars");
 const html = fs.readFileSync(path.join(H.ROOT, "implantation.html"), "utf8");
 T.ok(!/floorCol|forte_pct|mk-dep|mk-obj|mk-jal|mk-ouv|mk-tete|mk-plan|#clock|#drawer|#gear/.test(html), "code mort retiré (floorCol, niveau(), styles inutilisés)");
 T.ok(!/radar/i.test(await p.textContent("#panel").then(t => t.replace(/Radars/, ""))), "plus de phrase sur les radars dans le panneau");
 // panneau unique à gauche, carte à côté
 const pan = () => p.evaluate(() => { const e = document.getElementById("panel"), r = e.getBoundingClientRect(), c = map.getContainer().getBoundingClientRect();
  return {g:e.classList.contains("cgp-gauche"), h:e.classList.contains("cgp-haut"), rep:e.classList.contains("cgp-replie"), pr:Math.round(r.right), pb:Math.round(r.bottom), ph:Math.round(r.height), pw:Math.round(r.width), cl:Math.round(c.left), ct:Math.round(c.top),
   outils:!!e.querySelector("#tools") && !!e.querySelector(".cg-aller") && !!e.querySelector("#tabs"), cgp:document.querySelectorAll(".cgp").length}; });
 let a = await pan(); T.ok(a.g && !a.h && a.cl === a.pr && a.outils && a.cgp === 1, "panneau unique à gauche (en-tête, Aller à, outils, onglets), carte à côté (" + JSON.stringify(a) + ")");
 T.ok(await p.evaluate(() => getComputedStyle(document.getElementById("chCalc")).backgroundColor) === "rgb(43, 95, 217)", "bouton principal en --accent");
 const sansLabel = await p.evaluate(() => ["chPortee", "chFrac", "chOeil", "chCible", "chSect", "op", "base", "zoneSel"].filter(id => !document.querySelector(`label[for="${id}"]`)));
 T.ok(!sansLabel.length, "<label for> sur les 8 champs (manquants : " + sansLabel.join(", ") + ")");
 T.ok(/Hauteur du viseur/.test(await p.textContent("#regChar")) && !/Hauteur des yeux/.test(html), "« Hauteur du viseur »");
 T.ok(!/onglet « Zone »/.test(html), "plus de renvoi à un onglet « Zone » inexistant");
 // démonstration : en-tête replié en une ligne, liste sur « (démonstration) »
 await demoImpl(p, false);
 const ent = await p.evaluate(() => ({ligne:getComputedStyle($("zoneLigne")).display !== "none", box:getComputedStyle($("boxChar")).display, nom:$("zoneNom").textContent, sel:$("zoneSel").value, opt:$("zoneSel").selectedOptions[0].textContent}));
 T.ok(ent.ligne && ent.box === "none" && /\(démonstration\)/.test(ent.nom) && ent.sel === "__demo" && /\(démonstration\)/.test(ent.opt), "en-tête : « Zone : … (démonstration) [changer] », liste sur la démonstration (" + JSON.stringify(ent) + ")");
 await p.click("#zoneChanger"); T.ok(await p.isVisible("#boxChar"), "« changer » rouvre le choix de zone");
 await p.click("#zoneFermer"); T.ok(!(await p.isVisible("#boxChar")) && await p.isVisible("#zoneLigne"), "« annuler » referme le choix de zone (en-tête sur une ligne)");
 // valeur hors bornes
 await p.evaluate(() => document.querySelector('.tabs button[data-tab=reg]').click());
 await p.fill("#chPortee", "50"); await p.dispatchEvent("#chPortee", "change"); await p.waitForTimeout(100);
 T.ok(await p.inputValue("#chPortee") === "200" && /hors bornes/.test(await p.textContent("#status")) && await p.evaluate(() => D.char.portee_m === 200), "portée 50 m : ramenée à 200 m dans le champ, message (" + (await p.textContent("#status")).slice(0, 80) + ")");
 await p.fill("#chSect", "500"); await p.dispatchEvent("#chSect", "change"); await p.waitForTimeout(100);
 T.ok(await p.inputValue("#chSect") === "360" && await p.evaluate(() => D.char.secteur_min_deg === 360), "secteur 500° : ramené à 360°");
 await p.fill("#chPortee", "2500"); await p.dispatchEvent("#chPortee", "change"); await p.fill("#chSect", "30"); await p.dispatchEvent("#chSect", "change");
 // calcul : le nom du terrain reste affiché
 await p.evaluate(() => { window.RUN_EN_COURS = () => $("chStop").style.display !== "none"; });
 await p.click("#chCalc"); const pendant = await p.evaluate(() => [$("zoneNom").textContent, $("chStop").style.display !== "none"]);
 await calcImpl(p);
 T.ok(/Synthétique/.test(pendant[0]), "nom du terrain affiché pendant le calcul (« " + pendant[0] + " »)");
 const t = await p.evaluate(() => topsChar().map(o => [o.sect, o.surf, o.vmax])); T.ok(t.length >= 3, "au moins 3 emplacements de char (" + t.length + ")");
 T.ok(t.every(o => o[0] >= 30), "secteur utile minimal respecté"); T.ok(t.every(o => o[2] <= 2500 + 1), "la vue ne dépasse pas la portée pratique");
 T.ok(t[0][1] >= t[t.length - 1][1], "classés par surface de tir utile");
 // couleurs
 const leg = await p.evaluate(() => $("legBody").innerHTML);
 T.ok(/rgb\(46,160,67\)[^<]*<\/span>battu/.test(leg) && /rgb\(200,40,45\)[^<]*<\/span>non battu/.test(leg) && /rgb\(30,90,200\)[^<]*<\/span>eau/.test(leg), "légende : battu vert, non battu rouge, eau bleue");
 T.ok(await p.evaluate(() => [0, .25, .5, .75, 1].map(heat).every(c => c[2] > c[0] && c[2] > c[1] && !(c[0] === 30 && c[1] === 90 && c[2] === 200))) && /emplacements : peu/.test(leg), "qualité des emplacements : rampe bleu-violet (ni rouge, ni bleu de l'eau) dans la légende");
 T.ok(await p.evaluate(() => { const c = COV.lab; let b = 0, r = 0; for (const v of c) { if (v === 1) b++; if (v === 3) r++; } return b > 0 && r > 0; }), "champ de tir de l'emplacement choisi : mailles battues ET non battues dans l'anneau");
 T.ok(await p.evaluate(() => { const b = document.querySelector(".lvl-forte, .lvl-moyenne"); if (!b) return true; const m = getComputedStyle(document.querySelector(".lvl-forte") || b).backgroundColor.match(/\d+/g).map(Number); return !document.querySelector(".lvl-forte") || m[1] > m[0]; }), "badge « ouverture forte » en vert");
 T.ok(await p.evaluate(() => getComputedStyle($("legend")).display === "block" && $("legend").open && $("legend").getBoundingClientRect().left >= document.getElementById("panel").getBoundingClientRect().right), "légende sur la carte, dépliée sur PC, à droite du panneau");
 // rendu lissé
 const taille = id => p.evaluate(id => new Promise(r => { const i = new Image(); i.onload = () => r(i.width); i.src = URLS[id]; }), id);
 T.ok(await p.isChecked("#lay-liss") && await p.evaluate(() => map.getPaintProperty("cov", "raster-resampling") === "linear" && map.getPaintProperty("heat", "raster-resampling") === "linear") && await taille("cov") === await p.evaluate(() => RT.tailleLisse(G.n)) && await taille("heat") > await p.evaluate(() => G.n), "rendu lissé par défaut (image " + await taille("cov") + " px pour " + await p.evaluate(() => G.n) + " mailles, rééchantillonnage linéaire)");
 await p.evaluate(() => document.querySelector('.tabs button[data-tab=aff]').click()); await p.uncheck("#lay-liss"); await p.waitForTimeout(300);
 T.ok(await p.evaluate(() => map.getPaintProperty("cov", "raster-resampling") === "nearest") && await taille("cov") === await p.evaluate(() => G.n), "case « Rendu lissé » décochée : les mailles");
 await p.check("#lay-liss"); await p.waitForTimeout(300);
 // fiche → zoom 13 hors du panneau
 await p.evaluate(() => document.querySelector('.tabs button[data-tab=res]').click()); await p.click('.card[data-vue="top:1"]'); await finVol(p);
 let v = await visibleSurCarte(p, await p.evaluate(() => topsChar()[1].ll)); T.ok(v.ok && Math.abs(v.z - 13) < 0.05, "clic sur une fiche : zoom 13, emplacement visible hors du panneau (" + JSON.stringify(v) + ")");
 // Infos par défaut ; un clic qui ferme une bulle ne fait rien d'autre ; « Tester ici » choisi volontairement
 await p.evaluate(() => map.jumpTo({center:[(G.b.w + G.b.e)/2, (G.b.s + G.b.n)/2], zoom:12}));
 T.ok(await p.evaluate(() => tool === "info"), "outil par défaut : Infos");
 await p.mouse.click(...await pxImpl(p, 0.45, 0.5)); await p.waitForTimeout(300);
 T.ok(await p.evaluate(() => !!popup && !ST.char.test), "Infos : bulle, aucun point testé");
 await p.click('#tools button[data-t="test"]'); await p.mouse.click(...await pxImpl(p, 0.4, 0.5)); await p.waitForTimeout(300);
 T.ok(await p.evaluate(() => !popup && ST.char.test === null), "clic qui ferme la bulle : bulle fermée, pas de point testé");
 await p.mouse.click(...await pxImpl(p, 0.4, 0.5)); await p.waitForTimeout(400); const t1 = await p.evaluate(() => ST.char.test && ST.char.test.slice());
 T.ok(t1 && await p.evaluate(() => ST.char.vue === "test" && !!popup), "« Tester ici » activé : le point est mesuré");
 await p.mouse.click(...await pxImpl(p, 0.6, 0.6)); await p.waitForTimeout(300);
 T.ok(await p.evaluate(t1 => !popup && ST.char.test[0] === t1[0] && ST.char.test[1] === t1[1], t1), "un clic pour fermer la bulle ne déplace pas le point testé");
 // plusieurs chars : union des zones battues
 await p.click('#tools button[data-t="char"]');
 await p.mouse.click(...await pxImpl(p, 0.3, 0.35)); await p.waitForTimeout(300); await p.mouse.click(...await pxImpl(p, 0.7, 0.65)); await p.waitForTimeout(300);
 await p.click('#tools button[data-t="info"]');
 const u = await p.evaluate(() => { const tous = ST.char.chars.slice(), un = []; for (const c of tous) { ST.char.chars = [c]; un.push(couverture(false)); } ST.char.chars = tous; const cv = couverture(false);
  return {n:tous.length, mk:document.querySelectorAll(".maplibregl-marker.mk-char").length, b:cv.battu_km2, nb:cv.non_battu_km2, b1:un.map(x => x.battu_km2), lst:document.querySelectorAll(".card.char").length, cumul:!!document.getElementById("cumul")}; });
 T.ok(u.n === 2 && u.mk === 2 && u.lst === 2 && u.cumul, "deux chars posés : marqueurs, liste et cumul (" + JSON.stringify(u) + ")");
 T.ok(u.b >= Math.max(...u.b1) - 1e-9 && u.b <= u.b1[0] + u.b1[1] + 1e-9 && u.b > Math.max(...u.b1), "zones battues cumulées : union (" + u.b1.map(x => x.toFixed(2)).join(" + ") + " → " + u.b.toFixed(2) + " km²)");
 T.ok(/Chars posés \(2\)/.test(await p.evaluate(() => listeTexte())), "liste copiable avec les chars posés");
 await p.screenshot({path:path.join(OUT, "implantation-pc-gauche.png")});
 await p.click('.card.char [data-del]'); await p.waitForTimeout(300);
 T.ok(await p.evaluate(() => ST.char.chars.length === 1 && document.querySelectorAll(".maplibregl-marker.mk-char").length === 1), "suppression d'un char");
 // panneau en haut, puis replié, mémorisé
 await p.click(".cgp-pos"); await p.waitForTimeout(400); a = await pan();
 T.ok(a.h && !a.g && a.ct === a.pb && a.cl === 0 && a.pw === 1440, "panneau en haut : bandeau, carte dessous (" + JSON.stringify(a) + ")");
 T.ok(await p.evaluate(() => [...document.querySelectorAll(".tab")].every(t => getComputedStyle(t).display !== "none")), "en haut : Régler, Résultats et Affichage côte à côte");
 const hc = await p.evaluate(() => [document.querySelector(".cgp-corps").clientHeight, document.querySelector(".cgp-fixe").clientHeight]);
 T.ok(hc[0] >= 150 && hc[1] <= 110, "en haut : en-tête compact, place pour les commandes (corps " + hc[0] + " px, en-tête " + hc[1] + " px)");
 await p.click('.card[data-vue="top:0"]'); await finVol(p);
 v = await visibleSurCarte(p, await p.evaluate(() => topsChar()[0].ll)); T.ok(v.ok && Math.abs(v.z - 13) < 0.05, "en haut : fiche → zoom 13, emplacement visible sous le bandeau (" + JSON.stringify(v) + ")");
 await p.screenshot({path:path.join(OUT, "implantation-pc-haut.png")});
 await p.click(".cgp-plier"); await p.waitForTimeout(400); a = await pan();
 T.ok(a.rep && a.h && a.ph <= 50 && a.ct === a.pb, "replié : fine barre (" + a.ph + " px), carte agrandie");
 await p.screenshot({path:path.join(OUT, "implantation-pc-replie.png")});
 await p.reload(); await prets(p); await p.waitForFunction(() => G && TREF, null, T_MAP); await p.waitForTimeout(500); a = await pan();
 T.ok(a.rep && a.h, "place et repli mémorisés après rechargement");
 T.ok(p.erreurs.length === 0, "aucune erreur de script " + p.erreurs.join(" | ")); await ctx.close(); });
const pxImpl = (p, u, v) => p.evaluate(([u, v]) => { const b = G.b, q = map.project([b.w + (b.e - b.w)*u, b.n - (b.n - b.s)*v]), c = map.getContainer().getBoundingClientRect(); return [c.left + q.x, c.top + q.y]; }, [u, v]);

test("implantation : reprise honnête, export puis import dans un navigateur vierge (PC)", async T => {
 // navigateur sans travail : rien n'est annoncé comme repris
 const c0 = await contexte(T, false, PC_IMPL), p0 = await page(c0, T); await p0.goto(T.base + "implantation.html"); await prets(p0); await p0.waitForTimeout(1500);
 T.ok(await p0.evaluate(() => !REPRIS && !G && /Aucune zone/.test($("status").textContent) && getComputedStyle($("boxChar")).display !== "none"), "navigateur vierge : aucune zone, pas de « travail repris », choix de zone affiché");
 await c0.close();
 const ctx = await contexte(T, false, PC_IMPL), p = await page(ctx, T); await p.goto(T.base + "implantation.html"); await prets(p);
 await demoImpl(p, false); await lancerImpl(p);
 await p.evaluate(() => { poserChar([G.b.w + (G.b.e - G.b.w)*0.3, G.b.n - (G.b.n - G.b.s)*0.4]); poserChar([G.b.w + (G.b.e - G.b.w)*0.65, G.b.n - (G.b.n - G.b.s)*0.6]); testerIci([G.b.w + (G.b.e - G.b.w)*0.5, G.b.n - (G.b.n - G.b.s)*0.5]); ST.char.vue = "top:2"; renderAll(); results(); saveWork(true); });
 await p.evaluate(() => SAUVE); await p.waitForTimeout(300);
 const avant = {tops:await resumeTops(p), cv:await p.evaluate(() => { const c = couverture(false); return [c.battu_km2, c.non_battu_km2]; }), chars:await p.evaluate(() => ST.char.chars.map(c => c.ll))};
 // reprise : la démonstration est rouverte avec ses résultats, ses chars et son point testé
 await p.reload(); await prets(p); await p.waitForFunction(() => G && TREF && RES.char && ST.char.chars.length === 2, null, T_MAP).catch(() => {}); await p.waitForTimeout(600);
 const rep = await p.evaluate(() => ({ref:TREF && TREF.type, repris:REPRIS, toast:$("toast").textContent, ok:$("etapes").querySelectorAll(".ok").length, vue:ST.char.vue, test:!!ST.char.test, nom:$("zoneNom").textContent}));
 T.ok(rep.ref === "demo" && rep.repris && /Travail précédent repris/.test(rep.toast) && /2 chars posés/.test(rep.toast), "reprise : démonstration rouverte, « Travail précédent repris » (" + rep.toast + ")");
 T.ok(JSON.stringify(await resumeTops(p)) === JSON.stringify(avant.tops) && rep.test && rep.vue === "top:2", "reprise : mêmes emplacements, point testé et vue");
 T.ok(rep.ok === 5 && /démonstration/.test(rep.nom), "reprise : étapes cochées cohérentes (" + rep.ok + "/5), nom de la zone affiché");
 // export : référence à la zone (id + empreinte), nom de fichier
 await p.evaluate(() => document.querySelector('.tabs button[data-tab=res]').click());
 const [dl] = await Promise.all([p.waitForEvent("download"), p.click("#exp")]); const fic = path.join(OUT, "implantation-export.json"); await dl.saveAs(fic);
 const j = JSON.parse(fs.readFileSync(fic, "utf8")), demo = JSON.parse(fs.readFileSync(DEMO, "utf8")), emp = empreinteDemo();
 T.ok(dl.suggestedFilename() === "implantation-Synthetique_Saumur_10_km.json", "nom du fichier par CG.nomFichier (" + dl.suggestedFilename() + ")");
 T.ok(j.format === "implantation-gtia" && j.version === 2 && j.mode === "char" && j.zone.type === "terrain" && j.zone.terrain.id === demo.id && j.zone.terrain.empreinte === emp && !j.faits, "export v2 : référence à la zone, id " + j.zone.terrain.id + ", empreinte " + j.zone.terrain.empreinte + " = ME.empreinteTerrain (" + emp + "), terrain non inclus");
 T.ok(j.chars.length === 2 && j.chars.every(c => /^\d{1,2}[C-X] [A-Z]{2} \d{5} \d{5}$/.test(c.mgrs)) && j.resultats.calcule && j.resultats.emplacements.length === avant.tops.length && j.resultats.couverture.battu_km2 > 0, "export : chars (MGRS), emplacements et couverture cumulée");
 await ctx.close();
 // navigateur vierge : la zone est demandée, puis le travail y est posé avec des résultats identiques
 const c2 = await contexte(T, false, PC_IMPL), q = await page(c2, T); await q.goto(T.base + "implantation.html"); await prets(q); await q.waitForTimeout(800);
 await q.setInputFiles("#imp", fic); await q.waitForTimeout(400);
 T.ok(/absente de ce navigateur/.test(await q.textContent("#status")) && await q.isVisible("#boxChar") && await q.evaluate(() => !!PENDING && !G), "import sans la zone : la zone est demandée (" + (await q.textContent("#status")).slice(0, 90) + "…)");
 await q.click("#demoBtn"); await q.waitForFunction(() => G && !PENDING && RES.char && ST.char.chars.length === 2 && /importé/.test($("status").textContent), null, {timeout:150000}); await q.waitForTimeout(500);
 const apres = {tops:await resumeTops(q), cv:await q.evaluate(() => { const c = couverture(false); return [c.battu_km2, c.non_battu_km2]; }), chars:await q.evaluate(() => ST.char.chars.map(c => c.ll))};
 T.ok(JSON.stringify(apres.tops) === JSON.stringify(avant.tops), "import : emplacements recalculés identiques (" + apres.tops.length + ")");
 T.ok(JSON.stringify(apres.chars) === JSON.stringify(avant.chars) && JSON.stringify(apres.cv) === JSON.stringify(avant.cv), "import : mêmes chars et même couverture cumulée (" + apres.cv.map(x => x.toFixed(2)).join(" / ") + " km²)");
 const qi = await q.evaluate(() => ({err:$("status").classList.contains("err"), st:$("status").textContent, vue:ST.char.vue, test:!!ST.char.test}));
 T.ok(!qi.err && qi.vue === "top:2" && qi.test, "import : même empreinte (pas d'avertissement), vue et point testé repris (" + JSON.stringify(qi) + ")");
 // ancien fichier v1 (mode char) : réglages repris, posé sur la zone ouverte, signalé ; fichier radar refusé
 const v1 = {format:"implantation-gtia", version:1, date:"20/10/2026 10:00", mode:"char", reglages:{char:{portee_m:2000, fraction_pct:60, oeil_m:2.5, cible_m:2, secteur_min_deg:30}}, terrain:"Synthétique Saumur 10 km", emplacements:[{lonlat:[0, 47], mgrs:"x"}]};
 const f1 = path.join(OUT, "implantation-v1.json"); fs.writeFileSync(f1, JSON.stringify(v1)); await q.setInputFiles("#imp", f1);
 await q.waitForFunction(() => /importé/.test($("status").textContent) && RES.char && D.char.portee_m === 2000, null, {timeout:150000}); await q.waitForTimeout(300);
 T.ok(await q.evaluate(() => /version 1/.test($("status").textContent) && D.char.fraction_pct === 60 && ST.char.chars.length === 0 && topsChar().every(o => o.vmax <= 2001)), "ancien fichier v1 : réglages repris, posé sur la zone ouverte, recalculé, signalé");
 const fr = path.join(OUT, "implantation-v1-radar.json"); fs.writeFileSync(fr, JSON.stringify({format:"implantation-gtia", version:1, mode:"radar", reglages:{}}));
 await q.setInputFiles("#imp", fr); await q.waitForTimeout(300); T.ok(/outil Radars/.test(await q.textContent("#status")), "ancien fichier radar : renvoyé vers l'outil Radars");
 T.ok(q.erreurs.length === 0 && p.erreurs.length === 0, "aucune erreur de script " + q.erreurs.concat(p.erreurs).join(" | ")); await c2.close(); });

test("implantation : téléphone, une seule zone de messages, légende compacte", async T => {
 const ctx = await contexte(T, true, {viewport:{width:390, height:844}}), p = await page(ctx, T); await p.goto(T.base + "implantation.html"); await prets(p); await p.waitForTimeout(800);
 await demoImpl(p, true);
 T.ok(await p.evaluate(() => !!document.querySelector("#barTel #tools") && !!document.querySelector("#barTel .cg-aller")), "téléphone : outils et « Aller à » en haut de la carte");
 await p.tap('#navBar button[data-k="reg"]'); await p.waitForTimeout(200); await p.tap("#chCalc"); await p.waitForFunction(() => /Calcul terminé/.test($("status").textContent), null, {timeout:150000}); await p.waitForTimeout(600);
 T.ok(await p.evaluate(() => topsChar().length >= 3 && document.getElementById("panel").dataset.pane === "res"), "téléphone : calcul, résultats ouverts");
 await p.evaluate(() => closeSheet()); await p.waitForTimeout(200);
 const lg = await p.evaluate(() => ({d:getComputedStyle($("legend")).display, open:$("legend").open, h:Math.round($("legend").getBoundingClientRect().height)}));
 T.ok(lg.d === "block" && !lg.open && lg.h < 40, "légende sur la carte, compacte et repliée (" + JSON.stringify(lg) + ")");
 await p.tap("#legend summary"); T.ok(await p.evaluate(() => $("legend").open && /battu/.test($("legBody").textContent)), "légende dépliée au toucher");
 await p.tap("#legend summary");
 await p.tap('#tools button[data-t="char"]'); await p.waitForTimeout(200);
 await p.touchscreen.tap(...await pxImpl(p, 0.5, 0.5)); await p.waitForTimeout(400);
 const msg = await p.evaluate(() => ["toast", "hint", "statusPill"].map(id => { const e = $(id), r = e.getBoundingClientRect(); return getComputedStyle(e).display !== "none" && r.height > 0 ? id : null; }).filter(Boolean));
 T.ok(await p.evaluate(() => ST.char.chars.length === 1) && JSON.stringify(msg) === '["statusPill"]' && /Char 1 posé/.test(await p.textContent("#statusPill")), "char posé au toucher ; une seule zone de messages visible (" + msg.join(", ") + ")");
 T.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), "pas de défilement horizontal");
 await p.screenshot({path:path.join(OUT, "implantation-telephone.png")});
 await p.tap('#navBar button[data-k="res"]'); await p.waitForTimeout(300); await p.screenshot({path:path.join(OUT, "implantation-telephone-resultats.png")});
 T.ok(p.erreurs.length === 0, "aucune erreur de script " + p.erreurs.join(" | ")); await ctx.close(); });

/* ---------- 9b. aide au premier lancement et boutons ajoutés (outil Ennemi) ---------- */
test("aide au démarrage, « Maintenant », copie des horaires", async T => {
 const c = await T.b.newContext({viewport:{width:1500, height:900}, permissions:["clipboard-read","clipboard-write"]}); await c.route(/geopf\.fr|tile\.openstreetmap\.org/, r => r.fulfill({status:200, contentType:"image/png", body:PIXEL}));
 const p = await page(c, T); await p.goto(T.base + "ennemi.html?mode=planification"); await prets(p);
 T.ok(await p.isVisible("#cgTuto"), "l'aide s'affiche au premier lancement"); await p.click("#cgTutoOk"); T.ok(!(await p.isVisible("#cgTuto")), "elle se ferme");
 await p.reload(); await prets(p); T.ok(!(await p.isVisible("#cgTuto")), "elle ne revient pas");
 T.ok(await p.locator("#copyH").count() === 1, "bouton « Copier les horaires » présent");
 const q = await page(c, T); await q.goto(T.base + "ennemi.html?mode=conduite"); await prets(q); T.ok(await q.locator("#clockNow").count() === 1 && !(await q.isVisible("#cgTuto")), "bouton « Maintenant » présent (aide déjà vue)");
 T.ok(p.erreurs.length === 0 && q.erreurs.length === 0, "aucune erreur de script"); await c.close(); });

/* ---------- socle commun : « Aller à » en MGRS seul, noms de fichiers sans accents, navigation et couleur de l'outil terrain ---------- */
test("socle commun : Aller à MGRS seul, noms de fichiers, navigation (PC)", async T => {
 const ctx = await contexte(T, false), p = await page(ctx, T);
 await p.goto(T.base + "index.html"); await prets(p); await p.waitForTimeout(800);
 const c0 = await p.evaluate(() => map.getCenter().toArray());
 for (const dec of ["47.26 -0.07", "47,26 ; -0,07", "47°15'N 0°04'O"]) {
  await p.fill(".cg-aller input", dec); await p.press(".cg-aller input", "Enter"); await p.waitForTimeout(300);
  const st = await p.textContent("#status");
  T.ok(/^Saisissez une coordonnée MGRS \(ex\. \d{1,2}[C-X] [A-Z]{2} \d{5} \d{5}\)/.test(st) && await p.evaluate(() => document.getElementById("status").classList.contains("err")), "« Aller à » refuse « " + dec + " » avec un exemple MGRS (" + st.slice(0, 70) + ")"); }
 T.ok(JSON.stringify(await p.evaluate(() => map.getCenter().toArray())) === JSON.stringify(c0), "coordonnées décimales : la carte n'a pas bougé");
 const cible = await p.evaluate(() => CG.mgrs(-0.2, 47.3));
 await p.fill(".cg-aller input", cible); await p.press(".cg-aller input", "Enter"); await p.waitForTimeout(2500);
 T.ok(/^Point MGRS – /.test(await p.textContent("#status")), "« Aller à » accepte le MGRS " + cible);
 T.ok(await p.evaluate(() => { const c = map.getCenter(); return Math.abs(c.lng + 0.2) < 0.01 && Math.abs(c.lat - 47.3) < 0.01; }), "la carte est centrée sur le point MGRS");
 // noms de fichiers : accents retirés proprement (NFD puis diacritiques), ligatures développées
 const noms = await p.evaluate(() => [CG.nomFichier("Zone Évreux – côte d'Œuf à Saint-Étienne"), CG.nomFichier("Forêt de l'Aïgoual, ça"), CG.nomFichier("  "), CG.nomFichier("Ñandú œuvre")]);
 T.ok(JSON.stringify(noms) === JSON.stringify(["Zone_Evreux_cote_d_OEuf_a_Saint-Etienne", "Foret_de_l_Aigoual_ca", "zone", "Nandu_oeuvre"]), "CG.nomFichier sans accent cassé (" + noms.join(" | ") + ")");
 await p.setInputFiles("#imp", DEMO); await p.waitForFunction(() => /Zone «.*chargée/.test(document.getElementById("status").textContent), null, T_MAP);
 await p.evaluate(() => { G.nom = "Écluse à Pré-Œil"; });
 const [dl] = await Promise.all([p.waitForEvent("download"), p.evaluate(() => document.getElementById("exp").click())]);
 T.ok(dl.suggestedFilename() === "terrain-Ecluse_a_Pre-OEil.json", "export : nom de fichier sans accents (" + dl.suggestedFilename() + ")");
 // navigation : Glossaire · Aide · Accueil · Ennemi · Radars · Implantation
 const liens = await p.evaluate(() => [...document.querySelectorAll("#liensNav a")].map(a => [a.textContent, a.getAttribute("href")]));
 T.ok(JSON.stringify(liens.map(l => l[0])) === JSON.stringify(["Glossaire", "Aide", "Accueil", "Ennemi", "Radars", "Implantation"]), "ligne de navigation de l'outil terrain (" + liens.map(l => l[0]).join(" · ") + ")");
 T.ok(["app.html", "ennemi.html", "radars.html", "implantation.html"].every(h => liens.some(l => l[1] === h)), "liens vers l'accueil et les autres outils");
 await p.evaluate(() => document.querySelector('.ptabs button[data-k="zone"]').click());
 await p.click("#glossBtn"); T.ok(/OAKOC/.test(await p.textContent("#cgGloss")) && /SLOW-GO/.test(await p.textContent("#cgGloss")), "le glossaire s'ouvre (OAKOC, SLOW-GO expliqués)");
 await p.keyboard.press("Escape"); T.ok(await p.locator("#cgGloss").count() === 0, "Échap ferme le glossaire");
 await p.click("#aideBtn"); T.ok(await p.isVisible("#cgTuto"), "« Aide » ouvre l'aide"); await p.click("#cgTutoOk");
 T.ok(await p.evaluate(() => getComputedStyle(document.getElementById("go")).backgroundColor) === "rgb(43, 95, 217)", "bouton principal en --accent (bleu)");
 T.ok(p.erreurs.length === 0, "aucune erreur de script " + p.erreurs.join(" | ")); await ctx.close(); });

/* ---------- panneau de commande unique (CG.panneau), banc tests/panneau-demo.html ---------- */
test("socle commun : panneau de commande unique, repliable, en haut ou à gauche", async T => {
 const ctx = await contexte(T, false), p = await page(ctx, T);
 await p.goto(T.base + "tests/panneau-demo.html"); await p.waitForFunction(() => map.loaded()); await p.waitForTimeout(400);
 const m = () => p.evaluate(() => { const e = document.getElementById("panel"), r = e.getBoundingClientRect(), c = map.getContainer().getBoundingClientRect(), cv = map.getCanvas();
  return {g:e.classList.contains("cgp-gauche"), h:e.classList.contains("cgp-haut"), rep:e.classList.contains("cgp-replie"), pw:Math.round(r.width), ph:Math.round(r.height), pr:Math.round(r.right), pb:Math.round(r.bottom),
   cl:Math.round(c.left), ct:Math.round(c.top), cw:Math.round(c.width), ch:Math.round(c.height), vw:cv.clientWidth, vh:cv.clientHeight, titre:document.querySelector(".cgp-titre").textContent,
   pli:document.querySelector(".cgp-plier").getBoundingClientRect().width > 20 && getComputedStyle(document.querySelector(".cgp-plier")).visibility === "visible"}; });
 let a = await m();
 T.ok(a.g && !a.h && !a.rep, "à gauche par défaut");
 T.ok(a.cl === a.pr && a.ct === 0 && a.vw === a.cw && a.vh === a.ch, "à gauche : la carte commence après le panneau et son canevas suit (" + JSON.stringify(a) + ")");
 await p.click(".cgp-pos"); await p.waitForTimeout(300); a = await m();
 T.ok(a.h && !a.g, "bouton de place : en haut, jamais les deux");
 T.ok(a.ct === a.pb && a.cl === 0 && a.vw === a.cw && a.vh === a.ch && a.pw === 1500, "en haut : bandeau sur toute la largeur, carte dessous redimensionnée (" + JSON.stringify(a) + ")");
 await p.click(".cgp-plier"); await p.waitForTimeout(300); a = await m();
 T.ok(a.rep && a.h && a.ph <= 50 && a.titre === "Démonstration" && a.pli && a.ct === a.pb && a.vh === a.ch, "replié en haut : fine barre avec le nom et « Déplier », carte agrandie (" + a.ph + " px)");
 T.ok(!(await p.isVisible(".cgp-corps")) && !(await p.isVisible(".cgp-pos")), "replié : commandes masquées");
 await p.click(".cgp-plier"); await p.click(".cgp-pos"); await p.click(".cgp-plier"); await p.waitForTimeout(300); a = await m();
 T.ok(a.rep && a.g && a.pw <= 50 && a.pli && a.cl === a.pr && a.vw === a.cw, "replié à gauche : fine colonne (" + a.pw + " px), carte agrandie");
 await p.screenshot({path:path.join(OUT, "panneau-replie-gauche.png")});
 const ev = await p.evaluate(() => ev.length); T.ok(ev >= 4, "événement « cg-panneau » à chaque changement (" + ev + ")");
 await p.reload(); await p.waitForFunction(() => map.loaded()); await p.waitForTimeout(400); a = await m();
 T.ok(a.rep && a.g && a.cl === a.pr, "état replié et place mémorisés après rechargement");
 await p.click(".cgp-plier"); await p.click(".cgp-pos"); await p.waitForTimeout(300); await p.screenshot({path:path.join(OUT, "panneau-haut.png")});
 await p.evaluate(() => localStorage.setItem("cg-panneau-demo", "{illisible")); await p.reload(); await p.waitForFunction(() => map.loaded()); a = await m();
 T.ok(a.g && !a.rep, "mémoire illisible : valeurs par défaut, sans erreur");
 // téléphone : feuille du bas repliable, pas de choix de place
 const tc = await contexte(T, true), q = await page(tc, T); await q.goto(T.base + "tests/panneau-demo.html"); await q.waitForFunction(() => map.loaded()); await q.waitForTimeout(400);
 const s0 = await q.evaluate(() => { const r = document.getElementById("panel").getBoundingClientRect(); return {bas:Math.round(innerHeight - r.bottom), h:Math.round(r.height), pos:getComputedStyle(document.querySelector(".cgp-pos")).display, mb:Math.round(map.getContainer().getBoundingClientRect().bottom), top:Math.round(r.top)}; });
 T.ok(s0.bas === 0 && s0.h > 100 && s0.pos === "none" && Math.abs(s0.mb - s0.top) <= 1, "téléphone : feuille du bas, sans bouton de place, carte au-dessus (" + JSON.stringify(s0) + ")");
 await q.tap(".cgp-plier"); await q.waitForTimeout(300);
 const s1 = await q.evaluate(() => Math.round(document.getElementById("panel").getBoundingClientRect().height));
 T.ok(s1 < 70 && await q.isVisible(".cgp-plier"), "téléphone : feuille repliée en barre (" + s1 + " px), « Déplier » visible");
 T.ok(await q.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), "téléphone : pas de défilement horizontal");
 await q.screenshot({path:path.join(OUT, "panneau-telephone-replie.png")});
 const r = await page(tc, T); await r.goto(T.base + "tests/panneau-demo.html?feuille=page"); await r.waitForFunction(() => map.loaded());
 T.ok(await r.evaluate(() => getComputedStyle(document.querySelector(".cgp-tete")).display === "none" && map.getContainer().style.bottom === ""), "feuille:\"page\" : le module laisse la feuille de la page");
 T.ok(p.erreurs.length + q.erreurs.length + r.erreurs.length === 0, "aucune erreur de script " + p.erreurs.concat(q.erreurs, r.erreurs).join(" | ")); await ctx.close(); await tc.close(); });

/* ---------- 10. application installable et hors ligne ---------- */
test("application : manifeste, icônes et hors ligne", async T => {
 // sw.js : tous les fichiers du site (pages, scripts, données, icônes) sont dans la liste mise en cache
 const sw = fs.readFileSync(path.join(H.ROOT, "sw.js"), "utf8"), LOCAL = JSON.parse(sw.match(/const LOCAL = (\[[^\]]*\])/)[1]);
 const site = fs.readdirSync(H.ROOT).filter(f => /\.(html|js|json|png|webmanifest)$/.test(f) && f !== "sw.js").concat(["lib/maplibre-gl.js", "lib/maplibre-gl.css"]);
 T.ok(site.every(f => LOCAL.includes(f)) && LOCAL.every(f => fs.existsSync(path.join(H.ROOT, f))), "sw.js : liste des fichiers à jour (manquants : " + site.filter(f => !LOCAL.includes(f)).join(", ") + " ; absents : " + LOCAL.filter(f => !fs.existsSync(path.join(H.ROOT, f))).join(", ") + ")");
 const ctx = await T.b.newContext({...PHONE}); const p = await page(ctx, T); await p.goto(T.base + "app.html");
 await p.evaluate(() => navigator.serviceWorker.ready); await p.waitForTimeout(3500);
 const m = await p.evaluate(async () => { const j = await (await fetch("manifest.webmanifest")).json(); const r = []; for (const i of j.icons) r.push((await fetch(i.src)).status); return {name:j.name, start:j.start_url, r}; });
 T.ok(m.start === "./app.html" && m.r.every(x => x === 200), "manifeste et icônes");
 T.ok(await p.evaluate(() => !!navigator.serviceWorker.controller), "service worker actif");
 const cache = await p.evaluate(async () => (await (await caches.open((await caches.keys())[0])).keys()).map(r => r.url));
 T.ok(cache.some(u => /implantation\.html/.test(u)) && cache.some(u => /radars\.html/.test(u)) && cache.some(u => /moteur-radar\.js/.test(u)), "les outils Implantation et Radars sont en cache");
 T.ok(["ennemi.html", "rendu-lisse.js", "rendu-ennemi.js", "moteur-ennemi.js", "doctrine.js"].every(f => cache.some(u => u.endsWith("/" + f))), "l'outil Ennemi et ses scripts (dont rendu-lisse.js) sont en cache");
 await ctx.setOffline(true); const e = await page(ctx, T); await e.goto(T.base + "ennemi.html"); await e.waitForTimeout(1500);
 T.ok((await e.title()) === "Ennemi" && e.erreurs.length === 0, "l'outil Ennemi s'ouvre hors ligne, sans erreur " + e.erreurs.join(" | ")); await ctx.setOffline(false);
 await ctx.setOffline(true); const q = await page(ctx, T); await q.goto(T.base + "implantation.html"); await q.waitForTimeout(1500);
 T.ok((await q.title()) === "Implantation", "l'outil s'ouvre hors ligne");
 const r = await page(ctx, T); await r.goto(T.base + "radars.html"); await r.waitForTimeout(1500); T.ok((await r.title()) === "Radars" && r.erreurs.length === 0, "l'outil Radars s'ouvre hors ligne, sans erreur " + r.erreurs.join(" | ")); await ctx.close(); });

/* ---------- lancement ---------- */
(async () => {
 const filtre = process.argv[2], {server, base} = await H.serveur(), b = await H.navigateur(); let n = 0;
 for (const t of tests) { if (filtre && !t.nom.toLowerCase().includes(filtre.toLowerCase())) continue; n++;
  const T = {b, base, pages:[], ok:(c, m) => { if (!c) { echecs.push(t.nom + " : " + m); console.log("   ✗ " + m); } else if (process.env.VERBEUX) console.log("   ✓ " + m); }};
  const t0 = Date.now(); process.stdout.write("• " + t.nom + "\n");
  try { await t.fn(T); } catch(e) { echecs.push(t.nom + " : EXCEPTION " + e.message.split("\n")[0]); console.log("   ✗ exception : " + e.message.split("\n")[0]); }
  for (const p of T.pages) { try { const e = await p.evaluate(() => { const b = document.getElementById("cgErr"); return b && b.textContent; }); if (e) T.ok(false, "bannière d'erreur visible : " + e); } catch(e) {} }
  for (const p of T.pages) { try { await p.screenshot({path:path.join(OUT, t.nom.replace(/[^\wà-ü]+/g, "_").slice(0, 50) + "-" + T.pages.indexOf(p) + ".png")}); } catch(e) {} }
  console.log("   (" + Math.round((Date.now() - t0)/1000) + " s)"); }
 await b.close(); server.close();
 console.log("\n" + (echecs.length ? "ÉCHECS (" + echecs.length + ") :\n - " + echecs.join("\n - ") : "Tous les tests passent (" + n + " scénarios)."));
 process.exit(echecs.length ? 1 : 0);
})();
