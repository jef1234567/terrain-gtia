/* Tests de calcul de l'outil Ennemi à l'échelon Division (Node pur, sans navigateur) :  node tests/ennemi-div.js   (VERBEUX=1 : réussites aussi)
   Lot « Ennemi DIV » (01/12/2026) :
   - doctrine divisionnaire FICTIVE (DOCTRINE_DIV) : forme, marquage fictif et sources, classes sans fantassin, unités de niveau
     brigade et régiment, vagues, validation selon l'échelon, doctrine GTIA inchangée ;
   - NON-RÉGRESSION GTIA : sur terrain-demo.json, axes, horaires, regroupements, isochrones, présence, scénario et export sont
     identiques à ceux du moteur ennemi d'avant le lot (fichiers du commit du socle, lus par git) ;
   - démonstration Division (terrain-div-demo.json, 240 × 80 mailles de 500 m) : doctrine de l'échelon par défaut, grille
     rectangulaire (lignes du sud comprises), axes nord → sud par les ponts de la grande coupure humide, ponts détruits,
     échelonnement des vagues (heures, tableau), écart entre les axes de deux unités d'une même vague, isochrones et zones à
     survoler à la maille de 500 m, export avec la référence de la zone Division et réimport ;
   - aucune valeur de la doctrine divisionnaire écrite en dur dans le moteur, l'interface ou le rendu ;
   - plus long bloc de calcul sans rendre la main et temps total sur la démonstration Division. */
"use strict";
const fs = require("fs"), path = require("path"), vm = require("vm"), {execFileSync} = require("child_process");
const ROOT = path.resolve(__dirname, "..");
const SOCLE = "85aa5b7";   // commit du socle Division : moteur ennemi d'avant le lot (référence de non-régression GTIA)

let nb = 0, ko = 0;
const ok = (c, msg) => { nb++; if (!c) { ko++; console.log("  ÉCHEC : " + msg); } else if (process.env.VERBEUX) console.log("  ok : " + msg); };
const section = t => console.log("- " + t);
const lire = f => fs.readFileSync(path.join(ROOT, f), "utf8");
// contexte isolé : moteur terrain + doctrine + moteur ennemi (sources données)
function contexte(src){
 const ctx = vm.createContext({console, atob, btoa, performance, setTimeout, requestAnimationFrame:f => setTimeout(f, 0)});
 vm.runInContext("var G = null, P = null;", ctx);
 for (const [f, s] of src) vm.runInContext(s, ctx, {filename:f});
 return new Proxy({}, {get:(_, k) => vm.runInContext(k, ctx)});
}
const M = contexte(["moteur-terrain.js", "doctrine.js", "moteur-ennemi.js"].map(f => [f, lire(f)]));
const ME = M.ME, DD = M.DOCTRINE_DIV;
const DEMO_DIV = () => JSON.parse(lire("terrain-div-demo.json")), DEMO = () => JSON.parse(lire("terrain-demo.json"));
// tableaux binaires → tableaux ordinaires (comparaison de résultats)
const plat = o => JSON.stringify(o, (k, v) => ArrayBuffer.isView(v) ? Array.from(v) : v);
// plus long bloc sans rendre la main (générateur exécuté comme par enSequences) et temps total
const gel = gen => { let max = 0, t = performance.now(), t0 = t, r; while (!(r = gen.next()).done) { const x = performance.now(); max = Math.max(max, x - t); t = x; }
 max = Math.max(max, performance.now() - t); return {max, tot:performance.now() - t0, v:r.value}; };

/* ---------- 1. doctrine divisionnaire ---------- */
section("doctrine Division : fictive, sources, classes, unités, vagues, validation");
{
 ok(DD.echelon === "DIV" && /FICTIF/.test(DD.source) && /remplacer/.test(DD.source) && /inventée/.test(DD.note), "DOCTRINE_DIV marquée FICTIVE (source « FICTIF – à remplacer », note)");
 ok(DD._sources && /Aucune source/.test(DD._sources.echelon_division) && /vérifier/.test(DD._sources.echelon_division) && DD._sources.a_verifier.length > 50, "_sources : aucune source déclarée, valeurs à vérifier listées");
 ok(JSON.stringify(M.DOCTRINE_CLASSES_DIV) === JSON.stringify([...M.ARMS_DIV]), "classes de la doctrine Division = ARMS_DIV du moteur terrain (" + M.DOCTRINE_CLASSES_DIV.join(", ") + ")");
 ok(!("fantassin" in DD.vitesses_pct) && !("fantassin" in DD.unite_par_defaut) && !("fantassin" in DD.a_chercher) && DD.unites_types.every(u => u.classe !== "fantassin" && u.composition.every(c => c.classe !== "fantassin")), "pas de fantassin en Division");
 ok(DD.unites_types.some(u => u.echelon === "brigade") && DD.unites_types.some(u => u.echelon === "regiment") && DD.unites_types.every(u => M.DOCTRINE_ECHELONS_DIV.includes(u.echelon)), "unités types de niveau brigade et régiment (" + DD.unites_types.map(u => u.id).join(", ") + ")");
 ok(DD.unites_types.every(u => u.composition.reduce((a, c) => a + c.nombre, 0) === u.elements), "compositions cohérentes");
 const V = DD.echelonnement.vagues;
 ok(V.map(v => v.id).join() === "e1,e2,reserve" && V.every((v, i) => !i || v.decalage_min > V[i-1].decalage_min) && V[0].decalage_min === 0, "vagues successives : premier échelon (H), second échelon, réserve (décalages croissants)");
 ok(M.validerDoctrine({}, "DIV").ok, "doctrine Division par défaut valide " + M.validerDoctrine({}, "DIV").erreurs.join(" ; "));
 ok(!M.validerDoctrine({}, "DIV").doctrine.vitesses_pct.fantassin && M.validerDoctrine({}).doctrine.vitesses_pct.fantassin, "complétée selon l'échelon (Division sans fantassin, GTIA avec)");
 const s = M.validerDoctrine({horaires:{jalon_km:12}, echelon:"GTIA", _sources:{echelon_division:"x"}, vitesses_pct:{fantassin:{attaque:80}}}, "DIV");
 ok(s.ok && s.doctrine.horaires.jalon_km === 12 && s.doctrine.horaires.halte_duree_min === DD.horaires.halte_duree_min && s.doctrine.echelon === "DIV" && s.doctrine._sources.echelon_division === DD._sources.echelon_division && !s.doctrine.vitesses_pct.fantassin,
  "surcharge partielle : complétée clé par clé, échelon et sources non modifiables, classe fantassin ignorée");
 const e = M.validerDoctrine({unites_types:[{id:"x", nom:"X", classe:"fantassin", echelon:"compagnie", elements:1, front_km:1, prof_km:1, dispersion_min:1, composition:[{nombre:1, classe:"fantassin"}]}],
  echelonnement:{vague_par_defaut:"zz", vagues:[{id:"a", lbl:"a", decalage_min:-5}, {id:"a", lbl:"b", decalage_min:0}]}, axes:{facteur_hors_couloir:0.5, separation_unites:{ecart_m:0, penalite:0.2}}}, "DIV");
 ok(!e.ok && ["classe inconnue « fantassin »", "échelon inconnu « compagnie »", "decalage_min", "en double", "vague_par_defaut", "facteur_hors_couloir", "separation_unites.ecart_m", "separation_unites.penalite", "unite_par_defaut"].every(t => e.erreurs.some(x => x.includes(t))),
  "erreurs détectées : classe et échelon hors Division, vagues (décalage, doublon, défaut), couloir, écart entre unités");
 ok(M.validerDoctrine({unites_types:[{id:"x", nom:"X", classe:"fantassin", echelon:"compagnie", elements:1, front_km:1, prof_km:1, dispersion_min:1, composition:[{nombre:1, classe:"fantassin"}]}]}).erreurs.every(x => !/classe inconnue|échelon inconnu/.test(x)), "la même unité (classe fantassin, échelon compagnie) reste valable en GTIA");
 // doctrine GTIA identique à celle du socle
 let ancienne = null; try { ancienne = execFileSync("git", ["show", SOCLE + ":doctrine.js"], {cwd:ROOT, encoding:"utf8"}); } catch(err) {}
 if (ancienne) { const A = contexte([["doctrine.js", ancienne]]);
  ok(JSON.stringify(A.DOCTRINE) === JSON.stringify(M.DOCTRINE) && JSON.stringify(A.doctrineParDefaut()) === JSON.stringify(M.doctrineParDefaut()) && JSON.stringify(A.validerDoctrine({seuils:{forte_pct:40}})) === JSON.stringify(M.validerDoctrine({seuils:{forte_pct:40}})),
   "doctrine GTIA (DOCTRINE, complément, validation) identique à celle d'avant le lot"); }
 else ok(false, "commit du socle " + SOCLE + " introuvable : non-régression de la doctrine non vérifiée");
}

/* ---------- 2. non-régression GTIA : mêmes résultats que le moteur ennemi d'avant le lot ---------- */
section("non-régression GTIA (terrain-demo.json) : résultats identiques au moteur ennemi d'avant le lot");
{
 let src = null; try { src = ["doctrine.js", "moteur-ennemi.js"].map(f => [f, execFileSync("git", ["show", SOCLE + ":" + f], {cwd:ROOT, encoding:"utf8"})]); } catch(err) {}
 if (!src) ok(false, "commit du socle " + SOCLE + " introuvable : non-régression GTIA non vérifiée");
 else {
  const A = contexte([["moteur-terrain.js", lire("moteur-terrain.js")]].concat(src));
  const calcule = X => { X.chargerTerrain(DEMO()); const E = X.ME, n = X.G.n, ll = (i, j) => X.cellLL(j*n + i), r = {};
   const u = k => E.uniteDepuisType(X.DOCTRINE.unite_par_defaut[k], undefined, {id:"u-" + k, nom:k, depart:ll(10, 20), objectifs:[ll(88, 75)], heure_depart_min:360});
   for (const k of ["chenille", "roue", "logistique", "fantassin"]) { const ax = E.axes(u(k), {amis:[ll(60, 40)]}); r["axes " + k] = ax;
    if (ax[0]) { r["horaires " + k] = E.horaires(ax[0], u(k)); r["regroupement " + k] = E.zonesRegroupement(u(k), {axe:ax[0]}); r["position " + k] = E.positionSurAxe(ax[0], u(k), 400); } }
   const cs = [{id:"c1", unite:"X", lonlat:ll(30, 30), heure_min:600, elements_vus:3}, {id:"c2", unite:"X", lonlat:ll(40, 35), heure_min:630, elements_vus:2}, {id:"c3", unite:"Y", lonlat:ll(70, 60), heure_min:620, elements_vus:1}];
   const us = [Object.assign(u("chenille"), {id:"X"}), Object.assign(u("roue"), {id:"Y", en_mouvement:false})];
   r.iso = E.isochrones(cs, us, 660); r.presence = E.presence(us, cs, 660, {axes_prevus:{X:r["axes chenille"]}});
   const scen = {id:"s1", nom:"S", mode_action:"attaque", heure_depart:"05:00", axe_choisi:{}, unites:[Object.assign(u("chenille"), {id:"a"}), Object.assign(u("roue"), {id:"b", depart:ll(15, 80)})]};
   r.scenario = E.scenario(scen); r.planifiee = E.unitePlanifiee(scen.unites[0], scen);
   const ex = E.exporter({nom:"t", nos_positions:[{id:"p1", nom:"P", lonlat:ll(60, 40)}], planification:{scenarios:[scen]}, conduite:{heure_min:660, unites:us, contacts:cs}}, {resultats:true, date:"d"});
   delete ex.t; delete ex.resultats.heure_calcul; r.export = ex; r.reference = E.referenceTerrain();
   return r; };
  const avant = calcule(A), apres = calcule(M);
  for (const k of Object.keys(avant)) ok(plat(avant[k]) === plat(apres[k]), "GTIA identique au moteur d'avant le lot : " + k);
  ok(!("echelon" in apres.export) && !("echelon" in apres.reference) && !("vague" in apres.planifiee) && !apres.scenario.echelonnement, "GTIA : ni échelon, ni vague, ni échelonnement dans les résultats et le fichier");
 }
}

/* ---------- 3. démonstration Division : doctrine de l'échelon, grille rectangulaire, axes, ponts ---------- */
section("démonstration Division : doctrine de l'échelon, grille 240 × 80, axes par les ponts, ponts détruits");
const G = () => M.G;
const LL = (x, y) => { const b = G().b; return [b.w + x/120*(b.e - b.w), b.s + y/40*(b.n - b.s)]; };   // repère de la démonstration (km)
const UD = (id, type, dep, obj, extra) => ME.uniteDepuisType(type, DD, Object.assign({id, nom:id, depart:dep, objectifs:obj ? [obj] : [], heure_depart_min:240}, extra || {}));
{
 M.chargerTerrain(DEMO_DIV());
 ok(G().echelon === "DIV" && G().n === 240 && G().ny === 80 && G().cell === 500 && M.armes().join() === "chenille,roue,logistique", "zone Division ouverte : 240 × 80 mailles de 500 m, trois classes");
 ok(ME.classes("DIV").join() === "chenille,roue,logistique" && ME.classes().includes("fantassin"), "ME.classes selon l'échelon");
 const ref = ME.referenceTerrain();
 ok(ref.echelon === "DIV" && ref.nx === 240 && ref.ny === 80 && ref.n === 240 && ref.maille_m === 500 && /^e[0-9a-f]{8}$/.test(ref.empreinte) && ref.empreinte === ME.empreinteTerrain(DEMO_DIV()), "référence de la zone Division : échelon, nx, ny, empreinte du document");
 // doctrine par défaut = doctrine de l'échelon de la zone ouverte
 const u = UD("b1", "bde-meca", LL(20, 37), LL(30, 3));
 const t0 = performance.now(), ax = ME.axes(u), tAx = performance.now() - t0, axD = ME.axes(u, {doctrine:DD});
 ok(ax.length >= 1 && plat(ax) === plat(axD), "sans doctrine donnée, le moteur prend la doctrine Division (" + ax.length + " axes, " + Math.round(tAx) + " ms)");
 ok(ME.axes(UD("f", "bde-meca", LL(20, 37), LL(30, 3), {classe:"fantassin"})).manque.includes("classe inconnue « fantassin »"), "classe fantassin refusée sur une zone Division");
 const a = ax[0], riv = G().rivs.find(r => r.nm === "Rivière de démonstration");
 const ponts = G().feats.filter(x => x.type === "pont" && M.distTrace([x.lon, x.lat], riv.g) < 300).map(x => x.id);
 ok(a.coords[0][1] > a.coords[a.coords.length - 1][1] && a.ouvrages.some(id => ponts.includes(id)), "axe nord → sud : franchit la grande coupure humide par un de ses ponts (" + a.ouvrages.filter(id => ponts.includes(id)).join(", ") + ")");
 ok(a.longueur_km > 30 && a.longueur_km < 120 && a.temps_min > 0, `axe de ${a.longueur_km.toFixed(1)} km en ${Math.round(a.temps_min)} min`);
 const h = ME.horaires(a, u, {doctrine:DD}), pas = h.jalons.filter(j => /^Point à/.test(j.nom)).map(j => j.distance_km);
 ok(h.jalons.length >= 4 && pas.length >= 1 && pas.every((d, i) => !i || d - pas[i-1] >= DD.horaires.jalon_km - 1e-9), "jalons tous les " + DD.horaires.jalon_km + " km au moins (doctrine Division) : " + h.jalons.map(j => j.nom).join(" ; "));
 ok(h.arrets.some(x => x.genre === "regroupement") || ME.zonesRegroupement(u, {axe:a}).manque, "regroupement prévu le long de l'axe (ou raison donnée)");
 // ponts de la grande coupure détruits : plus d'axe du nord au sud
 const d = DEMO_DIV(); d.coupures = G().feats.filter(x => ponts.includes(x.id)).map((x, q) => ({ouvrage:x.id, type:"pont", etat:"detruit", lon:x.lon, lat:x.lat, t:q}));
 M.chargerTerrain(d);
 const ax2 = ME.axes(UD("l1", "grpt-log", LL(20, 37), LL(30, 3)));
 ok(!ax2.length && /Aucun passage/.test(ax2.manque), "ponts de la grande coupure détruits : aucun axe nord → sud pour la logistique (« " + ax2.manque + " »)");
 M.chargerTerrain(DEMO_DIV());
}

/* ---------- 4. échelonnement des vagues, écart entre unités, couloirs ---------- */
section("échelonnement des vagues, écart entre les axes d'une même vague, couloirs de mobilité");
{
 const V = DD.echelonnement.vagues, dec = id => V.find(v => v.id === id).decalage_min;
 const scen = {id:"s1", nom:"S", mode_action:"attaque", heure_depart:"04:00", axe_choisi:{}, unites:[]};
 const p1 = ME.unitePlanifiee({id:"a", vague:"e2"}, scen, DD), p2 = ME.unitePlanifiee({id:"b"}, scen, DD), p3 = ME.unitePlanifiee({id:"c", vague:"reserve", heure_depart:"05:10"}, scen, DD);
 ok(p1.heure_depart_min === 240 + dec("e2") && p1.vague === "e2" && p2.vague === DD.echelonnement.vague_par_defaut && p2.heure_depart_min === 240 && p3.heure_depart_min === 310 && p3.vague === "reserve",
  "heure de départ : heure du scénario + décalage de la vague ; vague par défaut ; heure propre prioritaire");
 const U = (id, type, dep, obj, vague) => ME.uniteDepuisType(type, DD, {id, nom:id, depart:dep, objectifs:[obj], vague});
 scen.unites = [U("b1", "bde-meca", LL(20, 37), LL(30, 3), "e1"), U("b2", "bde-chars", LL(60, 37), LL(55, 3), "e1"), U("r1", "rgt-moto", LL(22, 38), LL(32, 4), "e2"), U("l1", "grpt-log", LL(60, 38), LL(55, 6), "reserve")];
 const g = gel(ME.scenarioEtapes(scen, {doctrine:DD})), R = g.v, E = R.echelonnement;
 console.log(`  scénario Division (4 unités, 3 vagues) : temps total ${Math.round(g.tot)} ms, plus long bloc sans rendre la main ${Math.round(g.max)} ms`);
 ok(Object.values(R.par_unite).every(p => p.axes.length && p.horaires.jalons.length), "quatre unités : axes et horaires");
 ok(R.par_unite.r1.unite.heure_depart_min === 240 + dec("e2") && R.par_unite.l1.unite.heure_depart_min === 240 + dec("reserve"), "départs décalés selon la vague");
 ok(E.vagues.map(v => v.id).join() === "e1,e2,reserve" && E.vagues[0].unites.length === 2 && E.vagues.every(v => v.fin_min >= v.arrivee_min && v.arrivee_min > v.depart_min), "tableau d'échelonnement : vagues dans l'ordre, tête avant queue, départ avant arrivée");
 ok(E.ecarts.length === 2 && E.ecarts.every(x => isFinite(x.ecart_min)) && Math.abs(E.ecarts[0].ecart_min - (E.vagues[1].arrivee_min - E.vagues[0].fin_min)) < 1e-9, "écarts entre vagues (" + E.ecarts.map(x => Math.round(x.ecart_min) + " min").join(", ") + ")");
 const q = E.vagues[0].unites.find(x => x.id === "b1"), ab1 = R.par_unite.b1.axes.find(a => a.genre === R.par_unite.b1.axe_choisi);
 ok(Math.abs(q.arrivee_queue_min - (q.arrivee_min + scen.unites[0].prof_km/(ab1.longueur_km/ab1.temps_min))) < 1e-6, "arrivée de la queue = tête + profondeur à la vitesse moyenne de l'axe");
 // deux brigades de la même vague, parallèles à 10 km : avec la règle, la seconde s'écarte de l'axe de la première
 const deux = sep => { const s = {id:"s2", nom:"S2", mode_action:"marche", heure_depart:"04:00", axe_choisi:{}, unites:[U("x1", "bde-meca", LL(56, 36), LL(56, 4), "e1"), U("x2", "bde-meca", LL(66, 36), LL(66, 4), "e1")]};
  const Dx = sep ? DD : M.completerDoctrine({axes:{separation_unites:{ecart_m:DD.axes.separation_unites.ecart_m, penalite:1}}}, "DIV");
  const r = ME.scenario(s, {doctrine:Dx}), a1 = r.par_unite.x1.axes[0], a2 = r.par_unite.x2.axes[0];
  const c1 = new Set(a1.noeuds.map(w => w < G().n*G().ny ? w : G().R.cell[w - G().n*G().ny]));
  return a2.noeuds.map(w => w < G().n*G().ny ? w : G().R.cell[w - G().n*G().ny]).filter(c => c1.has(c)).length/a2.noeuds.length; };
 const sans = deux(false), avec = deux(true);
 ok(avec < sans, `écart entre unités d'une même vague : part commune des deux axes ${Math.round(sans*100)} % sans la règle, ${Math.round(avec*100)} % avec`);
 // couloirs de mobilité : la règle ne joue que si G.corr existe ; temps de l'axe = vrai temps de trajet (pas multiplié)
 const u = UD("c1", "rgt-meca", LL(10, 30), LL(110, 30)), a = ME.axes(u, {doctrine:DD})[0], b = ME.axes(u, {doctrine:M.completerDoctrine({axes:{facteur_hors_couloir:1}}, "DIV")})[0];
 const hors = x => x.noeuds.filter(w => w < G().n*G().ny && !G().corr.chenille[w]).length;
 ok(a && b && hors(a) <= hors(b) && Math.abs(a.temps_min - a.tn[a.tn.length - 1]) < 1e-9, `couloirs : mailles de l'axe hors couloir ${hors(a)} avec la préférence, ${hors(b)} sans ; temps = vrai temps de trajet`);
}

/* ---------- 5. conduite sur 120 km : isochrones, présence, zones à survoler (maille 500 m) ---------- */
section("conduite sur la démonstration Division : contacts horodatés, isochrones, présence, zones à survoler");
{
 const N = G().n*G().ny;
 const us = [Object.assign(ME.uniteDepuisType("bde-meca", DD), {id:"X", nom:"X"}), Object.assign(ME.uniteDepuisType("rgt-moto", DD), {id:"Y", nom:"Y"})];
 const cs = [{id:"c1", unite:"X", lonlat:LL(30, 30), heure_min:600, elements_vus:20}, {id:"c2", unite:"X", lonlat:LL(34, 24), heure_min:640, elements_vus:30}, {id:"c3", unite:"Y", lonlat:LL(105, 5), heure_min:630, elements_vus:12}];
 const gI = gel(ME.isochronesEtapes(cs, us, 660, {doctrine:DD})), iso = gI.v;
 ok(iso.arrivee_min.length === N && iso.delais.join() === DD.isochrones_min.conduite.join() && iso.contacts_places.every(x => x.maille >= 0), "isochrones : grille 240 × 80, délais de la doctrine Division, trois contacts placés");
 let sud = 0; for (let c = 70*G().n; c < N; c++) if (iso.arrivee_min[c] <= 660) sud++;
 ok(sud > 0 && iso.atteint[iso.contacts_places.find(x => x.contact === "c3").maille] === 1, "lignes du sud de la zone atteintes (contact à 5 km du bord sud, " + sud + " mailles des lignes 70 à 79)");
 const gP = gel(ME.presenceEtapes(us, cs, 660, {doctrine:DD})), pr = gP.v;
 ok(Math.abs(pr.total - (us[0].elements - 30 + us[1].elements - 12)) < 1e-3 && pr.Q.length === N, `présence : masse = éléments non vus (${Math.round(pr.total)})`);
 ok(pr.zones.length >= 2 && pr.zones.every(z => z.rayon_m === DD.zones_a_survoler.rayon_m && z.a_chercher && z.niveau), `zones à survoler : ${pr.zones.length}, rayon de la doctrine Division (${DD.zones_a_survoler.rayon_m} m), quoi chercher`);
 const ec = Math.max(1, Math.round(DD.zones_a_survoler.rayon_m/G().cell))*DD.zones_a_survoler.espacement_rayons*G().cell;
 ok(pr.zones.every((z, i) => pr.zones.slice(0, i).every(y => M.distM(y.lonlat, z.lonlat) > ec*0.99)), "zones espacées d'au moins " + ec + " m");
 let qs = 0; for (let c = 60*G().n; c < N; c++) qs += pr.Q[c];
 ok(qs > 1, `présence calculée jusqu'aux lignes du sud de la zone (unité Y : ${Math.round(qs)} éléments attendus dans le quart sud)`);
 console.log(`  conduite Division (2 unités, 3 contacts) : isochrones ${Math.round(gI.tot)} ms (bloc max ${Math.round(gI.max)} ms), présence ${Math.round(gP.tot)} ms (bloc max ${Math.round(gP.max)} ms)`);
}

/* ---------- 6. export ennemi-gtia avec la référence de la zone Division, réimport ---------- */
section("export ennemi-gtia (zone Division) et réimport");
{
 const etat = {nom:"Travail Division", doctrine_surcharge:{horaires:{jalon_km:15}}, nos_positions:[{id:"p1", nom:"PC", lonlat:LL(50, 10)}],
  planification:{scenarios:[{id:"s1", nom:"S", mode_action:"attaque", heure_depart:"04:00", axe_choisi:{}, unites:[UD("b1", "bde-meca", LL(20, 37), LL(30, 3), {vague:"e1", heure_depart_min:undefined}), UD("r1", "rgt-moto", LL(22, 38), LL(32, 4), {vague:"e2", heure_depart_min:undefined})]}]},
  conduite:{heure_min:660, unites:[Object.assign(ME.uniteDepuisType("rgt-meca", DD), {id:"X", nom:"X", vague:"e1"})], contacts:[{id:"c1", unite:"X", lonlat:LL(30, 30), heure_min:600, elements_vus:20}]}};
 const doc = ME.exporter(etat, {resultats:true, date:"test"}), j = JSON.parse(JSON.stringify(doc));
 ok(j.format === "ennemi-gtia" && j.version === 3 && j.echelon === "DIV" && j.terrain.echelon === "DIV" && j.terrain.nx === 240 && j.terrain.ny === 80 && j.terrain.id === G().id, "export : ennemi-gtia v3, échelon DIV, référence de la zone Division (id, nx, ny, empreinte)");
 ok(j.planification.scenarios[0].unites.map(u => u.vague).join() === "e1,e2" && j.resultats.echelonnement.s1.vagues.length === 2 && j.resultats.horaires.s1.r1.vague === "e2", "vagues des unités et tableau d'échelonnement joints");
 ok(!JSON.stringify(j).includes("fantassin"), "aucune classe fantassin dans le fichier");
 const im = ME.importer(j);
 ok(!im.refus && im.verification.ok && im.etat.planification.scenarios[0].unites.map(u => u.vague).join() === "e1,e2" && im.etat.doctrine_surcharge.horaires.jalon_km === 15, "réimport sur la zone Division : référence vérifiée, vagues et surcharge de doctrine reprises");
 const j2 = JSON.parse(JSON.stringify(j)); j2.planification.scenarios[0].unites[0].classe = "fantassin"; j2.doctrine_surcharge = {echelonnement:{vague_par_defaut:"inconnue"}};
 const im2 = ME.importer(j2);
 ok(im2.etat.planification.scenarios[0].unites[0].classe === "chenille" && im2.avertissements.some(x => /classe inconnue « fantassin »/.test(x)) && im2.avertissements.some(x => /doctrine du fichier invalide/.test(x)), "réimport : fantassin ramené au chenillé et doctrine Division invalide refusée, avec avertissements");
 M.chargerTerrain(DEMO());
 const im3 = ME.importer(j);
 ok(im3.refus && im3.verification.raison === "id", "fichier Division sur une zone GTIA : refus (autre terrain)");
 M.chargerTerrain(DEMO_DIV());
}

/* ---------- 7. aucune valeur de la doctrine Division écrite en dur ---------- */
section("aucune valeur de la doctrine Division écrite en dur dans le moteur, l'interface ou le rendu");
{
 // même contrôle que tests/ennemi.js (blocs I et I bis), appliqué aux valeurs de DOCTRINE_DIV
 const valeurs = new Set(), cles = new Map(), listes = [];
 (function f(o){ for (const k in o) { const v = o[k];
  if (typeof v === "number") { (cles.get(k) || cles.set(k, new Set()).get(k)).add(v); if (![0, 1, 2, 3].includes(v)) valeurs.add(v); }
  else if (Array.isArray(v) && v.length > 1 && v.every(x => typeof x === "number")) { listes.push(v); v.forEach(x => valeurs.add(x)); }
  else if (v && typeof v === "object") f(v); } })(DD);
 const src = lire("moteur-ennemi.js").replace(/\/\*[\s\S]*?\*\//g, " ").replace(/\/\/[^\n]*/g, " ").replace(/`(?:\\.|[^`\\])*`/g, "``").replace(/"(?:\\.|[^"\\])*"/g, '""').replace(/'(?:\\.|[^'\\])*'/g, "''")
  .replace(/\/(?:\\.|\[[^\]]*\]|[^\/\n\\])+\/[gimsuy]*/g, "/re/");
 const lits = src.match(/(?<![\w.$])(0x[0-9a-f]+|\d+\.?\d*(?:e-?\d+)?|\.\d+)(?![\w$])/gi) || [];
 const PERMIS = new Set(["0", "1", "2", "3", "4", "0.5", "8", "16", "60", "100", "255", "720", "1000", "1440", "1e6", "1e-12", "0x811c9dc5", "0x01000193"]);
 const recopies = [...new Set(lits)].filter(x => valeurs.has(+x) && !PERMIS.has(x.toLowerCase()));
 ok(!recopies.length, "moteur-ennemi.js : aucune valeur de DOCTRINE_DIV recopiée" + (recopies.length ? " ; TROUVÉ : " + recopies.join(" ") : ""));
 const fr = x => String(x).replace(".", "[.,]");
 const chaines = c => { const out = []; let i = 0, prev = "";
  while (i < c.length) { const ch = c[i];
   if (ch === '"' || ch === "'" || ch === "`") { let j = i + 1; while (j < c.length && c[j] !== ch) j += c[j] === "\\" ? 2 : 1; out.push(c.slice(i, j + 1)); i = j + 1; prev = ch; continue; }
   if (ch === "/" && (prev === "" || "(,=:[!&|?{};+".includes(prev))) { let j = i + 1, cl = false; while (j < c.length && (cl || c[j] !== "/") && c[j] !== "\n") { if (c[j] === "\\") j++; else if (c[j] === "[") cl = true; else if (c[j] === "]") cl = false; j++; } i = j + 1; prev = "/"; continue; }
   if (!/\s/.test(ch)) prev = ch; i++; }
  return out; };
 for (const f of ["ennemi.html", "rendu-ennemi.js"]) {
  let s = lire(f); if (f.endsWith(".html")) s = (s.match(/<script>[\s\S]*?<\/script>/g) || []).join("\n");
  const c = s.replace(/\/\*[\s\S]*?\*\//g, " ").replace(/(^|[^:"'`\\])\/\/[^\n]*/g, "$1 ");
  const defauts = [...c.matchAll(/\b([a-z_]+)\s*(?:\|\||\?\?)\s*(\d+(?:\.\d+)?)\b/g)].filter(m => cles.has(m[1]) && +m[2] !== 0).map(m => m[0]);
  ok(!defauts.length, f + " : aucun champ de la doctrine Division avec une valeur par défaut en dur" + (defauts.length ? " ; TROUVÉ : " + defauts.join(" ; ") : ""));
  const textes = chaines(c).map(t => t.replace(/\$\{[^}]*\}/g, "#"));
  const lst = textes.filter(t => listes.some(l => l.slice(1).some((x, i) => new RegExp("(^|[^\\d.,])" + fr(l[i]) + "\\s*[,;]\\s*" + fr(x) + "(?![\\d])").test(t))));
  ok(!lst.length, f + " : aucune liste de la doctrine Division recopiée dans un texte" + (lst.length ? " ; TROUVÉ : " + lst.join(" ; ").slice(0, 300) : ""));
  // feuilles de style injectées par le rendu (« calc(100% - 140px) ») : pas de doctrine, sautées
  const u = textes.filter(t => !/\{[^}]*\d+px[;}]/.test(t)).filter(t => [...t.matchAll(/(^|[^\d.,+±#-])(\d+(?:[.,]\d+)?)\s?(minutes?|min|km|m|%)(?![\w²])/g)].some(m => valeurs.has(+m[2].replace(",", "."))));
  ok(!u.length, f + " : aucune valeur de la doctrine Division suivie d'une unité dans un texte" + (u.length ? " ; TROUVÉ : " + u.join(" ; ").slice(0, 300) : ""));
 }
}

/* ---------- 8. gel : plus long bloc de calcul sans rendre la main sur la démonstration Division ---------- */
section("gel du calcul par étapes sur la démonstration Division (Node)");
{
 const u = UD("b1", "bde-meca", LL(20, 37), LL(30, 3)), gA = gel(ME.axesEtapes(u, {doctrine:DD})), gR = gel(ME.zonesRegroupementEtapes(u, {doctrine:DD, axe:gA.v[0]}));
 console.log(`  axes ${Math.round(gA.tot)} ms (bloc max ${Math.round(gA.max)} ms), regroupement ${Math.round(gR.tot)} ms (bloc max ${Math.round(gR.max)} ms)`);
 ok(gA.max < 1000 && gR.max < 1000, "aucun bloc de plus d'une seconde (axes " + Math.round(gA.max) + " ms, regroupement " + Math.round(gR.max) + " ms)");
 ok(plat(gA.v) === plat(ME.axes(u, {doctrine:DD})), "axes par étapes = axes d'un trait");
}

console.log(`${nb} vérifications, ${ko} échec(s)`);
process.exit(ko ? 1 : 0);
