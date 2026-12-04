/* Essai de bout en bout de berges.html dans un vrai Chromium, services IGN et Hub'Eau SIMULÉS (le conteneur ne les atteint pas).
   PLAYWRIGHT_MODULE=/opt/node-tools/node_modules/playwright node tests/berges-ui.js
   Vérifie : analyse complète (WFS paginé, relief par lots GET, stations), sites colorés, liste, fiche, crue, mode ennemi, export puis import,
   téléphone sans défilement horizontal. Captures dans tests/out/berges-*.png. */
"use strict";
const path = require("path"), fs = require("fs"), http = require("http");
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright");
const MB = require("../moteur-berges.js");
const RAC = path.join(__dirname, ".."), OUT = path.join(__dirname, "out");
fs.mkdirSync(OUT, {recursive:true});
let ok = 0, ko = 0;
const verif = (c, m) => { if (c) { ok++; if (process.env.VERBEUX) console.log("  ok  " + m); } else { ko++; console.log("ÉCHEC " + m); } };

// serveur statique local
const srv = http.createServer((q, r) => { const f = path.join(RAC, decodeURIComponent(q.url.split("?")[0]));
 fs.readFile(f, (e, d) => { if (e) { r.writeHead(404); r.end(); return; }
  r.writeHead(200, {"Content-Type":f.endsWith(".html") ? "text/html" : f.endsWith(".js") ? "text/javascript" : f.endsWith(".css") ? "text/css" : "application/octet-stream"}); r.end(d); }); });

// rivière simulée dans la zone d'essai : bande ouest-est de 120 m, rétrécie à 20 m sur 400 m ; rive nord haute (5 m) dans le tiers ouest
const ZB = [-0.56, 47.38, -0.30, 47.46], P = MB.proj(ZB), yc = P.h / 2;
const ring = [[-50, yc - 60], [8000, yc - 60], [8000, yc - 10], [8400, yc - 10], [8400, yc - 60], [P.w + 50, yc - 60], [P.w + 50, yc + 60], [8400, yc + 60], [8400, yc + 10], [8000, yc + 10], [8000, yc + 60], [-50, yc + 60], [-50, yc - 60]].map(([x, y]) => P.ll(x, y));
const surf = [{type:"Feature", id:"surface_hydrographique.1", properties:{nature:"Ecoulement naturel", persistance:"Permanent", cleabs:"SURF1"}, geometry:{type:"MultiPolygon", coordinates:[[ring.map(c => [c[0], c[1], 15])]]}},   // lon, lat, z comme le WFS réel
 {type:"Feature", id:"surface_hydrographique.2", properties:{nature:"Retenue", cleabs:"SURF2"}, geometry:{type:"Polygon", coordinates:[[P.ll(500, 300), P.ll(700, 300), P.ll(700, 500), P.ll(500, 500), P.ll(500, 300)]]}}];
const routes = [[P.ll(0, yc + 120), P.ll(P.w, yc + 120)], [P.ll(0, yc - 120), P.ll(P.w, yc - 120)]].map(l => ({type:"Feature", properties:{nature:"Route à 2 chaussées", importance:"3"}, geometry:{type:"LineString", coordinates:l}}));
const z = (lon, lat) => { const [x, y] = P.xy(lon, lat), e = x >= 8000 && x <= 8400, h = e ? 10 : 60;
 if (Math.abs(y - yc) <= h) return 15; if (y > yc) return x < P.w / 3 && !e ? 20 : 15.2 + (y - yc - h) * 0.04; return 15.2 + (yc - h - y) * 0.03; };
let nAlti = 0, nWfs = 0, panne = null, reprise = false;
const lo0 = r => new URL(r.request().url()).searchParams.get("lon").split("|")[0];

(async () => {
 await new Promise(r => srv.listen(0, r));
 const base = "http://127.0.0.1:" + srv.address().port + "/";
 const b = await chromium.launch({executablePath:process.env.CHROMIUM || undefined});
 const page = async (vp) => {
  const ctx = await b.newContext({viewport:vp, acceptDownloads:true});
  await ctx.route(/data\.geopf\.fr\/wmts|tile\.openstreetmap|nominatim/, r => r.abort());
  await ctx.route(/data\.geopf\.fr\/wfs/, r => { nWfs++; const u = r.request().url(), start = +(/STARTINDEX=(\d+)/.exec(u) || [0, 0])[1];
   const all = /surface_hydro/.test(u) ? surf : routes, f = start ? [] : all;
   r.fulfill({contentType:"application/json", body:JSON.stringify({type:"FeatureCollection", features:f})}); });
  await ctx.route(/altimetrie/, r => { nAlti++; const U = new URL(r.request().url()), q = r.request().method() === "GET" ? {lon:U.searchParams.get("lon"), lat:U.searchParams.get("lat")} : JSON.parse(r.request().postData());
   if (r.request().method() !== "GET") return r.abort();   // comme le vrai service vu d'un autre site
   if (nAlti === 3 || nAlti === 4) return r.abort();        // coupure passagère : le lot repasse au 3e essai
   if (nAlti === 10) panne = lo0(r);
   if (panne && !reprise && new URL(r.request().url()).searchParams.get("lon").split("|").includes(panne)) return r.abort();   // ce point est en panne quel que soit le lot         // lot toujours en panne au premier passage → « Compléter le relief »
   const lo = q.lon.split("|"), la = q.lat.split("|");
   const lidar = /lidar/.test(U.searchParams.get("resource") || "");   // LiDAR HD absent à l'ouest (x < 1 km) : complété par le RGE ALTI
   r.fulfill({contentType:"application/json", body:JSON.stringify({elevations:lo.map((v, k) => lidar && P.xy(+v, +la[k])[0] < 1000 ? -99999.0 : z(+v, +la[k]))})}); });
  await ctx.route(/hubeau/, r => { const u = r.request().url();
   if (/stations/.test(u)) return r.fulfill({contentType:"application/json", body:JSON.stringify({data:[{code_station:"M530001010", libelle_station:"La Loire à Station simulée <img src=x onerror=window.PIEGE=1>", libelle_cours_eau:"La Loire", longitude_station:-0.45, latitude_station:47.42}]})});
   const g = /grandeur_hydro=(\w)/.exec(u)[1];
   r.fulfill({contentType:"application/json", body:JSON.stringify({data:[{resultat_obs:g === "Q" ? 300000 : 1500, date_obs:"2026-12-04T14:00:00Z", grandeur_hydro:g}]})}); });
  const p = await ctx.newPage(); const err = [];
  p.on("pageerror", e => err.push(e.message)); p.on("console", m => { if (m.type() === "error" && !/Failed to load resource|net::ERR|Failed to fetch|AJAXError/.test(m.text())) err.push(m.text()); });
  await p.goto(base + "berges.html"); return {p, err, ctx};
 };

 // ---- PC ----
 const {p, err} = await page({width:1400, height:900});
 await p.evaluate(() => { DB.ATTENTES_ALTI = [50, 50, 50, 50]; });   // essais rapides pour le test
 await p.waitForFunction(() => document.querySelector("#zTaille").textContent.length > 5);
 verif(/km/.test(await p.textContent("#zTaille")), "zone d'essai posée : " + await p.textContent("#zTaille"));
 verif((await p.$$(".maplibregl-marker")).length === 3, "trois poignées du cadre (déplacer, taille, orientation)");
 await p.fill("#zAz", "30"); await p.press("#zAz", "Tab");
 verif(await p.evaluate(() => etat.cadre.az === 30 && etat.bbox[3] - etat.bbox[1] > 0.09), "orientation saisie : cadre tourné, emprise agrandie");
 // glisser la poignée de déplacement de 100 px vers la droite
 const bx = await (await p.$$(".maplibregl-marker"))[0].boundingBox(), c0 = await p.evaluate(() => etat.cadre.centre[0]);
 await p.mouse.move(bx.x + bx.width / 2, bx.y + bx.height / 2); await p.mouse.down(); await p.mouse.move(bx.x + bx.width / 2 + 100, bx.y + bx.height / 2, {steps:5}); await p.mouse.up();
 verif(await p.evaluate(c => etat.cadre.centre[0] > c, c0), "cadre déplacé à la poignée ✥");
 await p.click("#bDefaut");
 verif(await p.evaluate(() => etat.cadre.az === 0), "zone d'essai rétablie");
 verif(await p.isVisible("#navOutils"), "bandeau de navigation présent");
 await p.click("#bAnalyser");
 verif(await p.evaluate(() => ["#bVue", "#bDefaut", "#fImport", "#pas"].every(x => document.querySelector(x).disabled)), "pendant le calcul : zone, import et espacement verrouillés");
 await p.waitForFunction(() => /Terminé|Échec/.test(document.querySelector("#prog").textContent), null, {timeout:120000});
 let pr = await p.textContent("#prog"); verif(/Terminé/.test(pr) && /200 points/.test(pr), "analyse terminée malgré un lot en panne : " + pr.replace(/\n/g, " / "));
 verif(await p.isVisible("#bReprise"), "bouton « Compléter le relief » proposé");
 verif(await p.evaluate(() => etat.F.some(f => !f.donnees)), "sites du lot en panne : sans donnée");
 reprise = true; const avantRep = nAlti;
 await p.click("#bReprise");
 await p.waitForFunction(() => /Relief complété|Échec/.test(document.querySelector("#prog").textContent));
 pr = await p.textContent("#prog"); verif(/Relief complété/.test(pr) && !/sans relief/.test(pr), "reprise : relief complet (" + pr.replace(/\n/g, " / ") + ")");
 verif(nAlti - avantRep >= 1 && nAlti - avantRep <= 2, "reprise : seuls les points manquants sont redemandés (" + (nAlti - avantRep) + " requête(s))");
 verif(!(await p.isVisible("#bReprise")), "bouton de reprise retiré");
 verif(await p.evaluate(() => etat.pts.some(q => q.src === "ign_rge_alti_wld") && etat.pts.some(q => q.src === "ign_lidar_hd_mnt_mono_wld")), "LiDAR HD d'abord, trous complétés par le RGE ALTI");
 verif(nAlti >= 1 && nWfs >= 2, "services appelés (WFS " + nWfs + ", relief " + nAlti + ")");
 verif(!(await p.evaluate(() => window.PIEGE)), "nom de station piégé : rien n'est exécuté");
 const st = await p.textContent("#stationBoite"); verif(/300 m³\/s/.test(st) && /1,50 m/.test(st), "station Hub'Eau lue (débit, hauteur)");
 const cour = +(await p.inputValue("#courant")); verif(cour > 0 && cour < 3, "courant estimé depuis le débit : " + cour + " m/s");
 verif(await p.evaluate(() => etat.F.every(f => MB.dansCadre(etat.cadreCalc, (f.a[0] + f.b[0]) / 2, (f.a[1] + f.b[1]) / 2))), "tous les sites sont dans le cadre");
 const nb = await p.evaluate(() => etat.F.length); verif(nb > 100, "sites trouvés : " + nb);
 const compte = await p.textContent("#compte"); verif(/favorable/.test(compte) && /défavorable/i.test(compte), "comptes PFM : " + compte);
 await p.screenshot({path:path.join(OUT, "berges-pc.png")});
 // PFM : les sites du tiers ouest (berge nord 5 m) sont défavorables
 const vOuest = await p.evaluate(() => { const m = MB.BIBLIO.find(x => x.id === "pfm-pont"), P = MB.proj(etat.bbox);
  return etat.F.filter(f => f.ax[0] < P.w / 3 - 200 && f.largeur > 100).map(f => MB.verdict(m, f, etat.eau).motifs.join()); });
 verif(vOuest.length && vOuest.every(v => /marche de 5/.test(v)), "PFM refusé sous la berge de 5 m (" + vOuest.length + " sites)");
 await p.click("#liste li[data-id]");
 await p.waitForSelector(".maplibregl-popup .fiche");
 const fi = await p.textContent(".maplibregl-popup .fiche"); verif(/Contrôles/.test(fi) && /À reconnaître/.test(fi) && /PFM/.test(fi), "fiche du site ouverte");
 // SPRAT : le passage de 20 m est favorable
 await p.selectOption("#mat", "sprat");
 const sp = await p.evaluate(() => MB.classer(etat.F, MB.BIBLIO.find(x => x.id === "sprat"), etat.eau).filter(x => x.r.v !== "non").map(x => x.f.largeur));
 verif(sp.length >= 3 && sp.every(L => L <= 24), "SPRAT : sites ≤ 24 m seulement (" + sp.join(", ") + ") " + JSON.stringify(await p.evaluate(() => MB.classer(etat.F, MB.BIBLIO.find(x => x.id === "sprat"), etat.eau).filter(x => x.f.largeur < 30).slice(0, 2).map(x => x.r.motifs))));
 // crue : +5 m noie la berge haute → PFM redevient possible à l'ouest
 await p.selectOption("#mat", "pfm-pont");
 await p.evaluate(() => { const d = document.querySelector("#dh"); d.value = 5; d.dispatchEvent(new Event("input")); });
 const vCrue = await p.evaluate(() => { const m = MB.BIBLIO.find(x => x.id === "pfm-pont"), P = MB.proj(etat.bbox);
  return etat.F.filter(f => f.ax[0] < P.w / 3 - 200 && f.largeur > 100).map(f => ({v:MB.verdict(m, f, etat.eau).v, mo:MB.verdict(m, f, etat.eau).motifs})); });
 verif(vCrue.length && vCrue.every(v => !v.mo.some(x => /marche/.test(x))), "crue de +5 m : berge haute noyée, plus de refus pour la berge " + JSON.stringify(vCrue.filter(v => v.mo.some(x => /marche/.test(x))).slice(0, 2)));
 await p.evaluate(() => { const d = document.querySelector("#dh"); d.value = 0; d.dispatchEvent(new Event("input")); });
 // mode ennemi
 await p.selectOption("#mode", "eni");
 const opts = await p.$$eval("#mat option", o => o.map(x => x.value)); verif(opts.join() === "pmp,pp91,bac-eni", "matériels ennemis : " + opts.join());
 verif(/rive ennemie/.test(await p.textContent("#riveInfo")), "rive de départ = rive ennemie");
 // bibliothèque : valeur saisie
 await p.click(".onglets button[data-t='bib']");
 await p.fill("input[data-m='pmp'][data-k='hautBergeMax']", "10"); await p.press("input[data-m='pmp'][data-k='hautBergeMax']", "Tab");
 verif(await p.evaluate(() => MB.BIBLIO.find(x => x.id === "pmp").s.hautBergeMax.v === 10), "seuil saisi pris en compte");
 // export puis import dans un navigateur vierge
 await p.click(".onglets button[data-t='zone']");
 const [dl] = await Promise.all([p.waitForEvent("download"), p.click("#bExport")]);
 const fx = path.join(OUT, "berges-export.json"); await dl.saveAs(fx);
 const [dk] = await Promise.all([p.waitForEvent("download"), p.click("#bKml")]);
 const fk = path.join(OUT, "berges.kml"); await dk.saveAs(fk); const kml = fs.readFileSync(fk, "utf8");
 verif(/<kml/.test(kml) && (kml.match(/<Placemark>/g) || []).length > 100, "export KML : sites par verdict (" + (kml.match(/<Placemark>/g) || []).length + ")");
 const ex = JSON.parse(fs.readFileSync(fx, "utf8")); verif(ex.type === "berges-gtia" && ex.franchissements.length === nb, "export berges-gtia (" + ex.franchissements.length + " sites)");
 const avant = await p.evaluate(() => MB.classer(etat.F, MB.BIBLIO.find(x => x.id === "pfm-pont"), etat.eau).map(x => x.f.id + x.r.v).sort().join());
 verif(err.length === 0, "aucune erreur JavaScript (PC) " + err.join(" | "));

 const T = await page({width:390, height:844});
 const n0 = nAlti; await T.p.setInputFiles("#fImport", fx);
 await T.p.waitForFunction(() => /Fichier ouvert/.test(document.querySelector("#prog").textContent));
 await T.p.selectOption("#mode", "ami"); await T.p.selectOption("#mat", "pfm-pont");
 const apres = await T.p.evaluate(() => MB.classer(etat.F, MB.BIBLIO.find(x => x.id === "pfm-pont"), etat.eau).map(x => x.f.id + x.r.v).sort().join());
 verif(apres === avant, "import : mêmes verdicts PFM");
 verif(nAlti === n0, "import : aucun nouveau téléchargement de relief");
 await T.p.click("#liste li[data-id]");
 verif(await T.p.isVisible("#ficheBloc .fiche") && !(await T.p.$(".maplibregl-popup")), "téléphone : fiche dans le panneau, pas de popup sous le panneau");
 const debord = await T.p.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
 verif(!debord, "téléphone : pas de défilement horizontal");
 await T.p.screenshot({path:path.join(OUT, "berges-telephone.png")});
 verif(T.err.length === 0, "aucune erreur JavaScript (téléphone) " + T.err.join(" | "));

 await b.close(); srv.close();
 console.log((ko ? "ÉCHEC" : "OK") + " – " + ok + " vérifications réussies, " + ko + " en échec");
 process.exit(ko ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
