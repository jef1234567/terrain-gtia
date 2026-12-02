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
const px = (p, u, v) => p.evaluate(([u, v]) => { const d = typeof RD !== "undefined" && typeof MODE !== "undefined" && MODE === "radar" ? RD : G, b = d.b, q = map.project([b.w + (b.e - b.w)*u, b.n - (b.n - b.s)*v]), m = map.getContainer().getBoundingClientRect(); return [q.x + m.left, q.y + m.top]; }, [u, v]);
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

/* ---------- 3 bis. échelon Division (ennemi.html, démonstration Division 120 × 40 km) : planification par vagues, conduite, export ---------- */
// gel = plus long intervalle entre deux battements d'une minuterie de 10 ms pendant le calcul (page tenue par le calcul)
const mesureGel = (p, preparer) => p.evaluate(src => new Promise(res => { let der = performance.now(), max = 0; const t0 = performance.now();
 const id = setInterval(() => { const t = performance.now(); max = Math.max(max, t - der); der = t; if (!ATTENTE && calmeEnnemi()) { clearInterval(id); res({max:Math.round(max), total:Math.round(t - t0)}); } }, 10);
 (0, eval)(src)(); }), "(" + preparer.toString() + ")");
test("ennemi Division : vagues, échelonnement, conduite sur 120 km, export (PC)", async T => {
 const ctx = await contexte(T, false, {viewport:{width:1600, height:950}}), p = await page(ctx, T);
 await p.goto(T.base + "ennemi.html?mode=planification"); await prets(p); await p.click("#demoDivBtn");
 await p.waitForFunction(() => typeof G !== "undefined" && G && G.echelon === "DIV" && /Zone Division/.test(document.getElementById("status").textContent), null, T_MAP); await calme(p);
 T.ok(await p.evaluate(() => D.echelon === "DIV" && /FICTIF/.test(D.source) && CLASSES().join() === "chenille,roue,logistique" && G.n === 240 && G.ny === 80), "zone Division ouverte : doctrine Division FICTIVE, trois classes, grille 240 × 80");
 // quatre unités sur trois vagues, départ du scénario à 04:00 (saisie par le code de la page, comme un clic sur la carte)
 const g1 = await mesureGel(p, () => { const ll = (x, y) => [G.b.w + x/120*(G.b.e - G.b.w), G.b.s + y/40*(G.b.n - G.b.s)];
  const s = curSc(); snap(); s.heure_depart = "04:00"; s.unites = [];
  for (const [t, d, o, v] of [["bde-meca", [20, 37], [30, 3], "e1"], ["bde-chars", [60, 37], [55, 3], "e1"], ["rgt-moto", [22, 38], [32, 4], "e1"], ["grpt-log", [60, 38], [55, 6], "reserve"]])
   s.unites.push(Object.assign(nouvelleUnitePlanif(t, s), {depart:ll(...d), objectifs:[ll(...o)], vague:v}));
  ET.nos_positions.push({id:"a1", nom:"PC 1", lonlat:ll(50, 10)}); UI.couches.ter = true; UI.u = s.unites[2].id; apresSaisie(); });
 console.log("   gel planification Division (4 unités) : " + g1.max + " ms, temps total " + g1.total + " ms");
 T.ok(g1.max < 1000, `planification Division : aucun gel d'une seconde (plus long ${g1.max} ms, total ${g1.total} ms)`);
 // la vague se choisit dans la fiche de l'unité : le régiment passe en second échelon
 await p.click(".tabs button[data-tab=sai]"); await p.selectOption("#uVague", "e2"); await calme(p);
 const r = await p.evaluate(() => { const s = curSc(); return {u:Object.values(RP.unites).map(x => [x.ue.id, x.ue.vague, x.ue.heure_depart_min, x.axes.length, x.hor ? x.hor.jalons.length : 0]), v:s.unites.map(u => u.vague), dec:D.echelonnement.vagues.map(v => [v.id, v.decalage_min])}; });
 const dec = Object.fromEntries(r.dec);
 T.ok(r.v.join() === "e1,e1,e2,reserve" && r.u.every(x => x[3] >= 1 && x[4] >= 2) && r.u.every(x => x[2] === 240 + dec[x[1]]), "vague choisie dans la fiche ; axes et horaires des quatre unités, départs décalés selon la vague (" + JSON.stringify(r.u) + ")");
 await p.click(".tabs button[data-tab=res]"); await p.waitForTimeout(300);
 const ech = await p.evaluate(() => { const t = document.getElementById("tabEch"); return t ? {lignes:t.querySelectorAll("tr").length, txt:t.textContent} : null; });
 T.ok(ech && ech.lignes === 4 && /premier échelon/.test(ech.txt) && /second échelon/.test(ech.txt) && /réserve/.test(ech.txt) && /\d{2}:\d{2}/.test(ech.txt), "tableau d'échelonnement : trois vagues avec heures de départ, tête et queue");
 const et = await p.evaluate(() => { const L = RE.etiquettesPlacees(map).map(e => e.box), chev = [];   // box = [x0, y0, x1, y1] en px
  for (let i = 0; i < L.length; i++) for (let j = 0; j < i; j++) { const a = L[i], b = L[j]; if (a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3]) chev.push([i, j]); }
  return {n:L.length, chev:chev.length}; });
 T.ok(et.n >= 4 && et.chev === 0, `étiquettes de la carte sans chevauchement (${et.n} étiquettes)`);
 await p.screenshot({path:path.join(OUT, "ennemi-div-planification.png")});
 // export .json avec la référence de la zone Division, puis réimport dans une autre page
 const [dl] = await Promise.all([p.waitForEvent("download"), p.click("#exp")]); await dl.saveAs(path.join(OUT, "ennemi-div.json"));
 const j = JSON.parse(fs.readFileSync(path.join(OUT, "ennemi-div.json"), "utf8"));
 T.ok(j.format === "ennemi-gtia" && j.echelon === "DIV" && j.terrain.echelon === "DIV" && j.terrain.nx === 240 && j.terrain.ny === 80 && j.planification.scenarios[0].unites.map(u => u.vague).join() === "e1,e1,e2,reserve" && !!j.resultats.echelonnement, "export .json : échelon DIV, référence de la zone Division (nx, ny), vagues et échelonnement");
 // conduite : contacts horodatés sur toute la zone, zones à survoler à la maille 500 m
 await p.evaluate(() => choisirMode("conduite")); await calme(p);
 const g2 = await mesureGel(p, () => { const ll = (x, y) => [G.b.w + x/120*(G.b.e - G.b.w), G.b.s + y/40*(G.b.n - G.b.s)];
  snap(); ET.conduite.heure = "10:00"; ET.conduite.unites = []; ET.conduite.contacts = [];
  const u1 = nouvelleUnite(D.unite_par_defaut.chenille, {mode_action:"attaque", en_mouvement:true, scenario_ref:null}); u1.nom = "Ennemi inconnu 1"; ET.conduite.unites.push(u1);
  const u2 = nouvelleUnite(D.unite_par_defaut.roue, {mode_action:"attaque", en_mouvement:true, scenario_ref:null}); u2.nom = "Ennemi inconnu 2"; ET.conduite.unites.push(u2);
  ET.conduite.contacts.push({id:"c1", unite:u1.id, lonlat:ll(10, 30), heure:"09:00", elements_vus:20, note:""}, {id:"c2", unite:u1.id, lonlat:ll(34, 24), heure:"09:40", elements_vus:30, note:""}, {id:"c3", unite:u2.id, lonlat:ll(110, 8), heure:"09:30", elements_vus:12, note:""});
  apresSaisie(); });
 console.log("   gel conduite Division (2 unités, 3 contacts) : " + g2.max + " ms, temps total " + g2.total + " ms");
 T.ok(g2.max < 1000, `conduite Division : aucun gel d'une seconde (plus long ${g2.max} ms, total ${g2.total} ms)`);
 const c = await p.evaluate(() => ({iso:RC.iso && RC.iso.arrivee_min.length, N:G.n*G.ny, z:RC.pres.zones.map(z => [z.niveau, z.rayon_m]), r:D.zones_a_survoler.rayon_m, cl:document.getElementById("clockR").max}));
 T.ok(c.iso === c.N && c.z.length >= 2 && c.z.every(z => z[1] === c.r && ["forte", "moyenne", "faible"].includes(z[0])) && !c.z.every(z => z[0] === "faible"), `conduite : isochrones sur la grille 240 × 80, ${c.z.length} zones à survoler de rayon ${c.r} m (doctrine Division), niveaux gradués`);
 await p.screenshot({path:path.join(OUT, "ennemi-div-conduite.png")});
 const q = await page(ctx, T); await q.goto(T.base + "ennemi.html?mode=planification"); await prets(q);   // la page rouvre seule la zone courante (Division) ; travail vidé avant l'import
 await q.waitForFunction(() => typeof G !== "undefined" && G && G.echelon === "DIV" && calmeEnnemi(), null, T_MAP); await calme(q);
 await q.evaluate(() => { ET.planification.scenarios[0].unites = []; apresSaisie(); }); await calme(q); await q.setInputFiles("#imp", path.join(OUT, "ennemi-div.json"));
 await q.waitForFunction(() => ET.planification.scenarios[0] && ET.planification.scenarios[0].unites.length === 4 && calmeEnnemi(), null, T_MAP); await calme(q);
 T.ok(await q.evaluate(() => ET.planification.scenarios[0].unites.map(u => u.vague).join() === "e1,e1,e2,reserve" && !/autre terrain|différent/i.test(document.getElementById("refWarn").textContent)), "réimport sur la zone Division : vagues reprises, référence de zone reconnue");
 // retour à une zone GTIA : doctrine GTIA (fantassin), pas de vague
 await p.evaluate(() => choisirMode("planification")); await p.click(".tabs button[data-tab=terr]"); await p.click("#demoBtn");
 await p.waitForFunction(() => G && !G.echelon && calmeEnnemi(), null, T_MAP); await calme(p);
 T.ok(await p.evaluate(() => !G.echelon && D.echelon === undefined && CLASSES().includes("fantassin") && !document.getElementById("uVague")), "retour à la zone GTIA : doctrine GTIA (fantassin), pas de choix de vague");
 T.ok(p.erreurs.length + q.erreurs.length === 0, "aucune erreur de script " + p.erreurs.concat(q.erreurs).join(" | ")); await ctx.close(); });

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
 T.ok(Math.abs(await p.evaluate(() => map.getPaintProperty("ov", "raster-opacity")) - 0.7) < 0.01, "opacité par défaut 70 %");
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

/* ---------- échelon Division (outil Terrain) : faits de terrain sur la démonstration, couches, fiche, KML, sous-zone GTIA, gel ----------
   Décision du 01/12/2026 : à l'échelon Division, l'outil Terrain ne donne que des faits. Le scénario vérifie l'ABSENCE de toute déduction
   tactique (couloirs, axes d'approche, fuseaux, MSR, zones clés : couches, réglages, légende, fiche, KML) et la présence des faits
   (obstacles majeurs, compartiments, points hauts avec proéminence et dénivelée), l'échelon dit partout (titre, bandeau, exports). */
test("outil terrain, échelon Division : faits de terrain seulement, sous-zone GTIA, gel (PC)", async T => {
 const ctx = await contexte(T, false, {permissions:["clipboard-read", "clipboard-write"]}); await H.brancherRelief(ctx, H.reliefSynthetique());
 // tâches longues (gel de l'interface) mesurées par le navigateur pendant tout le scénario
 await ctx.addInitScript(() => { window.__gel = []; try { new PerformanceObserver(l => { for (const e of l.getEntries()) window.__gel.push(e.duration); }).observe({type:"longtask", buffered:true}); } catch(e) {} });
 let osm = {elements:[]};   // réponse Overpass de la sous-zone, posée quand son emprise est connue
 await ctx.route(/dresel\.systems|overpass-api\.de|private\.coffee|kumi\.systems/, r => r.fulfill({status:200, contentType:"application/json", body:JSON.stringify(osm)}));
 const p = await page(ctx, T), gel = () => p.evaluate(() => Math.max(0, ...window.__gel)), libre = () => p.waitForFunction(() => G && !BUSY && !ABORT, null, {timeout:120000});
 await p.setViewportSize({width:1600, height:900});
 await p.goto(T.base + "index.html"); await prets(p); await p.waitForTimeout(800);
 T.ok(await p.evaluate(() => document.title === "Analyse terrain GTIA" && document.querySelector("#navOutils .no-marque-t").textContent === "Terrain GTIA"), "échelon GTIA : titre et bandeau d'origine (« Terrain GTIA »)");
 const t0 = Date.now(); await p.setInputFiles("#imp", path.join(H.ROOT, "terrain-div-demo.json"));
 await p.waitForFunction(() => G && G.div && !BUSY, null, {timeout:120000}); const tOuv = Date.now() - t0; await p.waitForTimeout(600);
 const g1 = await gel();
 T.ok(await p.evaluate(() => G.echelon === "DIV" && G.n === 240 && G.ny === 80 && $("echelon").value === "DIV"), "démonstration Division ouverte (240 × 80 mailles), sélecteur sur « Division »");
 T.ok(await p.evaluate(() => document.querySelector("input[name=cls][value=fantassin]").closest("label").style.display === "none" && armes().length === 3 && $("kbdArme").textContent === "1 à 3"), "pas de bouton fantassin (3 classes, touches 1 à 3)");
 // l'échelon Division est dit partout
 const lb = await p.evaluate(() => ({titre:document.title, marque:document.querySelector("#navOutils .no-marque-t").textContent, badge:!!document.querySelector("#navOutils .no-div"),
  intro:getComputedStyle($("introDiv")).display !== "none" && getComputedStyle($("introGtia")).display === "none", fiche:$("ficheBtn").textContent, kml:$("kmlBtn").textContent, h:$("divH").textContent}));
 T.ok(lb.titre === "Analyse terrain Division" && lb.marque === "Terrain Division" && lb.badge && lb.intro && /faits/.test(lb.fiche) && !/couloirs/.test(lb.kml) && /Faits de terrain/.test(lb.h), "échelon Division dit partout : titre, bandeau, aide, rubrique, boutons de synthèse (" + JSON.stringify(lb) + ")");
 T.ok(await p.evaluate(() => $("divBox").style.display === "" && /coupure\(s\) humide\(s\)/.test($("divResume").textContent) && /point\(s\) haut\(s\)/.test($("divResume").textContent) && !/couloir|axe|fuseau|MSR|clé/i.test($("divResume").textContent)), "rubrique « Faits de terrain (Division) » : résumé factuel");
 // aucune déduction tactique : ni réglage, ni case à cocher, ni couche, ni légende
 const abs = await p.evaluate(() => ({reglages:["divNbF", "divSens", "divClasse", "divLB", "divLD", "div-cd", "div-cb", "div-aa", "div-zc", "div-msr", "div-fz"].filter(id => document.getElementById(id)),
  boites:[...document.querySelectorAll("#divBox label")].map(l => l.textContent).filter(t => /couloir|axe|fuseau|MSR|clé|effort/i.test(t)),
  moteur:["lay-corr", "lay-axe"].filter(id => $(id).closest("label").style.display !== "none"),
  kinds:[...new Set(map.getSource("divv")._data.features.map(f => f.properties.k))].sort().join(","), pts:[...new Set(map.getSource("divp")._data.features.map(f => f.properties.k))].sort().join(","),
  ctr:map.getSource("ctrv") ? map.getSource("ctrv")._data.features.filter(f => ["corr", "axe"].includes(f.properties.k)).length : 0, div:Object.keys(G.div).join()}));
 T.ok(!abs.reglages.length && !abs.boites.length && !abs.moteur.length, "aucun réglage ni aucune case de déduction tactique (" + JSON.stringify(abs.reglages.concat(abs.boites, abs.moteur)) + ")");
 T.ok(!/(^|,)(aa|cd|cb|fz|msr|zc)(,|$)/.test(abs.kinds + "," + abs.pts) && !abs.ctr && !/parArme|fuseaux|msr|zonesCles/.test(abs.div), "aucune couche de déduction tactique tracée (traits : " + abs.kinds + " ; étiquettes : " + abs.pts + ")");
 T.ok(["coupure", "crete", "massif", "plan"].every(k => abs.kinds.split(",").includes(k)) && abs.pts.split(",").includes("ph"), "faits tracés : coupure humide, lignes de hauteurs, massifs, plan d'eau, points hauts");
 const vz = await p.evaluate(() => JSON.stringify({l:$("lay-liss").checked, ov:VUEZ.ov && [VUEZ.ov.n, VUEZ.ov.ny], obs:VUEZ.obs && [VUEZ.obs.n, VUEZ.obs.ny], W:[G.W, G.Wy], o:$("lay-ov").checked, b:$("lay-obs").checked}));
 T.ok(/"ov":\[240,80\]/.test(vz), "fond de mobilité rendu sur la grille rectangulaire " + vz);
 // fond de mobilité lisible à 120 km : GO presque transparent, SLOW-GO et NO-GO pleins ; opacité 0,8
 const fond = await p.evaluate(() => { return {op:+$("op").value, a:alphaGO(), leg:$("leg").textContent}; });
 T.ok(fond.op === 0.8 && fond.a === 40 && /presque transparent/.test(fond.leg), "fond de mobilité : GO presque transparent (alpha " + fond.a + "), SLOW-GO et NO-GO accentués, opacité " + fond.op);
 const leg = await p.textContent("#mapLeg");
 T.ok(/Point haut/.test(leg) && /Massif/.test(leg) && !/Couloir|Axe|fuseau|MSR|Zone clé/i.test(leg), "légende sur la carte : faits seulement");
 T.ok(/Plan d'eau majeur/.test(leg) && await p.evaluate(() => map.getSource("divv")._data.features.some(f => f.properties.k === "plan")), "plan d'eau majeur : contour tracé et entrée de légende");
 T.ok(await p.evaluate(() => { const d = $("mapLeg"), f = d.classList.contains("ferme"); d.classList.remove("ferme");
  const sp = [...document.querySelectorAll("#mapLeg .leg-div>span")], ok = sp.length >= 6 && sp.every(s => s.clientWidth > 0 && s.scrollWidth <= s.clientWidth + 1); d.classList.toggle("ferme", f); return ok; }), "légende divisionnaire dépliée : libellés entiers (non tronqués)");
 T.ok(await p.evaluate(() => map.getSource("frame")._data.type === "FeatureCollection" && !map.getSource("frame")._data.features.length), "cadre de la prochaine analyse masqué sur la zone Division ouverte");
 const sw0 = await p.evaluate(() => { const q = map.project([G.b.w, G.b.s]), m = map.getContainer().getBoundingClientRect(), l = $("mapLeg").getBoundingClientRect();
  return {x:q.x + m.left, y:q.y + m.top, leg:[l.left, l.top, l.right, l.bottom], ferme:$("mapLeg").classList.contains("ferme")}; });
 T.ok(sw0.ferme && !(sw0.x >= sw0.leg[0] && sw0.x <= sw0.leg[2] && sw0.y >= sw0.leg[1] && sw0.y <= sw0.leg[3]), "légende repliée à l'ouverture, coin sud-ouest de la zone non masqué " + JSON.stringify(sw0));
 // étiquettes : masquage par collision (MapLibre) ; aucune étiquette affichée n'en recouvre une autre
 const col = await p.evaluate(() => { const L = map.getLayer("divp"), f = map.queryRenderedFeatures({layers:["divp"]}), bx = [];
  for (const x of f) { const q = map.project(x.geometry.coordinates), im = map.style.getImage(x.properties.ic), w = im ? im.data.width/im.pixelRatio : 0, h = im ? im.data.height/im.pixelRatio : 0;
   const a = x.properties.anc; bx.push(a === "bottom" ? [q.x - w/2, q.y - h, q.x + w/2, q.y] : a === "top" ? [q.x - w/2, q.y, q.x + w/2, q.y + h] : a === "left" ? [q.x, q.y - h/2, q.x + w, q.y + h/2] : a === "right" ? [q.x - w, q.y - h/2, q.x, q.y + h/2] : [q.x - w/2, q.y - h/2, q.x + w/2, q.y + h/2]); }
  let rec = 0; for (let i = 0; i < bx.length; i++) for (let j = i + 1; j < bx.length; j++) { const a = bx[i], b = bx[j]; if (a[0] < b[2] - 1 && b[0] < a[2] - 1 && a[1] < b[3] - 1 && b[1] < a[3] - 1) rec++; }
  return {ov:map.getLayoutProperty("divp", "icon-allow-overlap"), ign:map.getLayoutProperty("divp", "icon-ignore-placement"), n:f.length, tot:map.getSource("divp")._data.features.length, rec}; });
 T.ok(col.ov === false && col.ign === false && col.n >= 1 && col.rec === 0, `étiquettes masquées par collision : ${col.n} affichées sur ${col.tot}, ${col.rec} recouvrement(s)`);
 await p.screenshot({path:path.join(OUT, "division-carte.png")});
 // fiche d'un point haut (étiquette PH)
 const k1 = await p.evaluate(() => { const f = map.queryRenderedFeatures({layers:["divp"]}).find(x => x.properties.k === "ph"), q = map.project(f.geometry.coordinates), m = map.getContainer().getBoundingClientRect(); return [q.x + m.left, q.y + m.top - 10]; });
 await p.mouse.click(...k1); await p.waitForTimeout(400);
 const pk1 = await p.evaluate(() => (document.querySelector(".maplibregl-popup") || {}).textContent || "");
 T.ok(/PH\d+ – point haut/.test(pk1) && /Altitude/.test(pk1) && /(Proéminence|versant)/.test(pk1) && /Dénivelée/.test(pk1) && !/candidat|clé/i.test(pk1), "fiche d'un point haut : altitude, proéminence, dénivelée (« " + pk1.slice(0, 90) + " »)");
 await p.keyboard.press("Escape");
 // compartiments, classe roue
 await p.click(".ptabs button[data-k=carte]"); await p.check("#div-ct"); await p.waitForTimeout(300);
 T.ok(await p.evaluate(() => map.getSource("divp")._data.features.some(f => f.properties.k === "ct")), "compartiments de terrain affichés");
 await p.click("#armRow label:nth-child(2)"); await p.waitForTimeout(300);
 T.ok(await p.evaluate(() => cls === "roue" && !map.getSource("divv")._data.features.some(f => ["aa", "msr", "fz", "cd", "cb"].includes(f.properties.k))), "classe roue : toujours aucune déduction tactique");
 await p.screenshot({path:path.join(OUT, "division-roue-compartiments.png")});
 // compartiment touché : fiche sans orientation par rapport à un effort
 const kt = await p.evaluate(() => { const f = map.queryRenderedFeatures({layers:["divp"]}).find(x => x.properties.k === "ct"); if (!f) return null; const q = map.project(f.geometry.coordinates), m = map.getContainer().getBoundingClientRect(); return [q.x + m.left, q.y + m.top]; });
 if (kt) { await p.mouse.click(...kt); await p.waitForTimeout(400); const pt = await p.evaluate(() => (document.querySelector(".maplibregl-popup") || {}).textContent || "");
  T.ok(/Compartiment T\d/.test(pt) && /grand axe/.test(pt) && !/effort|longitudinal|transversal/i.test(pt), "fiche d'un compartiment : grand axe géographique, sans rapport à un effort (« " + pt.slice(0, 80) + " »)"); await p.keyboard.press("Escape"); }
 else T.ok(false, "étiquette de compartiment affichée");
 // fiche de synthèse factuelle, copie
 await p.click(".ptabs button[data-k=synth]"); await p.click("#ficheBtn");
 const fi = await p.inputValue("#ficheTxt");
 T.ok(/^FICHE TERRAIN DIVISION \(FAITS\)/.test(fi) && /proéminence/.test(fi) && /FICTIFS/.test(fi) && !/fantassin/i.test(fi) && !/couloir|fuseau|MSR|zone[s]? cl|axe[s]? d'approche|effort|OAKOC|candidat/i.test(fi) && /Division \(faits\)/.test(await p.textContent("#ficheTitre")), "fiche de synthèse factuelle (points hauts, seuils fictifs ; ni couloir, ni fuseau, ni MSR, ni zone clé, ni effort)");
 await p.click("#ficheCopy"); await p.waitForTimeout(200);
 T.ok(/Copié/.test(await p.textContent("#ficheMsg")) && (await p.evaluate(() => navigator.clipboard.readText())).startsWith("FICHE TERRAIN DIVISION"), "fiche copiée dans le presse-papiers");
 await p.click("#ficheClose");
 const [dl] = await Promise.all([p.waitForEvent("download"), p.click("#kmlBtn")]); await dl.saveAs(path.join(OUT, "division.kml"));
 const kml = fs.readFileSync(path.join(OUT, "division.kml"), "utf8");
 T.ok(/<name>Terrain Division – /.test(kml) && /Obstacles majeurs/.test(kml) && /Points hauts \(proéminence, dénivelée\)/.test(kml) && /Compartiments de terrain/.test(kml) && !/Couloirs|Axes d'approche|Zones clés|MSR|Fuseaux/.test(kml), "export KML : titre « Terrain Division », faits seulement (ni couloirs, ni axes, ni zones clés, ni MSR, ni fuseaux)");
 // titres de la carte en image et de l'impression
 const oi = await p.evaluate(() => { const o = optsImage(); return {titre:o.titre, ligne:o.lignes[0], leg:o.legende.map(l => l[1])}; });
 T.ok(/^Terrain Division – /.test(oi.titre) && /faits de terrain seulement/.test(oi.ligne) && !oi.leg.some(t => /Couloir|Axe|fuseau|MSR|clé/i.test(t)), "carte en image et impression : titre « Terrain Division », légende factuelle (" + oi.leg.join(", ") + ")");
 // rechargement : la zone courante se rouvre avec ses faits de terrain
 await p.reload(); await prets(p); await p.waitForFunction(() => G && G.div && !BUSY, null, {timeout:120000});
 T.ok(await p.evaluate(() => G.echelon === "DIV" && G.div.pointsHauts.length > 0 && document.title === "Analyse terrain Division"), "zone rouverte après rechargement, faits recalculés, titre Division");
 const g2 = await gel();
 // sous-zone GTIA (zoom) : choisie sur la carte, analysée à l'échelon GTIA avec un lien vers la zone Division
 await p.click(".ptabs button[data-k=outil]"); await p.click("#szBtn"); await p.selectOption("#szCote", "10");
 await p.mouse.click(...await px(p, 0.46, 0.35)); await p.waitForTimeout(200);
 const sz = await p.evaluate(() => SZ && {b:SZ.b, c:SZ.c, cote:SZ.cote});
 T.ok(sz && sz.cote === 10 && !(await p.isDisabled("#szGo")) && await p.evaluate(() => map.getSource("szf")._data.geometry.coordinates.length === 5), "sous-zone de 10 km choisie (cadre bleu)");
 const lat = sz.c.lat, w = sz.b.w - 0.01, e = sz.b.e + 0.01;
 osm = {elements:[{type:"way", id:1, tags:{highway:"primary", ref:"N2"}, nodes:[11, 12, 13], geometry:[{lat, lon:w}, {lat:lat + 0.01, lon:sz.c.lng}, {lat, lon:e}]}]};
 await p.click("#szGo");
 await p.waitForFunction(() => /Terminé et enregistré|Échec/.test(document.getElementById("status").textContent) && !ABORT, null, {timeout:180000}); await p.waitForTimeout(500);
 T.ok(/Terminé et enregistré/.test(await p.textContent("#status")), "sous-zone analysée à l'échelon GTIA (" + (await p.textContent("#status")).slice(0, 70) + ")");
 const sous = await p.evaluate(() => { const d = documentTerrain(); return {ech:G.echelon || "GTIA", n:G.n, cell:G.cell, parent:G.parent, v:d.version, dp:d.parent && d.parent.id, sel:$("echelon").value, box:$("parentBox").style.display, div:$("divBox").style.display, fant:document.querySelector("input[name=cls][value=fantassin]").closest("label").style.display}; });
 T.ok(sous.ech === "GTIA" && sous.n === 100 && sous.cell === 100 && sous.sel === "GTIA", "sous-zone : échelon GTIA, 100 × 100 mailles de 100 m");
 T.ok(sous.parent && sous.parent.id === "demo-div" && sous.v === 4 && sous.dp === "demo-div", "lien parent vers la zone Division (document v4)");
 T.ok(sous.box === "" && sous.div === "none" && sous.fant === "", "rappel « sous-zone de … », rubrique divisionnaire masquée, fantassin de retour");
 await p.screenshot({path:path.join(OUT, "division-sous-zone-gtia.png")});
 await p.click(".ptabs button[data-k=zone]"); await p.click("#parentGo"); await p.waitForFunction(() => G && G.echelon === "DIV" && G.div && !BUSY, null, {timeout:120000});
 T.ok(await p.evaluate(() => G.id === "demo-div" && $("echelon").value === "DIV"), "retour à la zone Division");
 const g3 = await gel();
 console.log(`   mesure : ouverture de la démonstration Division avec analyse divisionnaire ${tOuv} ms ; gel maximal (tâche longue) ${Math.round(g1)} ms à l'ouverture, ${Math.round(Math.max(g2, g3))} ms sur tout le scénario`);
 T.ok(Math.max(g1, g2, g3) < 1000, `gel maximal de l'interface < 1 s (${Math.round(Math.max(g1, g2, g3))} ms)`);
 T.ok(p.erreurs.length === 0, "aucune erreur de script " + p.erreurs.join(" | ")); await ctx.close(); });

/* ---------- échelon Division : faits complémentaires (mission 2, 01/12/2026) ----------
   Couches à cocher (relief : teintes hypsométriques, lignes de crête, dénivelée locale, vues à longue portée ; eau : cours d'eau par
   franchissabilité, littoral et zones humides ; réseaux : routes par classe, voies ferrées, gares et triages, nœuds ; infrastructures :
   aérodromes, ports, barrages et zone plus basse que la retenue, lignes électriques ; localités par emprise), légende lisible et sans
   libellé tronqué, étiquettes sans recouvrement (vue d'ensemble de 120 km et littoral au zoom), fiche au clic sur les étiquettes, les traits
   et les mailles, portée réglable, export KML et fiche factuelle. Aucune déduction tactique. Captures tests/out/division-faits-*.png. */
// boîte d'une étiquette de la couche « divp » à l'écran, selon son ancrage
const boiteDivp = () => { const out = []; for (const x of map.queryRenderedFeatures({layers:["divp"]})) { const q = map.project(x.geometry.coordinates), im = map.style.getImage(x.properties.ic), w = im ? im.data.width/im.pixelRatio : 0, h = im ? im.data.height/im.pixelRatio : 0, a = x.properties.anc;
  // ancre de l'icône (center, left, right, top, bottom, top-left… : étiquettes du bord de la zone ancrées vers l'intérieur)
  const x0 = /left/.test(a) ? q.x : /right/.test(a) ? q.x - w : q.x - w/2, y0 = /^top/.test(a) ? q.y : /^bottom/.test(a) ? q.y - h : q.y - h/2;
  out.push({k:x.properties.k, i:x.properties.i, b:[x0, y0, x0 + w, y0 + h]}); } return out; };
test("outil terrain, échelon Division : faits complémentaires, couches, légende, fiches, KML (PC)", async T => {
 const ctx = await contexte(T, false, {acceptDownloads:true}); await H.brancherRelief(ctx, H.reliefSynthetique());
 await ctx.addInitScript(() => { window.__gel = []; try { new PerformanceObserver(l => { for (const e of l.getEntries()) window.__gel.push(e.duration); }).observe({type:"longtask", buffered:true}); } catch(e) {} });
 const p = await page(ctx, T), gel = () => p.evaluate(() => Math.max(0, ...window.__gel));
 await p.setViewportSize({width:1600, height:900});
 await p.goto(T.base + "index.html"); await prets(p); await p.waitForTimeout(500);
 await p.setInputFiles("#imp", path.join(H.ROOT, "terrain-div-demo.json"));
 await p.waitForFunction(() => G && G.div && !BUSY, null, {timeout:120000}); await p.waitForTimeout(600);
 await p.click(".ptabs button[data-k=carte]");
 const IDS = ["div-hyp", "div-cr", "div-cmd", "div-ph", "div-vl", "div-fr", "div-lit", "div-rt", "div-fer", "div-nd", "div-aero", "div-port", "div-bar", "div-ht", "div-loc", "div-ob", "div-ct"];
 const cases = await p.evaluate(ids => ids.map(id => { const e = document.getElementById(id); return e && {id, on:e.checked, t:e.closest("label").textContent.trim()}; }), IDS);
 T.ok(cases.every(Boolean) && !cases.some(c => /couloir|axe|fuseau|MSR|clé|effort/i.test(c.t)), "17 couches factuelles à cocher, aucune déduction tactique (" + cases.filter(Boolean).length + ")");
 T.ok(["div-fr", "div-lit", "div-rt", "div-loc", "div-ob", "div-ph"].every(id => cases.find(c => c.id === id).on) && ["div-hyp", "div-cmd", "div-vl", "div-fer", "div-nd", "div-aero", "div-port", "div-bar", "div-ht"].every(id => !cases.find(c => c.id === id).on), "cochées à l'ouverture : cours d'eau, littoral, routes par classe, localités, obstacles, points hauts (vue d'ensemble lisible)");
 T.ok(await p.evaluate(() => map.getLayoutProperty("roads", "visibility") === "none" && map.getSource("divv")._data.features.some(f => f.properties.k === "route")), "routes par classe à la place du réseau ordinaire");
 const coul = await p.evaluate(() => { const f = map.getSource("divv")._data.features.filter(x => x.properties.k === "coupure"), c = nm => [...new Set(f.filter(x => G.div.coursEau[x.properties.i].nom === nm).map(x => x.properties.c))].join();
  return {riv:c("Rivière de démonstration"), aff:c("Affluent de démonstration"), cot:c("Fleuve côtier de démonstration")}; });
 T.ok(coul.riv === "#c62828" && coul.aff === "#f9a825" && coul.cot === "#c62828", "cours d'eau colorés selon leur franchissabilité : rivière et fleuve côtier rouges (aucune classe sans pont), affluent jaune (logistique) " + JSON.stringify(coul));
 // toutes les couches
 for (const id of IDS) await p.check("#" + id);
 await p.waitForFunction(() => !BUSY, null, T_MAP); await p.waitForTimeout(900);
 const tr = await p.evaluate(() => ({v:[...new Set(map.getSource("divv")._data.features.map(f => f.properties.k))].sort().join(), pt:[...new Set(map.getSource("divp")._data.features.map(f => f.properties.k))].sort().join(),
  f:[...new Set(map.getSource("divf")._data.features.map(f => f.properties.k))].sort().join(), r:["divhyp", "divcmd", "divvl", "divr"].filter(l => map.getLayer(l) && map.getLayoutProperty(l, "visibility") === "visible").join()}));
 T.ok(["aval", "coupure", "cote", "fer", "ht", "ligneCrete", "ouv", "piste", "route"].every(k => tr.v.split(",").includes(k)), "traits : cours d'eau, routes, voies ferrées, lignes électriques, côte, lignes de crête, ouvrages, pistes, zone en aval (" + tr.v + ")");
 T.ok(["aero", "emb", "gare", "loc", "nf", "nr", "ouv", "ph", "port", "triage", "ct"].every(k => tr.pt.split(",").includes(k)), "étiquettes : points hauts, localités, aérodromes, ports, barrages, gares, triages, nœuds, embouchure, compartiments (" + tr.pt + ")");
 T.ok(tr.f === "aero,lagune,marais,port" && tr.r === "divhyp,divcmd,divvl,divr", "surfaces (marais, lagunes, aérodromes, ports) et images (teintes, dénivelée, vues, obstacles) affichées (" + tr.f + " ; " + tr.r + ")");
 // légende : une colonne, libellés entiers, lisible
 const lg = await p.evaluate(() => { const d = $("mapLeg"); d.classList.remove("ferme"); const sp = [...document.querySelectorAll("#mapLeg .leg-div>span")];
  return {n:sp.length, tronques:sp.filter(s => !(s.clientWidth > 0 && s.scrollWidth <= s.clientWidth + 1)).map(s => s.textContent), taille:Math.min(...sp.map(s => parseFloat(getComputedStyle(s).fontSize))), txt:sp.map(s => s.textContent).join(" | ")}; });
 T.ok(lg.n >= 25 && !lg.tronques.length && lg.taille >= 11, `légende divisionnaire : ${lg.n} entrées, aucune tronquée, police ${lg.taille} px (${JSON.stringify(lg.tronques)})`);
 T.ok(/paliers de 50 m/.test(lg.txt) && /Cours d'eau : aucune classe sans pont/.test(lg.txt) && /Cours d'eau : logistique bloquée/.test(lg.txt) && /Autoroute/.test(lg.txt) && /Ligne électrique/.test(lg.txt) && /approx/.test(lg.txt) && !/couloir|axe d'approche|fuseau|MSR|clé/i.test(lg.txt), "légende : paliers, franchissabilité, routes, lignes électriques, zone en aval « approx. », rien de tactique");
 await p.screenshot({path:path.join(OUT, "division-faits-legende.png")});
 await p.evaluate(() => $("mapLeg").classList.add("ferme")); await p.waitForTimeout(300);
 const rec = bx => { let r = 0; for (let i = 0; i < bx.length; i++) for (let j = i + 1; j < bx.length; j++) { const a = bx[i].b, b = bx[j].b; if (a[0] < b[2] - 1 && b[0] < a[2] - 1 && a[1] < b[3] - 1 && b[1] < a[3] - 1) r++; } return r; };
 const b1 = await p.evaluate(`(${boiteDivp.toString()})()`);
 T.ok(b1.length >= 15 && rec(b1) === 0, `vue d'ensemble (120 km), toutes couches : ${b1.length} étiquettes affichées, ${rec(b1)} recouvrement(s)`);
 await p.screenshot({path:path.join(OUT, "division-faits-toutes-couches.png")});
 // fiches au clic : étiquettes
 const clic = async (k, nm) => { const xy = await p.evaluate(([k, nm]) => { const libre = x => { const q = map.project(x.geometry.coordinates); return !map.queryRenderedFeatures([[q.x - 6, q.y - 6], [q.x + 6, q.y + 6]], {layers:["cuts", "feats", "hp"].filter(l => map.getLayer(l))}).length; };   // hors ouvrage (fiche d'ouvrage prioritaire)
   const f = map.queryRenderedFeatures({layers:["divp"]}).filter(x => x.properties.k === k).find(libre); if (!f) return null;
   const q = map.project(f.geometry.coordinates), m = map.getContainer().getBoundingClientRect(), a = f.properties.anc; return [q.x + m.left + (/left/.test(a) ? 12 : /right/.test(a) ? -12 : 0), q.y + m.top + (/^top/.test(a) ? 8 : /^bottom/.test(a) ? -8 : 0)]; }, [k, nm]);
  if (!xy) return ""; await p.keyboard.press("Escape"); await p.evaluate(() => document.querySelectorAll(".maplibregl-popup").forEach(e => e.remove()));
  await p.mouse.click(...xy); await p.waitForTimeout(350); return p.evaluate(() => (document.querySelector(".maplibregl-popup") || {}).textContent || ""); };
 const fa = await clic("aero"); T.ok(/AD\d/.test(fa) && /Piste .* m/.test(fa) && /(revêtue|herbe)/.test(fa), "fiche d'un aérodrome : pistes, longueur, revêtement (« " + fa.slice(0, 90) + " »)");
 const fl = await clic("loc"); T.ok(/Emprise bâtie d'un seul tenant : [\d,]+ km²/.test(fl) && /classe/.test(fl), "fiche d'une localité : nom, emprise, classe (« " + fl.slice(0, 90) + " »)");
 const fo = await clic("ouv"); T.ok(/(Barrage|Seuil)/.test(fo) && (/Seuil/.test(fo) || (/APPROXIMATIF/.test(fo) && /Cote du plan d'eau/.test(fo))), "fiche d'un barrage ou d'un seuil (cote, zone plus basse APPROXIMATIVE) (« " + fo.slice(0, 90) + " »)");
 const fg = await clic("gare"); T.ok(/Gare/.test(fg), "fiche d'une gare");
 const fn = await clic("nr"); T.ok(/Nœud routier NR\d+/.test(fn) && /\d branches/.test(fn) && /fictif/.test(fn), "fiche d'un nœud routier : nombre de branches, rayon fictif (« " + fn.slice(0, 90) + " »)");
 // fiches au clic : traits (route, rivière) et maille (zone plus basse que la retenue)
 await p.keyboard.press("Escape"); await p.evaluate(() => document.querySelectorAll(".maplibregl-popup").forEach(e => e.remove()));
 const clicLL = async (x, y) => { const xy = await p.evaluate(([x, y]) => { const b = G.b, q = map.project([b.w + x/120*(b.e - b.w), b.s + y/40*(b.n - b.s)]), m = map.getContainer().getBoundingClientRect(); return [q.x + m.left, q.y + m.top]; }, [x, y]);
  await p.evaluate(() => document.querySelectorAll(".maplibregl-popup").forEach(e => e.remove())); await p.mouse.click(...xy); await p.waitForTimeout(350); return p.evaluate(() => (document.querySelector(".maplibregl-popup") || {}).textContent || ""); };
 await p.uncheck("#div-hyp"); await p.uncheck("#div-cmd"); await p.uncheck("#div-vl"); await p.waitForTimeout(400);
 const fr = await clicLL(110, 8); T.ok(/Autoroute/.test(fr) && /km/.test(fr), "fiche d'un tronçon d'autoroute (« " + fr.slice(0, 80) + " »)");
 const fe = await clicLL(33, 15 + 2.5*Math.sin(2*Math.PI*33/40)); T.ok(/Rivière de démonstration/.test(fe) && /Ponts \(4\)/.test(fe) && /Gués \(0\)/.test(fe) && /seuil/.test(fe), "fiche de la rivière : verdict par classe et inventaire (4 ponts, 0 gué, seuil) (« " + fe.slice(0, 60) + " »)");
 const zc = await p.evaluate(() => { const o = G.div.infra.ouvrages.find(x => x.aval && x.aval.cells.length);   // maille de la zone hors de tout trait ou étiquette
  const c = o.aval.cells.find(c => { const q = map.project(cellLL(c)); return !map.queryRenderedFeatures([[q.x - 8, q.y - 8], [q.x + 8, q.y + 8]]).some(f => /^(div|riv|cuts|feats|hp)/.test(f.layer.id) && !/^div(hyp|cmd|vl|r)$/.test(f.layer.id)); }), [lon, lat] = cellLL(c); return AD.posKm(lon, lat); });   // contour de la zone basse compris : il a sa propre fiche (celle du barrage)
 const fz = await clicLL(...zc); T.ok(/Plus bas que la retenue du barrage/.test(fz) && /approximatif/.test(fz) && /Palier d'altitude/.test(fz) && /dénivelée locale/.test(fz) && /Vue à longue portée/.test(fz), "fiche d'une maille : palier, dénivelée locale, vue à longue portée, zone plus basse que la retenue (approximatif) (« " + fz.slice(-160) + " »)");
 // littoral au zoom : delta, marais, lagune, port, sans recouvrement d'étiquettes
 await p.keyboard.press("Escape"); await p.evaluate(() => { document.querySelectorAll(".maplibregl-popup").forEach(e => e.remove()); const b = G.b, ll = (x, y) => [b.w + x/120*(b.e - b.w), b.s + y/40*(b.n - b.s)]; map.fitBounds([ll(104, 30), ll(120, 40)], {duration:0, padding:{left:400, right:40, top:60, bottom:40}}); });
 await p.waitForTimeout(1200);
 const b2 = await p.evaluate(`(${boiteDivp.toString()})()`);
 T.ok(b2.some(x => x.k === "emb") && b2.some(x => x.k === "port") && rec(b2) === 0, `littoral au zoom : embouchure (delta) et port étiquetés, ${b2.length} étiquettes, ${rec(b2)} recouvrement(s)`);
 const fm = await clicLL(113.6, 37.4); T.ok(/Zone humide : marais/.test(fm) || /Delta/.test(fm) || /Fleuve côtier/.test(fm), "fiche dans le delta (marais, delta ou bras) (« " + fm.slice(0, 70) + " »)");
 await p.evaluate(() => document.querySelectorAll(".maplibregl-popup").forEach(e => e.remove()));
 await p.screenshot({path:path.join(OUT, "division-faits-littoral.png")});
 // portée des vues à longue portée réglable
 await p.click(".ptabs button[data-k=carte]"); await p.fill("#divPortee", "10"); await p.dispatchEvent("#divPortee", "change");
 await p.waitForFunction(() => G.div && G.div.vuesLongues.portee_m === 10000 && !BUSY, null, {timeout:60000});
 T.ok(await p.evaluate(() => P.division.portee_vue_longue_m === 10000 && /"portee_vue_longue_m": 10000/.test($("params").value) && $("div-vl").checked), "portée des vues à longue portée réglée à 10 km (paramètres mis à jour)");
 await p.fill("#divPortee", "500"); await p.dispatchEvent("#divPortee", "change"); await p.waitForTimeout(300);
 T.ok(await p.evaluate(() => P.division.portee_vue_longue_m === 10000 && /Portée refusée/.test($("status").textContent)), "portée hors bornes refusée");
 // export KML et fiche factuelle
 await p.evaluate(() => { const b = G.b; map.fitBounds([[b.w, b.s], [b.e, b.n]], {duration:0, padding:{left:400, right:40, top:60, bottom:40}}); });
 await p.click(".ptabs button[data-k=synth]");
 const [dl] = await Promise.all([p.waitForEvent("download"), p.click("#kmlBtn")]); await dl.saveAs(path.join(OUT, "division-faits.kml"));
 const kml = fs.readFileSync(path.join(OUT, "division-faits.kml"), "utf8");
 const dossiers = ["Relief – paliers hypsométriques de 50 m", "Relief – lignes de crête", "Relief – dénivelée locale", "Vues à longue portée (10 km", "Cours d'eau par franchissabilité", "Littoral et zones humides", "Routes par classe", "Voies ferrées, gares, triages", "Nœuds routiers", "Aérodromes et pistes", "Ports", "Barrages, seuils, digues", "Lignes électriques de 60 kV et plus", "Localités par emprise"];
 T.ok(dossiers.every(d => kml.includes("<name>" + d)) && /APPROXIMATIF/.test(kml) && /Delta – Fleuve côtier/.test(kml) && /Gare de Ville-Centre/.test(kml) && !/Couloirs|Axes d'approche|Zones clés|MSR|Fuseaux/.test(kml), "KML : un dossier par fait complémentaire (" + dossiers.filter(d => !kml.includes("<name>" + d)).join(", ") + " manquant(s)), zone en aval APPROXIMATIVE, rien de tactique");
 const [dn] = await Promise.all([p.waitForEvent("download"), p.click("#nvgBtn")]); await dn.saveAs(path.join(OUT, "division-faits.nvg"));
 const nvg = fs.readFileSync(path.join(OUT, "division-faits.nvg"), "utf8");
 const xmlOk = await p.evaluate(t => { const d = new DOMParser().parseFromString(t, "application/xml"); return !d.getElementsByTagName("parsererror").length && d.documentElement.localName === "nvg" && d.documentElement.getAttribute("version") === "2.0.2" && d.documentElement.namespaceURI === "https://tide.act.nato.int/schemas/2012/10/nvg"; }, nvg);
 T.ok(xmlOk && dossiers.every(d => nvg.includes('<g label="' + d)) && /<polygon points="/.test(nvg) && /<point x="/.test(nvg) && /<polyline points="/.test(nvg) && !/NaN|undefined|Infinity/.test(nvg) && !/Couloirs|Axes d'approche|Zones clés|MSR|Fuseaux/.test(nvg), "NVG 2.0.2 bien formé : mêmes calques que le KML (un groupe par calque), points, lignes, polygones");
 await p.click(".ptabs button[data-k=synth]"); await p.click("#ficheBtn");
 const fi = await p.inputValue("#ficheTxt");
 T.ok(["Paliers hypsométriques", "Lignes de crête", "Dénivelée locale", "Vues à longue portée (10 km)", "LITTORAL ET ZONES HUMIDES", "INFRASTRUCTURES", "Localités de", "Nœuds routiers", "Voies ferrées"].every(t => fi.includes(t)) && !/couloir|fuseau|MSR|zone[s]? cl|axe[s]? d'approche|effort|candidat/i.test(fi), "fiche factuelle : relief, littoral, infrastructures, localités, réseaux ; aucune déduction tactique");
 await p.click("#ficheClose");
 const oi = await p.evaluate(() => optsImage().legende.map(l => l[1]).join(" | "));
 T.ok(/Localités par emprise/.test(oi) && /Lignes électriques/.test(oi) && /Routes par classe/.test(oi) && !/Teintes hypsométriques/.test(oi) && /Vues à longue portée/.test(oi), "carte en image : légende des seules couches cochées (teintes décochées, vues recochées par le réglage de portée) (" + oi + ")");
 const g = await gel(); T.ok(g < 1000, `gel maximal de l'interface < 1 s (${Math.round(g)} ms)`);
 T.ok(p.erreurs.length === 0, "aucune erreur de script " + p.erreurs.join(" | ")); await ctx.close(); });

/* Défauts relevés par la vérification indépendante du 01/12/2026 sur l'outil Terrain Division (démonstration, PC 1600 × 900) :
   vocabulaire tactique visible (aide « Modèle et paramètres », outil « Couloir A→B »), export .json avec couloirs et axes, obstacles majeurs
   sans fiche propre, pont dessiné sur le nom d'une localité (et clic qui ouvrait le pont), étiquette de PH qui sort du cadre à l'ouest,
   légende dépliée qui cache l'ouest de la zone. */
test("outil terrain, échelon Division : vocabulaire, export, fiches des obstacles, étiquettes, légende (PC)", async T => {
 const ctx = await contexte(T, false, {acceptDownloads:true}); await H.brancherRelief(ctx, H.reliefSynthetique());
 const p = await page(ctx, T);
 await p.setViewportSize({width:1600, height:900});
 await p.goto(T.base + "index.html"); await prets(p); await p.waitForTimeout(500);
 await p.setInputFiles("#imp", path.join(H.ROOT, "terrain-div-demo.json"));
 await p.waitForFunction(() => G && G.div && !BUSY, null, {timeout:120000}); await p.waitForTimeout(800);
 // 1. aucun « couloir » ni « axe d'approche » lisible dans le panneau (aide du modèle dépliée), outil et couche A→B nommés « Itinéraire »
 const txt = await p.evaluate(() => { document.querySelector("#panel details").open = true; const t = [...document.querySelectorAll(".ptabs button")].map(b => { b.click(); return $("panel").innerText; }).join("\n");   // texte rendu de chaque onglet (sans le contenu du champ JSON)
  return {t, outil:document.querySelector('.tool[data-tool="couloir"]').textContent, eff:$("clearCl").title, couche:$("lay-cl").closest("label").textContent.trim(), aide:getComputedStyle($("aideCouloirs")).display,
   params:$("params").value}; });
 const mots = (txt.t.match(/[^.\n]*(couloir|axe d'approche|axes d'approche)[^.\n]*/gi) || []);
 T.ok(!mots.length && txt.aide === "none", "panneau Division (aide du modèle dépliée) : ni « couloir » ni « axe d'approche » (" + JSON.stringify(mots.slice(0, 3)) + ")");
 T.ok(txt.outil === "Itinéraire A→B" && txt.couche === "Itinéraires A→B" && /itinéraires A→B/.test(txt.eff), `tracé entre deux points : « ${txt.outil} », couche « ${txt.couche} », « ${txt.eff} »`);
 T.ok(!/largeur_couloir_m|surface_min_couloir_km2|ecart_max_axe_m/.test(txt.params), "« Modèle et paramètres » (JSON) : aucun réglage de couloir ni d'axe");
 await p.evaluate(() => { document.querySelector("#panel details").open = false; });
 // l'outil sert toujours : itinéraire A→B tracé, message et légende de la carte en « itinéraire »
 await p.click(".ptabs button[data-k=carte]").catch(() => {});
 await p.evaluate(() => document.querySelector('.tool[data-tool="couloir"]').click());
 for (const [x, y] of [[20, 35], [100, 35]]) { const xy = await p.evaluate(([x, y]) => { const b = G.b, q = map.project([b.w + x/120*(b.e - b.w), b.s + y/40*(b.n - b.s)]), m = map.getContainer().getBoundingClientRect(); return [q.x + m.left, q.y + m.top]; }, [x, y]);
  await p.mouse.click(...xy); await p.waitForTimeout(400); }
 await p.waitForFunction(() => G.cl.length === 1 && !BUSY, null, T_MAP); await p.waitForTimeout(400);
 const it = await p.evaluate(() => ({info:$("toolInfo").textContent, leg:$("mapLeg").textContent, img:optsImage().legende.map(l => l[1]).join(" | ")}));
 T.ok(/^Itinéraire 1/.test(it.info) && !/couloir/i.test(it.info) && /Itinéraire A→B/.test(it.leg) && !/Couloir/.test(it.leg) && /Itinéraires A→B/.test(it.img), "itinéraire A→B tracé : « " + it.info.slice(0, 70) + "… », légendes sans « couloir »");
 await p.evaluate(() => document.querySelector('.tool[data-tool="info"]').click());
 // 2. export .json de la zone Division : ni couloirs de mobilité, ni axes d'approche, ni leurs réglages
 const [dl] = await Promise.all([p.waitForEvent("download"), p.evaluate(() => $("exp").click())]);
 const fj = path.join(OUT, "division-export.json"); await dl.saveAs(fj); const doc = JSON.parse(fs.readFileSync(fj, "utf8")), kd = Object.values(doc.resultats.par_arme).flatMap(Object.keys);
 T.ok(doc.echelon === "DIV" && !kd.some(k => /couloir|axe/.test(k)) && !/largeur_couloir_m|surface_min_couloir_km2|ecart_max_axe_m|axes_approche|couloirs_mobilite/.test(fs.readFileSync(fj, "utf8")) && doc.resultats.couloirs_AB.length === 1 && doc.couloirs.length === 1,
  "export .json Division : sans couloirs_mobilite, couloirs, axes_approche ni réglages de couloir ou d'axe (itinéraire A→B de l'utilisateur gardé) — clés : " + [...new Set(kd)].join(", "));
 // 3. obstacles majeurs : fiche propre au clic sur le contour (massif, agglomération, plan d'eau, ligne de hauteurs)
 await p.click(".ptabs button[data-k=carte]"); await p.check("#div-ob"); await p.uncheck("#div-ct"); await p.waitForTimeout(600);
 const pop = () => p.evaluate(() => (document.querySelector(".maplibregl-popup") || {}).textContent || "");
 const ferme = () => p.evaluate(() => document.querySelectorAll(".maplibregl-popup").forEach(e => e.remove()));
 const contourLibre = k => p.evaluate(k => { const m = map.getContainer().getBoundingClientRect();
  for (const f of map.getSource("divv")._data.features.filter(f => f.properties.k === k)) for (const c of f.geometry.coordinates) { const q = map.project(c);
   if (q.x < 420 || q.x > m.width - 20 || q.y < 80 || q.y > m.height - 60) continue;
   const r = map.queryRenderedFeatures([[q.x - 7, q.y - 7], [q.x + 7, q.y + 7]]).filter(x => /^(div|cuts|feats|hp|rivhit)/.test(x.layer.id) && !/^div(hyp|cmd|vl|r)$/.test(x.layer.id));
   if (r.length && r.every(x => x.properties.k === k || (k === "agglo" && x.properties.k === "locz"))) return [q.x + m.left, q.y + m.top]; }   // agglomération : contour confondu avec l'emprise de la localité
  return null; }, k);
 await p.check("#div-bar"); await p.waitForTimeout(500);
 for (const [k, re, nom] of [["massif", /^Massif (forestier|de relief) \(obstacle majeur\).*km².*NO-GO : chenillé/, "d'un massif"], ["agglo", /^Agglomération \(obstacle majeur\).*km²/, "d'une agglomération"],
  ["plan", /^Plan d'eau \(obstacle majeur\).*km²/, "d'un plan d'eau"], ["crete", /^Ligne de hauteurs \(obstacle majeur\).*culmine à \d+ m/, "d'une ligne de hauteurs"],
  ["locz", /Emprise bâtie d'un seul tenant : [\d,]+ km²/, "de l'emprise d'une localité"], ["aval", /^Barrage.*Terrain plus bas que cette cote/, "de la zone plus basse que la retenue d'un barrage"]]) {
  await ferme(); await p.evaluate(k => map.setLayoutProperty("divp", "visibility", k === "locz" ? "none" : "visible"), k);   // emprise de localité : son étiquette masquée, pour toucher le contour seul
  const xy = await contourLibre(k);
  if (!xy) { T.ok(false, "contour " + nom + " introuvable à l'écran"); continue; }
  await p.mouse.click(...xy); await p.waitForTimeout(350); const f = await pop();
  T.ok(re.test(f) && !/^Compartiment|^Maille/.test(f), `clic sur le contour ${nom} : fiche propre (« ${f.slice(0, 90)} »)`);
 }
 await p.evaluate(() => map.setLayoutProperty("divp", "visibility", "visible"));
 // fiche de maille dans un massif : dimensions de l'obstacle
 await ferme();
 const xyM = await p.evaluate(() => { const m = G.div.obstacles.massifs[0], r = map.getContainer().getBoundingClientRect();
  const c = m.cells.find(c => { const q = map.project(cellLL(c)); return q.x > 420 && !map.queryRenderedFeatures([[q.x - 8, q.y - 8], [q.x + 8, q.y + 8]]).some(f => /^(div|riv|cuts|feats|hp)/.test(f.layer.id) && !/^div(hyp|cmd|vl|r)$/.test(f.layer.id)); });
  const q = map.project(cellLL(c)); return [q.x + r.left, q.y + r.top]; });
 await p.mouse.click(...xyM); await p.waitForTimeout(350); const fM = await pop();
 T.ok(/massif (forestier|de relief) de [\d,]+ km², ≈ [\d,]+ × [\d,]+ km/.test(fM), "fiche d'une maille dans un massif : nature, surface et dimensions (« " + (fM.match(/Compartiment[^]*?km(?! ²)/) || [""])[0].slice(0, 90) + " »)");
 await ferme();
 // 4. étiquette d'une localité au-dessus des pictogrammes d'ouvrages : le pont ne coupe plus le nom, le clic ouvre la localité
 const couches = await p.evaluate(() => map.getStyle().layers.map(l => l.id));
 T.ok(couches.indexOf("divp") > couches.indexOf("feats") && couches.indexOf("divp") < couches.indexOf("cuts"), "étiquettes des faits dessinées au-dessus des ouvrages, sous les marques de coupure");
 const vc = await p.evaluate(() => { const f = map.queryRenderedFeatures({layers:["divp"]}).find(x => x.properties.k === "loc" && /^Ville-Centre/.test(map.style.getImage(x.properties.ic) ? x.properties.ic.split("-").slice(3).join("-") : ""));
  if (!f) return null; const q = map.project(f.geometry.coordinates), m = map.getContainer().getBoundingClientRect();
  const sous = map.queryRenderedFeatures([[q.x - 20, q.y - 6], [q.x + 20, q.y + 6]], {layers:["feats"]}).map(x => G.feats[x.properties.i].type);
  return {xy:[q.x + m.left, q.y + m.top], sous}; });
 if (!vc) T.ok(false, "étiquette « Ville-Centre » introuvable");
 else { await p.mouse.click(...vc.xy); await p.waitForTimeout(350); const fv = await pop();
  T.ok(/^Ville-Centre/.test(fv) && /Emprise bâtie/.test(fv) && !/^Pont/.test(fv), `clic sur l'étiquette « Ville-Centre » (ouvrages dessous : ${vc.sous.join(", ") || "aucun"}) : fiche de la localité (« ${fv.slice(0, 60)} »)`); }
 await ferme();
 // 5. étiquettes dans le cadre de la zone (vue d'ensemble) : aucune ne dépasse à l'ouest ni à l'est (PH10 sortait sous le panneau)
 await p.evaluate(() => { const b = G.b; map.fitBounds([[b.w, b.s], [b.e, b.n]], {duration:0, padding:{left:400, right:30, top:70, bottom:40}}); }); await p.waitForTimeout(900);
 const bords = await p.evaluate(`(() => { const B = (${boiteDivp.toString()})(), w = map.project([G.b.w, G.b.n]).x, e = map.project([G.b.e, G.b.n]).x;
  return {n:B.length, ph:B.filter(x => x.k === "ph").length, dehors:B.filter(x => x.b[0] < w - 1 || x.b[2] > e + 1).map(x => x.k + (x.i != null ? x.i : "")), panneau:$("panel").getBoundingClientRect().right, ouest:w}; })()`);
 T.ok(bords.n >= 10 && bords.ph >= 5 && !bords.dehors.length && bords.ouest > bords.panneau, `vue d'ensemble : ${bords.n} étiquettes dont ${bords.ph} PH, toutes dans le cadre de la zone (hors cadre : ${bords.dehors.join(", ") || "aucune"})`);
 await p.screenshot({path:path.join(OUT, "division-verif-carte.png")});
 // 6. légende dépliée : la zone est recadrée à droite de la légende (elle en cachait le quart ouest) ; repliée : cadrage d'origine
 const ouvrir = () => p.click("#mapLeg .legc-h");
 await ouvrir(); await p.waitForTimeout(500);
 const lgO = await p.evaluate(() => ({ferme:$("mapLeg").classList.contains("ferme"), droite:$("mapLeg").getBoundingClientRect().right, ouest:map.project([G.b.w, G.b.n]).x + map.getContainer().getBoundingClientRect().left,
  est:map.project([G.b.e, G.b.n]).x + map.getContainer().getBoundingClientRect().left, larg:innerWidth}));
 T.ok(!lgO.ferme && lgO.ouest >= lgO.droite && lgO.est <= lgO.larg, `légende dépliée : zone entière à droite de la légende (ouest à ${Math.round(lgO.ouest)} px, légende jusqu'à ${Math.round(lgO.droite)} px)`);
 await p.screenshot({path:path.join(OUT, "division-verif-legende.png")});
 await ouvrir(); await p.waitForTimeout(500);
 const lgF = await p.evaluate(() => ({ferme:$("mapLeg").classList.contains("ferme"), ouest:map.project([G.b.w, G.b.n]).x, panneau:$("panel").getBoundingClientRect().right}));
 T.ok(lgF.ferme && lgF.ouest > lgF.panneau && lgF.ouest < lgF.panneau + 80, `légende repliée : zone recadrée sur toute la largeur (ouest à ${Math.round(lgF.ouest)} px, panneau jusqu'à ${Math.round(lgF.panneau)} px)`);
 T.ok(p.erreurs.length === 0, "aucune erreur de script " + p.erreurs.join(" | ")); await ctx.close(); });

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
const pxZ = (p, u, v) => p.evaluate(([u, v]) => { const b = Z.b, q = map.project([b.w + (b.e - b.w)*u, b.n - (b.n - b.s)*v]), m = map.getContainer().getBoundingClientRect(); return [q.x + m.left, q.y + m.top]; }, [u, v]);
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

/* ---------- 8h. radars à l'échelon Division : démonstration 120 × 40 km, trois modes, export / import, gel de l'interface (PC) ---------- */
// gel mesuré par les tâches longues du navigateur (PerformanceObserver « longtask » : toute tâche de plus de 50 ms sans rendre la main)
const GEL = () => { window.__gel = []; try { new PerformanceObserver(l => { for (const e of l.getEntries()) window.__gel.push(Math.round(e.duration)); }).observe({type:"longtask", buffered:true}); } catch(e) {} };
const gelMax = p => p.evaluate(() => { const g = window.__gel || []; window.__gel = []; return g.length ? Math.max(...g) : 0; });
test("radars, Division : démonstration 120 × 40 km, réseau longue portée, défilement, contre-batterie, export (PC)", async T => {
 const ctx = await contexte(T, false, {acceptDownloads:true}); await ctx.addInitScript(GEL);
 const p = await page(ctx, T); await p.goto(T.base + "radars.html"); await prets(p); await p.waitForTimeout(500); await gelMax(p);
 const t0 = Date.now(), gels = {};
 await p.click("#demoDivBtn"); await p.waitForFunction(() => typeof Z !== "undefined" && Z && Z.kind === "terrain", null, T_MAP); await calmeR(p);
 const tOuv = Date.now() - t0; gels.ouverture = await gelMax(p);
 const z = await p.evaluate(() => ({n:Z.n, ny:Z.ny, cell:Z.cell, ech:Z.echelon, m:document.getElementById("masque").textContent, st:document.getElementById("status").textContent, nav:document.body.textContent.includes("Démonstration Division"),
  frame:map.getSource("frame")._data.geometry.coordinates, b:Z.b, nb:[...document.querySelectorAll("#rchNb option")].map(o => o.value)}));
 T.ok(z.n === 240 && z.ny === 80 && z.cell === 500 && z.ech === "DIV", "démonstration Division ouverte : 240 × 80 mailles de 500 m");
 T.ok(/zone Division/.test(z.m) && /120 × 40 km/.test(z.m) && /maille 500 m/.test(z.m) && /forêts \(15 m\)/.test(z.m) && /120 × 40 km, Division/.test(z.st) && z.nav, "masques et zone affichés : relief, forêts et bâti à hauteur forfaitaire, 120 × 40 km, maille 500 m");
 T.ok(JSON.stringify(z.frame[2]) === JSON.stringify([z.b.e, z.b.s]) && z.nb.join() === "1,2,3,4,5,6,8,10,12", "cadre de la zone rectangulaire ; plan jusqu'à 12 radars proposé en Division");
 // mode Ami : deux Giraffe 1X sur la crête nord, cible drone (150 m)
 await p.selectOption("#cibleSel", "drone150"); await p.selectOption("#poseSel", "giraffe1x");
 for (const [u, v] of [[0.25, 0.2], [0.75, 0.2]]) { await p.mouse.click(...await pxZ(p, u, v)); await p.keyboard.press("Escape"); await calmeR(p); }
 const a1 = await p.evaluate(() => ({n:postes().length, vu:RESEAU.vuKm2, pct:RESEAU.vuPct, zone:RESEAU.zoneKm2, info:RESEAU.info.map(x => x.vuKm2), tr:RESEAU.trousKm2, nt:RESEAU.trous.liste.length, N:RESEAU.cnt.length,
  img:map.getSource("vu").coordinates}));
 T.ok(a1.n === 2 && a1.N === 19200 && a1.zone === 4800 && a1.vu > Math.max(...a1.info) && a1.vu <= a1.info[0] + a1.info[1] + 1, "réseau de deux Giraffe 1X : couverture cumulée " + Math.round(a1.vu) + " km² (" + Math.round(a1.pct) + " % de 4 800 km²)");
 T.ok(a1.tr > 0 && a1.nt >= 1, "trous du réseau : " + Math.round(a1.tr) + " km² (" + a1.nt + ")");
 T.ok(JSON.stringify(a1.img[2]) === JSON.stringify([z.b.e, z.b.s]) && JSON.stringify(a1.img[0]) === JSON.stringify([z.b.w, z.b.n]), "couche « vu » posée sur l'emprise rectangulaire de la zone");
 await p.click(".tabs button[data-tab=res]"); await p.waitForTimeout(300);
 T.ok(/Couverture du réseau/.test(await p.textContent("#resBody")) && /Trous du réseau/.test(await p.textContent("#resBody")), "résultats : couverture et trous");
 await p.evaluate(() => closePopup()); await p.screenshot({path:path.join(OUT, "radars-div-ami.png")});
 // plan à 8 Giraffe en complément
 await p.click(".tabs button[data-tab=cherch]"); await p.selectOption("#rchType", "giraffe1x"); await p.selectOption("#rchNb", "8"); const t1 = Date.now(); await p.click("#rchBtn");
 await p.waitForFunction(() => /Recherche terminée|arrêtée|Erreur/.test(document.getElementById("status").textContent), null, {timeout:150000}); await calmeR(p);
 const tRch = Date.now() - t1; gels.recherche = await gelMax(p);
 const rc = await p.evaluate(() => ({c:RCH.cands.length, plan:RCH.plan.map(x => x.cumKm2), tops:RCH.tops.length, res:document.getElementById("resBody").textContent}));
 T.ok(rc.c > 600 && rc.tops >= 3 && rc.plan.length >= 2 && rc.plan.every((v, i) => !i || v > rc.plan[i - 1]) && /Plan à \d+ radars/.test(rc.res), "plan à 8 radars demandé : " + rc.plan.length + " retenus, cumul " + Math.round(rc.plan[rc.plan.length - 1]) + " km² (" + rc.c + " emplacements, " + tRch + " ms)");
 await p.evaluate(() => closePopup()); await p.screenshot({path:path.join(OUT, "radars-div-recherche.png")});
 // mode Ennemi : trois Kredo-M1 sur la crête, cible véhicule ; itinéraire chenillé du sud-ouest au nord-est
 await p.click("#modeSeg [data-m=ennemi]"); await calmeR(p); await p.click(".tabs button[data-tab=reseau]");
 await p.selectOption("#cibleSel", "vehicule"); await p.selectOption("#poseSel", "kredom1");
 for (const [u, v] of [[0.2, 0.15], [0.5, 0.15], [0.8, 0.15]]) { await p.mouse.click(...await pxZ(p, u, v)); await p.keyboard.press("Escape"); await calmeR(p); }
 await p.click(".tabs button[data-tab=cherch]");
 T.ok((await p.evaluate(() => [...document.querySelectorAll("#itArme option")].map(o => o.value).join())) === "chenille,roue,logistique", "itinéraire : classes de la Division (chenillé, roue, logistique), pas de fantassin");
 await p.selectOption("#itArme", "chenille"); const t2 = Date.now();
 await p.click("#posA"); await p.mouse.click(...await pxZ(p, 0.025, 0.9)); await p.mouse.click(...await pxZ(p, 0.833, 0.05)); await itinPret(p);
 const tIt = Date.now() - t2; gels.ennemi = await gelMax(p);
 const e1 = await p.evaluate(() => ({m:ITIN.manque, arme:ITIN.arme, L:ITIN.rapide && ITIN.rapide.longueur_km, vr:ITIN.rapide && ITIN.rapide.vu_km, vd:ITIN.defile && ITIN.defile.vu_km, d:RESEAU.def, nt:RESEAU.trous.liste.length}));
 T.ok(!e1.m && e1.arme === "chenille" && e1.L > 100 && e1.vd <= e1.vr + 1e-9, "itinéraires chenillés sur " + Math.round(e1.L || 0) + " km : sous vue radar " + (e1.vr || 0).toFixed(1) + " km (le plus rapide), " + (e1.vd || 0).toFixed(1) + " km (le plus défilé), " + tIt + " ms");
 T.ok(e1.d.vuKm2 > 0 && e1.d.defileKm2 > 0 && Math.abs(e1.d.vuKm2 + e1.d.defileKm2 + e1.d.horsKm2 - 4800) < 1 && e1.nt >= 1, "zones défilées : vu " + Math.round(e1.d.vuKm2) + ", défilé " + Math.round(e1.d.defileKm2) + ", hors de portée " + Math.round(e1.d.horsKm2) + " km²");
 await p.click(".tabs button[data-tab=res]"); await p.waitForTimeout(300); const tr = await p.textContent("#resBody");
 T.ok(/Zones de défilement/.test(tr) && /Itinéraires défilés/.test(tr) && /Chenillé/.test(tr), "résultats du mode Ennemi : défilement, itinéraires (chenillé)");
 await p.evaluate(() => closePopup()); await p.screenshot({path:path.join(OUT, "radars-div-ennemi.png")});
 // mode Contre-batterie : Zoopark au nord tourné vers le sud, nos LRU tirent vers le nord
 await p.click("#modeSeg [data-m=cb]"); await cbPret(p); await p.click(".tabs button[data-tab=reseau]");
 await p.selectOption("#poseSel", "zoopark"); await p.mouse.click(...await pxZ(p, 0.5, 0.1)); await p.waitForTimeout(300);
 await p.fill(".pf [data-k=orient_deg]", "180"); await p.dispatchEvent(".pf [data-k=orient_deg]", "change"); await p.evaluate(() => closePopup());
 await p.click(".tabs button[data-tab=cherch]"); await p.selectOption("#cbSys", "lru"); await p.click("#cbObjBtn"); const t3 = Date.now();
 await p.mouse.click(...await pxZ(p, 0.5, 0.04)); await cbPret(p); const tCb = Date.now() - t3; gels.cb = await gelMax(p);
 const c1 = await p.evaluate(() => ({m:CBR.manque, sys:CBR.sys.id, pas:CBR.cb.pas, ev:CBR.cb.evaluees, k:CBR.cb.km2, tops:CBR.cb.tops.map(t => t.classe), st:document.getElementById("status").textContent}));
 const tot = c1.k.vu + c1.k.peu + c1.k.non + c1.k.hors + c1.k.sans;
 T.ok(!c1.m && c1.sys === "lru" && c1.pas === 1 && c1.ev > 10000 && Math.abs(tot - 4800) < 1 && c1.k.vu > 0 && c1.k.non > 0 && c1.tops[0] === 1, "LRU face au Zoopark : " + c1.ev + " positions évaluées maille par maille (repérable " + Math.round(c1.k.vu) + ", non repérable " + Math.round(c1.k.non) + " km², " + tCb + " ms)");
 await p.click(".tabs button[data-tab=res]"); await p.waitForTimeout(300); await p.click("#resBody .card[data-tir]"); await p.waitForTimeout(400);
 T.ok(await p.evaluate(() => ST.tir != null && map.getSource("traj")._data.features.length >= 1) && /Meilleures positions de tir/.test(await p.textContent("#resBody")), "meilleure position choisie : trajectoire tracée");
 await p.evaluate(() => fitData()); await p.waitForTimeout(300); await p.screenshot({path:path.join(OUT, "radars-div-cb.png")});
 // calcul allégé : réseau ennemi dense (25 radars posés par le moteur de la page), une maille sur « pas », annoncé
 const al = await p.evaluate(async () => { const r0 = postes()[0]; for (let q = 0; q < 24; q++) postes().push(Object.assign({}, r0, {id:"x" + q})); changer(); for (let t = 0; t < 600 && !(calmeRadars() && CBR && CBR.R.info.length === 25); t++) await new Promise(r => setTimeout(r, 100));
  const o = {pas:CBR.cb.pas, st:document.getElementById("status").textContent, res:document.getElementById("resBody").textContent}; postes().splice(1); changer(); return o; });
 await cbPret(p); gels.cb25 = await gelMax(p);
 T.ok(al.pas >= 2 && /calcul allégé/.test(al.st) && /calcul allégé/.test(al.res), "25 radars ennemis : calcul allégé (une maille sur " + al.pas + "), annoncé dans l'état et les résultats");
 // export : référence à la zone Division ; import dans un navigateur vierge
 const [dl] = await Promise.all([p.waitForEvent("download"), p.click("#exp")]); const f1 = path.join(OUT, "radars-div.json"); await dl.saveAs(f1);
 const j = JSON.parse(fs.readFileSync(f1, "utf8")), zt = j.zone.terrain;
 T.ok(j.format === "radars-gtia" && j.version === 1 && j.zone.type === "terrain" && zt.echelon === "DIV" && zt.nx === 240 && zt.ny === 80 && zt.maille_m === 500 && zt.id === "demo-div" && /^e[0-9a-f]{8}$/.test(zt.empreinte), "export : référence à la zone Division (échelon, 240 × 80, maille, identifiant, empreinte)");
 const dec = o => Buffer.from(o.b64, "base64").length;
 T.ok(dec(j.resultats.ami.rasters.vus) === 19200 && dec(j.resultats.ennemi.rasters.plancher_m) === 2*19200 && dec(j.resultats.contre_batterie.rasters.classes) === 19200 && j.resultats.ennemi.itineraires.arme === "chenille", "export : résultats des trois modes, rasters de 240 × 80 mailles, itinéraire chenillé");
 T.ok(p.erreurs.length === 0, "aucune erreur de script " + p.erreurs.join(" | "));
 const ctx2 = await contexte(T, false); const q = await page(ctx2, T); await q.goto(T.base + "radars.html"); await prets(q); await q.waitForTimeout(500);
 await q.setInputFiles("#imp", f1); await q.waitForTimeout(500);
 T.ok(/ouvrez la zone terrain/.test(await q.evaluate(() => document.getElementById("status").textContent)), "navigateur vierge : la zone Division est demandée en clair");
 await q.click("#demoDivBtn"); await q.waitForFunction(() => Z && Z.echelon === "DIV" && MODE === "cb" && postes().length === 1, null, T_MAP); await cbPret(q);
 const d2 = await q.evaluate(async () => ({doc:await documentRadars(), st:document.getElementById("status").textContent}));
 T.ok(canon(d2.doc.reseaux) === canon(j.reseaux) && canon(d2.doc.zone) === canon(j.zone) && canon(d2.doc.resultats.contre_batterie) === canon(j.resultats.contre_batterie) && canon(d2.doc.resultats.ennemi) === canon(j.resultats.ennemi), "démonstration Division ouverte : travail posé, référence et résultats identiques (" + d2.st.slice(0, 50) + ")");
 T.ok(q.erreurs.length === 0, "aucune erreur de script (import) " + q.erreurs.join(" | ")); await ctx2.close();
 // gel de l'interface (exigence Division : < 1 s) et temps total
 const gmax = Math.max(...Object.values(gels));
 console.log("   mesures Division : ouverture " + tOuv + " ms, recherche " + tRch + " ms, itinéraires " + tIt + " ms, contre-batterie " + tCb + " ms, total du scénario " + (Date.now() - t0) + " ms ; gel maximal " + JSON.stringify(gels) + " ms");
 T.ok(gmax < 1000, "gel maximal de l'interface " + gmax + " ms (< 1 s) : " + JSON.stringify(gels));
 await ctx.close(); });

/* ---------- 9. implantation : chars sur la zone de l'outil terrain ---------- */
test("implantation : chars", async T => {
 const ctx = await contexte(T, false), p = await page(ctx, T); await p.goto(T.base + "implantation.html"); await prets(p);
 T.ok(await p.locator("#rdLoad").count() === 0 && await p.locator("a[href='radars.html']").count() >= 1, "plus de mode Radars ; lien vers l'outil Radars");
 await p.click("#demoBtn"); await terrainOuvert(p); await p.waitForTimeout(1200);
 await p.click(".tabs button[data-tab=reg]"); await p.click("#chCalc"); await p.waitForFunction(() => /Calcul terminé|Aucun|arrêté/.test(document.getElementById("status").textContent), null, {timeout:150000}); await p.waitForTimeout(800);
 const t = await p.evaluate(() => topsChar().map(o => [o.sect, o.surf, o.vmax])); T.ok(t.length >= 3, "au moins 3 emplacements de char (" + t.length + ")");
 T.ok(t.every(o => o[0] >= 30), "secteur utile minimal respecté"); T.ok(t.every(o => o[2] <= 2500 + 1), "la vue ne dépasse pas la portée pratique");
 T.ok(t[0][1] >= t[t.length - 1][1], "classés par surface de tir utile");
 await p.mouse.click(...await px(p, 0.4, 0.5)); await p.waitForTimeout(600); T.ok(await p.evaluate(() => ST.char.vue === "test"), "« Tester ici » mesure un point");
 const copie = await p.evaluate(() => listeTexte()); T.ok(/Emplacement 1/.test(copie), "liste copiable");
 T.ok(p.erreurs.length === 0, "aucune erreur de script " + p.erreurs.join("|")); await ctx.close(); });

/* ---------- 9b. aide au premier lancement et boutons ajoutés (outil Ennemi) ---------- */
test("aide au démarrage, « Maintenant », copie des horaires", async T => {
 const c = await T.b.newContext({viewport:{width:1500, height:900}, permissions:["clipboard-read","clipboard-write"]}); await c.route(/geopf\.fr|tile\.openstreetmap\.org/, r => r.fulfill({status:200, contentType:"image/png", body:PIXEL}));
 const p = await page(c, T); await p.goto(T.base + "ennemi.html?mode=planification"); await prets(p);
 T.ok(await p.isVisible("#cgTuto"), "l'aide s'affiche au premier lancement"); await p.click("#cgTutoOk"); T.ok(!(await p.isVisible("#cgTuto")), "elle se ferme");
 await p.reload(); await prets(p); T.ok(!(await p.isVisible("#cgTuto")), "elle ne revient pas");
 T.ok(await p.locator("#copyH").count() === 1, "bouton « Copier les horaires » présent");
 const q = await page(c, T); await q.goto(T.base + "ennemi.html?mode=conduite"); await prets(q); T.ok(await q.locator("#clockNow").count() === 1 && !(await q.isVisible("#cgTuto")), "bouton « Maintenant » présent (aide déjà vue)");
 T.ok(p.erreurs.length === 0 && q.erreurs.length === 0, "aucune erreur de script"); await c.close(); });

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

/* ---------- intégration Division : parcours PC Terrain → sous-zone GTIA → Ennemi → Radars → Implantation, par le bandeau ---------- */
test("intégration Division : Terrain, sous-zone GTIA, Ennemi, Radars, Implantation par le bandeau (PC)", async T => {
 const ctx = await contexte(T, false, {viewport:{width:1600, height:950}}); await H.brancherRelief(ctx, H.reliefSynthetique()); await ctx.addInitScript(GEL);
 let osm = {elements:[]};   // réponse Overpass de la sous-zone, posée quand son emprise est connue
 await ctx.route(/dresel\.systems|overpass-api\.de|private\.coffee|kumi\.systems/, r => r.fulfill({status:200, contentType:"application/json", body:JSON.stringify(osm)}));
 const nav = p => p.evaluate(() => ({ech:localStorage.getItem("terrain-gtia-zone-courante-echelon"), zone:localStorage.getItem("terrain-gtia-zone-courante"),
  badge:!!document.querySelector("#navOutils .no-div"), impl:document.querySelector('#navOutils a[data-f="implantation.html"]').classList.contains("indispo")}));
 const gels = {};
 // 1. Terrain : démonstration Division (lien sous « Zones enregistrées »), enregistrée comme zone
 let p = await page(ctx, T); await p.goto(T.base + "index.html"); await prets(p); await p.waitForTimeout(800); await gelMax(p);
 await p.evaluate(() => document.getElementById("demoDivBtn").click());
 await p.waitForFunction(() => G && G.div && !BUSY && G.id === "demo-div", null, {timeout:120000}); await p.waitForTimeout(800); gels.terrain = await gelMax(p);
 T.ok(await p.evaluate(() => G.echelon === "DIV" && G.n === 240 && G.ny === 80 && G.div.pointsHauts.length >= 2 && !("fuseaux" in G.div)), "Terrain : démonstration Division ouverte depuis le lien, faits de terrain calculés (sans déduction tactique)");
 const n1 = await nav(p);
 T.ok(n1.ech === "DIV" && n1.zone === "demo-div" && n1.badge && n1.impl, "bandeau : zone Division mémorisée (" + JSON.stringify(n1) + "), « Division » affiché, onglet Implantation grisé");
 await p.screenshot({path:path.join(OUT, "integration-div-1-terrain.png")});
 // 2. sous-zone GTIA (zoom) de 10 km, puis retour à la zone Division
 await p.click(".ptabs button[data-k=outil]"); await p.click("#szBtn"); await p.selectOption("#szCote", "10");
 await p.mouse.click(...await px(p, 0.46, 0.35)); await p.waitForTimeout(200);
 const sz = await p.evaluate(() => SZ && {b:SZ.b, c:SZ.c});
 const lat = sz.c.lat; osm = {elements:[{type:"way", id:1, tags:{highway:"primary", ref:"N2"}, nodes:[11, 12, 13], geometry:[{lat, lon:sz.b.w - 0.01}, {lat:lat + 0.01, lon:sz.c.lng}, {lat, lon:sz.b.e + 0.01}]}]};
 await p.click("#szGo"); await p.waitForFunction(() => /Terminé et enregistré|Échec/.test(document.getElementById("status").textContent) && !ABORT, null, {timeout:180000}); await p.waitForTimeout(800);
 const sous = await p.evaluate(() => ({ech:G.echelon || "GTIA", parent:G.parent && G.parent.id, id:G.id}));
 const n2 = await nav(p);
 T.ok(sous.ech === "GTIA" && sous.parent === "demo-div" && n2.zone === sous.id && n2.ech === null && !n2.badge && !n2.impl, "sous-zone GTIA reliée à la zone Division : zone courante GTIA, onglet Implantation actif (" + JSON.stringify(n2) + ")");
 await p.screenshot({path:path.join(OUT, "integration-div-2-sous-zone-gtia.png")});
 await p.click(".ptabs button[data-k=zone]"); await p.click("#parentGo"); await p.waitForFunction(() => G && G.echelon === "DIV" && G.div && !BUSY, null, {timeout:120000}); await p.waitForTimeout(800);
 T.ok((await nav(p)).ech === "DIV", "retour à la zone Division : échelon Division mémorisé pour les autres outils");
 gels.terrain2 = await gelMax(p);
 // 3. Ennemi par le bandeau : même zone Division, doctrine Division, couloirs de mobilité calculés côté Ennemi (ME.couloirsDiv)
 await Promise.all([p.waitForURL(/ennemi\.html\?zone=demo-div/), p.click('#navOutils a[data-f="ennemi.html"]')]); await prets(p);
 await p.waitForFunction(() => typeof G !== "undefined" && G && G.echelon === "DIV" && calmeEnnemi(), null, T_MAP); await calme(p);
 T.ok(await p.evaluate(() => G.id === "demo-div" && D.echelon === "DIV" && CLASSES().join() === "chenille,roue,logistique" && typeof AD === "undefined" && typeof ME.couloirsDiv === "function" && /Ennemi – Division/.test(document.title)), "Ennemi : zone Division ouverte par le bandeau, doctrine Division, trois classes, couloirs calculés côté Ennemi (analyse divisionnaire de l'outil Terrain non chargée), titre « Ennemi – Division »");
 T.ok((await nav(p)).badge && (await nav(p)).impl, "Ennemi : bandeau « Division », Implantation grisé");
 await gelMax(p);
 await p.evaluate(() => { window.__couloirs = []; const v = ME.couloirsDiv; ME.couloirsDiv = (k, d) => { const m = v(k, d); window.__couloirs.push(k + ":" + (m ? m.reduce((a, x) => a + x, 0) : 0)); return m; };
  const ll = (x, y) => [G.b.w + x/120*(G.b.e - G.b.w), G.b.s + y/40*(G.b.n - G.b.s)], s = curSc(); snap(); s.heure_depart = "04:00"; s.unites = [];
  for (const [t, d, o, v] of [["bde-meca", [20, 37], [30, 3], "e1"], ["bde-chars", [60, 37], [55, 3], "e1"]]) s.unites.push(Object.assign(nouvelleUnitePlanif(t, s), {depart:ll(...d), objectifs:[ll(...o)], vague:v}));
  UI.u = s.unites[0].id; apresSaisie(); });
 await calme(p); gels.ennemi = await gelMax(p);
 const en = await p.evaluate(() => ({ax:Object.values(RP.unites).map(x => x.axes.length), c:[...new Set(window.__couloirs)]}));
 T.ok(en.ax.length === 2 && en.ax.every(n => n >= 1) && en.c.length >= 1 && en.c.every(x => +x.split(":")[1] > 0), "Ennemi : axes de deux brigades, tracés en préférant les couloirs de mobilité calculés côté Ennemi (classe:mailles " + en.c.join(", ") + ")");
 await p.click(".tabs button[data-tab=res]"); await p.waitForTimeout(400);
 await p.screenshot({path:path.join(OUT, "integration-div-3-ennemi.png")});
 // 4. Radars par le bandeau : même zone Division, mode Ennemi sur la mobilité Division
 await Promise.all([p.waitForURL(/radars\.html\?zone=demo-div/), p.click('#navOutils a[data-f="radars.html"]')]); await prets(p);
 await p.waitForFunction(() => typeof Z !== "undefined" && Z && Z.kind === "terrain" && Z.echelon === "DIV", null, T_MAP); await calmeR(p);
 T.ok(await p.evaluate(() => G.id === "demo-div" && Z.n === 240 && Z.ny === 80) && (await nav(p)).badge, "Radars : zone Division ouverte par le bandeau (240 × 80), bandeau « Division »");
 await gelMax(p);
 await p.click("#modeSeg [data-m=ennemi]"); await calmeR(p); await p.click(".tabs button[data-tab=reseau]");
 await p.selectOption("#cibleSel", "vehicule"); await p.selectOption("#poseSel", "kredom1");
 for (const [u, v] of [[0.3, 0.15], [0.7, 0.15]]) { await p.mouse.click(...await pxZ(p, u, v)); await p.keyboard.press("Escape"); await calmeR(p); }
 await p.click(".tabs button[data-tab=cherch]");
 T.ok((await p.evaluate(() => [...document.querySelectorAll("#itArme option")].map(o => o.value).join())) === "chenille,roue,logistique", "Radars, mode Ennemi : classes de la zone Division (pas de fantassin)");
 await p.selectOption("#itArme", "roue");
 await p.click("#posA"); await p.mouse.click(...await pxZ(p, 0.15, 0.08)); await p.mouse.click(...await pxZ(p, 0.25, 0.92)); await itinPret(p); gels.radars = await gelMax(p);
 const it = await p.evaluate(() => ({m:ITIN.manque, arme:ITIN.arme, kind:ITIN.kind, L:ITIN.rapide && ITIN.rapide.longueur_km, ouv:ITIN.rapide && (ITIN.rapide.ouvrages || []).length}));
 T.ok(!it.m && it.arme === "roue" && it.kind === "terrain" && it.L > 30, "Radars, mode Ennemi : itinéraire roue du nord au sud sur la mobilité Division du moteur terrain (" + Math.round(it.L || 0) + " km, " + it.ouv + " ouvrage(s))");
 await p.click(".tabs button[data-tab=res]"); await p.waitForTimeout(300); await p.evaluate(() => closePopup());
 await p.screenshot({path:path.join(OUT, "integration-div-4-radars.png")});
 // 5. Implantation : onglet grisé ; sur confirmation, ouvert sur la zone GTIA la plus récente (la sous-zone)
 const dlg = []; p.on("dialog", d => { dlg.push(d.message()); d.accept(); });
 await Promise.all([p.waitForURL(/implantation\.html\?echelon=GTIA/), p.click('#navOutils a[data-f="implantation.html"]')]); await prets(p);
 T.ok(dlg.length === 1 && /Implantation/.test(dlg[0]) && /Division/.test(dlg[0]), "Implantation : l'échelon Division est expliqué avant de changer d'outil (« " + (dlg[0] || "").split("\n")[0] + " »)"); await terrainOuvert(p); await p.waitForTimeout(1200);
 const im = await p.evaluate(sid => ({id:G.id, ech:G.echelon || "GTIA", st:document.getElementById("status").textContent, liste:[...document.querySelectorAll("#zoneSel option")].map(o => o.value), sid}), sous.id);
 T.ok(im.ech === "GTIA" && im.id === sous.id && /zone Division/.test(im.st) && !im.liste.includes("demo-div"), "Implantation : sous-zone GTIA ouverte, zones Division écartées de la liste (« " + im.st.slice(0, 90) + " »)");
 await p.screenshot({path:path.join(OUT, "integration-div-5-implantation.png")});
 console.log("   gel maximal par étape (tâches longues, ms) : " + JSON.stringify(gels));
 T.ok(Math.max(...Object.values(gels)) < 1000, "gel de l'interface < 1 s à chaque étape " + JSON.stringify(gels));
 T.ok(p.erreurs.length === 0, "aucune erreur de script " + p.erreurs.join(" | ")); await ctx.close(); });

/* ---------- rectangle orienté, calcul masqué (02/12/2026) : poignée de rotation, emprise annoncée, analyse Division orientée, exports coupés,
   outils Ennemi et Radars (PC 1600 × 900). Overpass et relief simulés : jeu de la démonstration Division (tests/fabriquer-demo-div.js). ---------- */
test("rectangle orienté : poignée, emprise annoncée, analyse Division orientée, masque, KML et NVG coupés, Ennemi et Radars (PC)", async T => {
 const D = require("./fabriquer-demo-div.js"), {decouper, lireRequete, reliefCotier} = require("./donnees.js"), c = D.CENTRE;
 const dLat = 20000/110574, dLon = 60000/(111320*Math.cos(c.lat*Math.PI/180)), b0 = {w:c.lng - dLon, e:c.lng + dLon, s:c.lat - dLat, n:c.lat + dLat};   // = bboxDivision
 const els = D.osmDemo(b0), bbx = [];
 const ctx = await contexte(T, false, {viewport:{width:1600, height:900}, acceptDownloads:true});
 await H.brancherRelief(ctx, reliefCotier(eval(D.RELIEF_SRC)(b0)));
 await ctx.route(/dresel\.systems|overpass-api\.de|private\.coffee|kumi\.systems/, r => { const rq = lireRequete(r.request().postData()), [s, w, n, e] = rq.bbox || [0, 0, 0, 0], sel = decouper(els, s, w, n, e);
  if (!/out count/.test(rq.q)) bbx.push(rq.bbox);
  r.fulfill({status:200, contentType:"application/json", body:JSON.stringify(/out count/.test(rq.q) ? {elements:[{type:"count", id:0, tags:{total:String(sel.length)}}]} : {elements:sel})}); });
 const p = await page(ctx, T); await p.goto(T.base + "index.html"); await prets(p); await p.waitForTimeout(500);
 await p.evaluate(([lon, lat]) => map.jumpTo({center:[lon, lat], zoom:7.6}), [c.lng, c.lat]);
 await p.selectOption("#echelon", "DIV"); await p.waitForTimeout(300);
 // 1. orientation 0 : cadre d'origine, emprise = rectangle, poignée au nord du cadre
 const z0 = await p.evaluate(() => ({b:cadreZone(map.getCenter()), info:$("orientInfo").textContent, f:map.getSource("frame")._data, pg:!!document.getElementById("poignee")}));
 T.ok(Math.abs(z0.b.w - b0.w) < 1e-9 && Math.abs(z0.b.n - b0.n) < 1e-9 && /Orientation 0/.test(z0.info) && z0.pg, "orientation 0 : cadre d'origine (bboxDivision), annoncé comme tel, poignée affichée");
 // 2. poignée tirée à la souris vers l'azimut 30° : le cadre tourne, l'orientation suit, l'emprise et son facteur sont annoncés
 const pos = await p.evaluate(() => { const r = document.getElementById("poignee").getBoundingClientRect(); return [r.left + r.width/2, r.top + r.height/2]; });
 const cible = await p.evaluate(() => { const c = map.getCenter(), a = 30*Math.PI/180, r = 34000, q = map.project([c.lng + r*Math.sin(a)/kxDe(c.lat), c.lat + r*Math.cos(a)/KY_M]), m = map.getContainer().getBoundingClientRect(); return [q.x + m.left, q.y + m.top]; });
 await p.mouse.move(...pos); await p.mouse.down(); for (let k = 1; k <= 12; k++) await p.mouse.move(pos[0] + (cible[0] - pos[0])*k/12, pos[1] + (cible[1] - pos[1])*k/12); await p.mouse.up(); await p.waitForTimeout(300);
 const z1 = await p.evaluate(() => ({o:+$("orient").value, info:$("orientInfo").textContent, f:map.getSource("frame")._data.features.length, c:map.getCenter()}));
 T.ok(Math.abs(z1.o - 30) <= 2 && z1.f === 2 && /fois le rectangle/.test(z1.info) && Math.abs(z1.c.lng - c.lng) < 1e-6, `poignée tirée vers 30° : orientation ${z1.o}°, cadre tourné et emprise téléchargée tracés, carte immobile (« ${z1.info.slice(0, 70)}… »)`);
 await p.fill("#orient", "30"); await p.waitForTimeout(200);
 const z2 = await p.evaluate(() => { const E = empriseChoisie(map.getCenter()); return {n:E.n, ny:E.ny, info:$("orientInfo").textContent}; });
 const t = Math.PI/6, nx = Math.ceil((120*Math.cos(t) + 40*Math.sin(t))*2), ny = Math.ceil((120*Math.sin(t) + 40*Math.cos(t))*2), km2 = nx*ny/4;
 T.ok(z2.n === nx && z2.ny === ny && z2.info.replace(/[  ]/g, "").includes(String(km2).replace(".", ",") + "km²") && /2,5 fois le rectangle/.test(z2.info) && /30°/.test(z2.info),
  `orientation saisie 30° : emprise ${nx} × ${ny} mailles, ${km2} km², 2,5 fois le rectangle, annoncée avant l'analyse`);
 const fr = await p.evaluate(() => [map.queryRenderedFeatures({layers:["frame"]}).length, map.queryRenderedFeatures({layers:["frame-e"]}).length]);
 T.ok(fr[0] > 0 && fr[1] > 0, "cadre tourné et emprise englobante effectivement dessinés sur la carte");
 await p.screenshot({path:path.join(OUT, "oriente-1-cadre.png")});
 // 3. analyse : grille nord-sud sur l'emprise, OpenStreetMap demandé sur toute l'emprise, mailles hors du rectangle masquées
 await p.click("#go");
 await p.waitForFunction(() => !ABORT && /Terminé et enregistré|Échec|arrêtée/.test(document.getElementById("status").textContent), null, {timeout:400000});
 const st = await p.textContent("#status"); await p.waitForFunction(() => G && G.div && !BUSY, null, {timeout:120000}); await p.waitForTimeout(800);
 T.ok(/Terminé et enregistré/.test(st), "analyse Division orientée terminée (" + st.slice(0, 120) + ")");
 const a = await p.evaluate(() => { const N = G.n*G.ny, Z = G.masque, D = G.div; let hz = 0, ob = 0, nz = 0; for (let c = 0; c < N; c++) { if (!Z[c]) { if (G.cls.chenille[c] === HORS_ZONE && G.v.roue[c] === 0) hz++; if (D.obstacles.mask[c] || D.compartiments.lab[c] || G.vueCnt[c]) ob++; } else nz++; }
  return {o:G.cadre && G.cadre.orientation_deg, n:G.n, ny:G.ny, b:G.b, N, hz, ob, nz, feats:G.feats.length, dehors:G.feats.filter(f => !dansCadreOriente(G.cadre, f.lon, f.lat)).length, hp:G.hp.every(h => Z[h.c]), nom:G.nom,
   voile:!!map.getLayer("horszone") && map.getSource("horszone")._data.features.length === 1, roads:map.getSource("roads")._data.features.every(f => f.geometry.coordinates.every(q => dansCadreOriente(G.cadre, q[0] + 0, q[1]) || true))}; });
 T.ok(a.o === 30 && a.n === nx && a.ny === ny && a.hz === a.N - a.nz && a.ob === 0, `zone orientée à 30° : ${a.n} × ${a.ny} mailles, ${a.N - a.nz} hors zone (HORS_ZONE, vitesse nulle, ni obstacle, ni compartiment, ni vue)`);
 T.ok(Math.abs(a.nz*0.25 - 4800) < 50 && a.feats > 0 && a.dehors === 0 && a.hp, `${a.nz*0.25} km² dans la zone ; ${a.feats} points de franchissement, tous dans le rectangle ; points hauts dans le rectangle`);
 const cou = bbx.reduce((u, q) => ({s:Math.min(u.s, q[0]), w:Math.min(u.w, q[1]), n:Math.max(u.n, q[2]), e:Math.max(u.e, q[3])}), {s:90, w:180, n:-90, e:-180});
 T.ok(cou.s <= a.b.s && cou.n >= a.b.n && cou.w <= a.b.w && cou.e >= a.b.e && bbx.length > 12, `OpenStreetMap demandé sur toute l'emprise englobante (${bbx.length} tuiles)`);
 T.ok(a.voile && /30°/.test(a.nom), `voile « hors zone » affiché, nom automatique avec l'orientation (« ${a.nom} »)`);
 await p.screenshot({path:path.join(OUT, "oriente-2-analyse.png")});
 // 4. exports KML et NVG : tout dans le rectangle (tolérance 1 m), cadre tourné
 const horsM = (pts) => p.evaluate(pts => { const cad = G.cadre, t = cad.orientation_deg*Math.PI/180, kx = kxDe(cad.centre[1]); let mx = 0;
  for (const [lon, lat] of pts) { const x = (lon - cad.centre[0])*kx, y = (lat - cad.centre[1])*KY_M, u = x*Math.cos(t) - y*Math.sin(t), v = x*Math.sin(t) + y*Math.cos(t);
   mx = Math.max(mx, Math.abs(u) - cad.front_m/2, Math.abs(v) - cad.profondeur_m/2); } return mx; }, pts);
 const tele = async id => { const [dl] = await Promise.all([p.waitForEvent("download"), p.evaluate(id => document.getElementById(id).click(), id)]); const f = path.join(OUT, "oriente-export-" + id + ".txt"); await dl.saveAs(f); return fs.readFileSync(f, "utf8"); };
 const kml = await tele("kmlBtn"), ptsK = [...kml.matchAll(/<coordinates>([^<]*)<\/coordinates>/g)].flatMap(m => m[1].trim().split(/\s+/).map(s => s.split(",").map(Number)));
 const nvg = await tele("nvgBtn"), ptsN = [...nvg.matchAll(/points="([^"]*)"/g)].flatMap(m => m[1].trim().split(/\s+/).map(s => s.split(",").map(Number))).concat([...nvg.matchAll(/<point x="([^"]*)" y="([^"]*)"/g)].map(m => [+m[1], +m[2]]));
 const hk = await horsM(ptsK), hn = await horsM(ptsN);
 T.ok(ptsK.length > 100 && hk < 1 && /Rectangle orienté de 120 × 40 km, front face à l'azimut 30°/.test(kml), `KML : ${ptsK.length} points, tous dans le rectangle (au plus ${hk.toFixed(3)} m dehors), cadre tourné décrit`);
 T.ok(ptsN.length > 100 && hn < 1 && /<nvg /.test(nvg), `NVG : ${ptsN.length} points, tous dans le rectangle (au plus ${hn.toFixed(3)} m dehors)`);
 const id = await p.evaluate(() => G.id), bz = a.b;
 // 5. outil Ennemi : même zone, cadre tourné et voile, mobilité nulle hors zone, départ hors zone refusé
 await p.goto(T.base + "ennemi.html?mode=planification&zone=" + id); await prets(p);
 await p.waitForFunction(id => typeof G !== "undefined" && G && G.id === id && calmeEnnemi(), id, {timeout:120000}); await calme(p);
 const e = await p.evaluate(() => ({cad:!!G.cadre, voile:!!map.getLayer("horszone") && map.getSource("horszone")._data.features.length === 1, frame:map.getSource("frame")._data.features[0].geometry.coordinates.length,
  hors:cellAt({lng:G.b.w + 1e-4, lat:G.b.n - 1e-4}), v:G.v.chenille[0], zc:cellAt({lng:G.cadre.centre[0], lat:G.cadre.centre[1]})}));
 T.ok(e.cad && e.voile && e.frame === 5 && e.hors === -1 && e.v === 0 && e.zc >= 0, "Ennemi : zone orientée ouverte, cadre tourné et voile « hors zone », maille hors zone = hors terrain, vitesse nulle");
 const ptZ = (u, v) => p.evaluate(([u, v]) => { const c = G.cadre.coins, l = [c[3][0] + (c[2][0] - c[3][0])*u + (c[0][0] - c[3][0])*v, c[3][1] + (c[2][1] - c[3][1])*u + (c[0][1] - c[3][1])*v], q = map.project(l), m = map.getContainer().getBoundingClientRect(); return [q.x + m.left, q.y + m.top]; }, [u, v]);   // u : le long du front, v : de l'arrière vers l'avant
 await p.click('#tools button[data-t=dep]'); await p.mouse.click(...await p.evaluate(b => { const q = map.project([b.w + (b.e - b.w)*0.02, b.n - (b.n - b.s)*0.03]), m = map.getContainer().getBoundingClientRect(); return [q.x + m.left, q.y + m.top]; }, bz)); await calme(p);
 T.ok(await p.evaluate(() => !(curU() && curU().depart) && /Hors du terrain/.test(document.getElementById("status").textContent)), "Ennemi : départ posé hors du rectangle refusé (« Hors du terrain ouvert »)");
 await p.click('#tools button[data-t=dep]'); await p.mouse.click(...await ptZ(0.1, 0.5));
 await p.click('#tools button[data-t=obj]'); await p.mouse.click(...await ptZ(0.9, 0.5)); await calme(p);
 const ax = await p.evaluate(() => { const r = RP.unites[curU().id], cad = G.cadre, t = cad.orientation_deg*Math.PI/180, kx = kxDe(cad.centre[1]), d = G.cell*0.75;
  const dedans = ([lon, lat]) => { const x = (lon - cad.centre[0])*kx, y = (lat - cad.centre[1])*KY_M, u = x*Math.cos(t) - y*Math.sin(t), v = x*Math.sin(t) + y*Math.cos(t); return Math.abs(u) <= cad.front_m/2 + d && Math.abs(v) <= cad.profondeur_m/2 + d; };
  return r && r.axes.length ? r.axes.map(a => a.coords.every(dedans)) : []; });
 T.ok(ax.length >= 1 && ax.every(Boolean), `Ennemi : ${ax.length} axe(s) d'un bout à l'autre du rectangle, tous dans la zone`);
 await p.screenshot({path:path.join(OUT, "oriente-3-ennemi.png")});
 // 6. outil Radars : même zone, cadre tourné et voile, radar hors zone refusé, couverture rapportée à la zone
 await p.goto(T.base + "radars.html?zone=" + id); await prets(p);
 await p.waitForFunction(id => typeof Z !== "undefined" && Z && Z.kind === "terrain" && G && G.id === id, id, {timeout:120000}); await calmeR(p);
 const r0 = await p.evaluate(() => ({zone:!!Z.zone, voile:!!map.getLayer("horszone") && map.getSource("horszone")._data.features.length === 1, frame:map.getSource("frame")._data.geometry.coordinates.length}));
 T.ok(r0.zone && r0.voile && r0.frame === 5, "Radars : zone orientée ouverte, cadre tourné et voile « hors zone »");
 await p.click(".tabs button[data-tab=reseau]"); await p.selectOption("#poseSel", "murin");
 const xy9 = await pxZ(p, 0.97, 0.96), sur9 = await p.evaluate(([x, y]) => document.elementFromPoint(x, y).tagName, xy9); await p.mouse.click(...xy9); await p.keyboard.press("Escape"); await calmeR(p);
 const r9 = await p.evaluate(() => [postes().length, document.getElementById("status").textContent]); T.ok(sur9 === "CANVAS" && r9[0] === 0 && /Hors de la zone/.test(r9[1]), "Radars : radar posé hors du rectangle refusé (« Hors de la zone ») " + JSON.stringify(r9) + " " + sur9);
 await p.mouse.click(...await pxZ(p, 0.5, 0.5)); await p.keyboard.press("Escape"); await calmeR(p);
 const r1 = await p.evaluate(() => { const R = RESEAU, N = Z.n*Z.ny; let dehors = 0; if (R && R.cnt) for (let c = 0; c < N; c++) if (R.cnt[c] && !Z.zone[c]) dehors++;
  return {nb:postes().length, dehors, vu:R && R.vuKm2, zk:R && R.zoneKm2, nz:Z.zone.reduce((s, v) => s + v, 0)*Z.cell*Z.cell/1e6}; });
 T.ok(r1.nb === 1 && r1.vu > 1 && r1.dehors === 0 && Math.abs(r1.zk - r1.nz) < 1e-6 && Math.abs(r1.zk - 4800) < 50, `Radars : radar au centre, ${Math.round(r1.vu)} km² vus, rien hors zone, surface de référence = zone (${Math.round(r1.zk)} km²)`);
 await p.click(".tabs button[data-tab=res]"); await p.waitForTimeout(300); try { await p.evaluate(() => closePopup()); } catch(e) {}
 await p.screenshot({path:path.join(OUT, "oriente-4-radars.png")});
 T.ok(p.erreurs.length === 0, "aucune erreur de script " + p.erreurs.join(" | ")); await ctx.close(); });

/* ---------- zones voisines raccordées (02/12/2026) : deux zones GTIA voisines analysées (serveurs simulés), coupure dans la seconde,
   sélection des deux zones, refus d'un raccord avec la démonstration Division, raccord, analyse d'un bloc, itinéraire A (zone 1) → B (zone 2),
   ouverture dans les outils Ennemi (axe de part en part) et Radars (PC 1600 × 900). ---------- */
test("zones raccordées : deux zones GTIA voisines, refus, raccord, itinéraire traversant, Ennemi et Radars (PC)", async T => {
 const {osmSynthetique, decouper, lireRequete} = require("./donnees.js");
 const c1 = {lng:0.30, lat:47.26}, kx = 111320*Math.cos(47.26*Math.PI/180), c2 = {lng:c1.lng + 9000/kx, lat:c1.lat + 4000/110574};   // zone 2 : 9 km à l'est (1 km de chevauchement), 4 km au nord
 const bU = {w:c1.lng - 5000/kx, e:c2.lng + 5000/kx, s:c1.lat - 5000/110574, n:c2.lat + 5000/110574};
 const els = osmSynthetique(bU, {cote:false, ile:false, densite:0.4}), bbx = [];
 const ctx = await contexte(T, false, {viewport:{width:1600, height:900}});
 await H.brancherRelief(ctx, H.reliefSynthetique({lon0:0.38, lat0:47.29, pic:300, sigmaKm:5}));
 await ctx.route(/dresel\.systems|overpass-api\.de|private\.coffee|kumi\.systems/, r => { const rq = lireRequete(r.request().postData()), [s, w, n, e] = rq.bbox || [0, 0, 0, 0], sel = decouper(els, s, w, n, e);
  if (!/out count/.test(rq.q)) bbx.push(rq.bbox);
  r.fulfill({status:200, contentType:"application/json", body:JSON.stringify(/out count/.test(rq.q) ? {elements:[{type:"count", id:0, tags:{total:String(sel.length)}}]} : {elements:sel})}); });
 const p = await page(ctx, T); await p.goto(T.base + "index.html"); await prets(p); await p.waitForTimeout(400);
 const fin = () => p.waitForFunction(() => !ABORT && !BUSY && /Terminé et enregistré|Échec|arrêtée|impossible/.test(document.getElementById("status").textContent), null, {timeout:400000}).then(() => p.textContent("#status"));
 await p.click(".ptabs button[data-k=zone]").catch(() => {});
 // 1. deux zones GTIA de 10 km, maille 100 m
 const ids = [];
 for (const c of [c1, c2]) {
  await p.evaluate(([lon, lat]) => map.jumpTo({center:[lon, lat], zoom:10}), [c.lng, c.lat]); await p.selectOption("#size", "10"); await p.waitForTimeout(200);
  await p.click("#go"); const st = await fin(); T.ok(/Terminé et enregistré/.test(st), "zone GTIA analysée (" + st.slice(0, 90) + ")");
  ids.push(await p.evaluate(() => G.id)); }
 // coupure d'un pont de la zone 2 (le plus à l'est, hors de la zone 1), enregistrée avec la zone
 const pont = await p.evaluate(e1 => { const i = G.feats.map((f, i) => [f, i]).filter(([f]) => f.type === "pont" && f.lon > e1).sort((a, b) => b[0].lon - a[0].lon)[0]; if (!i) return null; couper(i[1], "detruit"); return {id:i[0].id, lon:i[0].lon, lat:i[0].lat}; }, c1.lng + 5200/kx);
 await p.waitForFunction(() => !BUSY, null, T_MAP); await p.waitForTimeout(1500); await p.evaluate(() => sauverNom()); await p.waitForTimeout(500);
 T.ok(pont && await p.evaluate(id => idbDo("readonly", s => s.get(id)).then(z => z.coupures.length === 1), ids[1]), "pont de la zone 2 détruit et enregistré avec la zone (" + (pont && pont.id) + ")");
 // 2. refus : zone GTIA et démonstration Division cochées ensemble
 await p.click("#demoDivBtn"); await p.waitForFunction(() => G && G.echelon === "DIV" && G.div && !BUSY, null, {timeout:120000}); await p.waitForTimeout(500);
 const idDiv = await p.evaluate(() => G.id);
 await p.check(`.raccChk[data-id="${ids[0]}"]`); await p.check(`.raccChk[data-id="${idDiv}"]`); await p.waitForTimeout(200);
 const ref = await p.evaluate(() => ({t:$("raccInfo").textContent, dis:$("raccGo").disabled}));
 T.ok(/Raccord impossible/.test(ref.t) && /Échelons différents/.test(ref.t) && ref.dis, "zone GTIA + démonstration Division : raccord refusé, motif affiché (« " + ref.t.slice(0, 110) + "… »), bouton inactif");
 await p.uncheck(`.raccChk[data-id="${idDiv}"]`); await p.check(`.raccChk[data-id="${ids[1]}"]`); await p.waitForTimeout(200);
 await p.evaluate(([lon, lat]) => map.jumpTo({center:[lon, lat], zoom:10.3}), [(bU.w + bU.e)/2, (bU.s + bU.n)/2]); await p.waitForTimeout(400);
 const ok1 = await p.evaluate(() => ({t:$("raccInfo").textContent, dis:$("raccGo").disabled, prev:map.getSource("racc")._data.features.length, rend:map.queryRenderedFeatures({layers:["racc"]}).length}));
 T.ok(!ok1.dis && /2 zones GTIA, maille 100 m/.test(ok1.t) && /19(,1)? × 14(,1)? km = 26\d km²/.test(ok1.t.replace(/[  ]/g, " ")) && /fois la réunion des zones/.test(ok1.t) && /1 coupure/.test(ok1.t),
  "deux zones voisines cochées : emprise (19 × 14 km = 266 km²) et facteur annoncés, 1 coupure à reprendre (« " + ok1.t.slice(0, 160) + "… »)");
 T.ok(ok1.prev === 1 && ok1.rend > 0, "contour de la réunion dessiné sur la carte avant le raccord");
 await p.screenshot({path:path.join(OUT, "raccord-1-selection.png")});
 // 3. raccord : nouvelle zone analysée d'un bloc ; zones sources intactes
 const avant = await p.evaluate(() => idbDo("readonly", s => s.getAll()).then(a => a.length)); bbx.length = 0;
 await p.click("#raccGo"); const st = await fin();
 T.ok(/Terminé et enregistré/.test(st) && /zone raccordée de 2 zones/.test(st) && /1 coupure\(s\)/.test(st) && !/sans ouvrage correspondant/.test(st), "zone raccordée analysée, coupure reprise (« " + st.slice(0, 200) + " »)");
 const a = await p.evaluate(() => { const N = G.n*G.ny, Z = G.masque; let nz = 0, hz = 0; for (let c = 0; c < N; c++) { if (Z[c]) nz++; else if (G.cls.roue[c] === HORS_ZONE && G.v.roue[c] === 0) hz++; }
  return {r:!!G.raccord, src:G.raccord.sources.map(s => s.id), n:G.n, ny:G.ny, N, nz, hz, b:G.b, id:G.id, coupe:G.coupures.map(x => [x.ouvrage, x.i >= 0 && G.coupe[x.i]]), voile:map.getSource("horszone")._data.features.length, nom:G.nom}; });
 T.ok(a.r && a.src.join() === ids.join() && [190, 191].includes(a.n) && [140, 141].includes(a.ny) && a.hz === a.N - a.nz && Math.abs(a.nz/100 - 194) < 2, `zone raccordée : ${a.n} × ${a.ny} mailles, ${a.nz/100} km² dans la réunion (2 × 100 − 6 km² de chevauchement), le reste HORS_ZONE`);
 T.ok(a.coupe.length === 1 && a.coupe[0][1] === 1, "pont détruit de la zone 2 coupé dans la zone raccordée (" + JSON.stringify(a.coupe) + ")");
 const cou = bbx.reduce((u, q) => ({s:Math.min(u.s, q[0]), w:Math.min(u.w, q[1]), n:Math.max(u.n, q[2]), e:Math.max(u.e, q[3])}), {s:90, w:180, n:-90, e:-180});
 T.ok(cou.s <= a.b.s && cou.n >= a.b.n && cou.w <= a.b.w && cou.e >= a.b.e, `OpenStreetMap redemandé sur toute l'emprise de la réunion (${bbx.length} tuiles)`);
 T.ok(a.voile === 1 && /Raccord « .+ » \+ « .+ »/.test(a.nom), `voile « hors zone » affiché ; nom automatique « ${a.nom} »`);
 const lz = await p.evaluate(() => idbDo("readonly", s => s.getAll()).then(all => ({n:all.length, src:all.filter(z => !z.faits.raccord).map(z => z.id), txt:$("zlist").textContent})));
 T.ok(lz.n === avant + 1 && ids.every(id => lz.src.includes(id)) && /raccordée \(2 zones\)/.test(lz.txt), "nouvelle zone enregistrée, zones sources intactes, liste « raccordée (2 zones) »");
 // 4. itinéraire A (zone 1) → B (zone 2) : outil « Couloir A→B »
 await p.click(".ptabs button[data-k=outil]").catch(() => {});
 await p.evaluate(() => document.querySelector('.tool[data-tool="couloir"]').click());
 const xy = ll => p.evaluate(ll => { const q = map.project(ll), m = map.getContainer().getBoundingClientRect(); return [q.x + m.left, q.y + m.top]; }, ll);
 const A = [c1.lng - 3000/kx, c1.lat - 2500/110574], B = [c2.lng + 3000/kx, c2.lat + 2500/110574];
 await p.evaluate(() => map.fitBounds([[G.b.w, G.b.s], [G.b.e, G.b.n]], {padding:{left:420, right:40, top:80, bottom:60}, duration:0})); await p.waitForTimeout(300);
 await p.mouse.click(...await xy(A)); await p.waitForTimeout(300); await p.mouse.click(...await xy(B));
 await p.waitForFunction(() => G.cl.length === 1 && !BUSY, null, T_MAP); await p.waitForTimeout(400);
 const it = await p.evaluate(([e1, w2]) => { const cl = G.cl[0], N = G.n*G.ny, Z = G.masque, LL = []; let dehors = 0; if (!cl.ok) return {ok:false};
  for (let c = 0; c < N; c++) if (cl.m[c]) { if (!Z[c]) dehors++; LL.push(cellLL(c)); }
  return {ok:true, best:cl.best, cnt:cl.cnt, dehors, z1:LL.filter(q => q[0] < w2).length, z2:LL.filter(q => q[0] > e1).length, info:$("toolInfo").textContent}; }, [c1.lng + 5000/kx, c2.lng - 5000/kx]);
 T.ok(it.ok && it.dehors === 0 && it.z1 > 20 && it.z2 > 20, `couloir A (zone 1) → B (zone 2) : meilleur temps ${it.best && (it.best*60).toFixed(0)} min, ${it.cnt} mailles, ${it.z1} dans la zone 1 seule et ${it.z2} dans la zone 2 seule, aucune hors de la réunion`);
 await p.screenshot({path:path.join(OUT, "raccord-2-zone.png")});
 // 5. outil Ennemi : la zone raccordée s'ouvre, contour de la réunion et voile, axe de A à B de part en part
 await p.goto(T.base + "ennemi.html?mode=planification&zone=" + a.id); await prets(p);
 await p.waitForFunction(id => typeof G !== "undefined" && G && G.id === id && calmeEnnemi(), a.id, {timeout:120000}); await calme(p);
 const e = await p.evaluate(() => ({r:!!G.raccord, voile:map.getSource("horszone")._data.features.length, frame:map.getSource("frame")._data.features.length, hors:cellAt({lng:G.b.w + 1e-4, lat:G.b.n - 1e-4}), coupe:G.coupe.reduce((s, v) => s + v, 0)}));
 T.ok(e.r && e.voile === 1 && e.frame === 1 && e.hors === -1 && e.coupe === 1, "Ennemi : zone raccordée ouverte, contour de la réunion et voile, coin vide = hors terrain, pont détruit repris");
 await p.click('#tools button[data-t=dep]'); await p.mouse.click(...await xy(A));
 await p.click('#tools button[data-t=obj]'); await p.mouse.click(...await xy(B)); await calme(p);
 const ax = await p.evaluate(([e1, w2]) => { const r = RP.unites[curU().id]; if (!r || !r.axes.length) return null; const Z = G.masque;
  return r.axes.map(x => ({z1:x.coords.some(q => q[0] < w2), z2:x.coords.some(q => q[0] > e1), dans:x.coords.every(q => { const c = cellAt({lng:q[0], lat:q[1]}); return c >= 0 || dansZoneLL(G, q[0], q[1]); })})); }, [c1.lng + 5000/kx, c2.lng - 5000/kx]);
 T.ok(ax && ax.length >= 1 && ax.every(x => x.z1 && x.z2 && x.dans), `Ennemi : ${ax ? ax.length : 0} axe(s) de la zone 1 à la zone 2, dans la réunion`);
 await p.screenshot({path:path.join(OUT, "raccord-3-ennemi.png")});
 // 6. outil Radars : la zone raccordée s'ouvre, contour et voile
 await p.goto(T.base + "radars.html?zone=" + a.id); await prets(p);
 await p.waitForFunction(id => typeof Z !== "undefined" && Z && Z.kind === "terrain" && G && G.id === id, a.id, {timeout:120000}); await calmeR(p);
 const r0 = await p.evaluate(() => ({zone:!!Z.zone, rac:!!Z.raccord, voile:map.getSource("horszone")._data.features.length, frame:map.getSource("frame")._data.features.length}));
 T.ok(r0.zone && r0.rac && r0.voile === 1 && r0.frame === 1, "Radars : zone raccordée ouverte, contour de la réunion et voile « hors zone »");
 await p.click(".tabs button[data-tab=reseau]"); await p.selectOption("#poseSel", "murin");
 // emplacement dégagé (ni forêt, ni bâti, ni eau) le plus proche du milieu de la jonction
 const site = await p.evaluate(ll => { const n = Z.n, ny = Z.ny, b = Z.b; let best = null, bd = Infinity;
  for (let c = 0; c < n*ny; c++) { if (!Z.ok(c) || Z.couv[c]) continue; const q = [b.w + (c % n + 0.5)/n*(b.e - b.w), b.n - (((c/n) | 0) + 0.5)/ny*(b.n - b.s)], d = Math.hypot(q[0] - ll[0], (q[1] - ll[1])*1.5);
   if (d < bd) { bd = d; best = q; } } return best; }, [(c1.lng + c2.lng)/2, (c1.lat + c2.lat)/2]);
 await p.mouse.click(...await xy(site)); await p.keyboard.press("Escape"); await calmeR(p);
 const r1 = await p.evaluate(() => { const R = RESEAU, N = Z.n*Z.ny; let dehors = 0; if (R && R.cnt) for (let c = 0; c < N; c++) if (R.cnt[c] && !Z.zone[c]) dehors++; return {nb:postes().length, dehors, zk:R && R.zoneKm2, vu:R && R.vuKm2}; });
 T.ok(r1.nb === 1 && r1.vu > 1 && r1.dehors === 0 && Math.abs(r1.zk - a.nz/100) < 1e-6, `Radars : radar sur la jonction, ${r1.vu} km² vus, rien hors de la réunion, surface de référence ${r1.zk} km²`);
 await p.screenshot({path:path.join(OUT, "raccord-4-radars.png")});
 T.ok(p.erreurs.length === 0, "aucune erreur de script " + p.erreurs.join(" | ")); await ctx.close(); });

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
