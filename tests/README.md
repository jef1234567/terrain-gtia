# Tests de bout en bout

Ouvrent les pages dans un vrai Chromium (PC et téléphone simulé), cliquent comme un utilisateur et vérifient le résultat.

```
node tests/run.js              # tous les scénarios
node tests/run.js implantation # ceux dont le nom contient « implantation »
VERBEUX=1 node tests/run.js    # affiche aussi les vérifications réussies
```

Prérequis : Node 18+, le module `playwright` et un Chromium.
Variables : `PLAYWRIGHT_MODULE` (chemin du module, défaut `playwright`), `CHROMIUM` (exécutable, défaut `/opt/pw-browsers/chromium`).
Exemple dans l'environnement de travail : `PLAYWRIGHT_MODULE=/opt/node-tools/node_modules/playwright node tests/run.js`.

Le fond de carte (IGN, OSM) est coupé pendant les tests (plus rapide, et cela vérifie le repli). Les tuiles de relief sont remplacées par un relief synthétique (plaine à 100 m et une grosse colline) : voir `helpers.js`. Les captures d'écran sont écrites dans `tests/out/` (non versionné).

Les scénarios de l'outil Ennemi visent `ennemi.html` (planification, conduite, téléphone, zone courante et reprise de la planification en conduite, terrain visible et repli du fond, aide au démarrage) ; un scénario vérifie que `ennemi-prepa.html` et `ennemi-conduite.html` redirigent vers `ennemi.html?mode=…` ; le scénario « application » vérifie aussi que la liste de `sw.js` contient tous les fichiers du site et que l'outil Ennemi s'ouvre hors ligne.

Le scénario « MGRS seul, filtre des points, légende, zoom fort » vérifie : aucune coordonnée décimale (nom de zone automatique, barre de survol, fiches de point et de maille), le masquage d'un type de point de franchissement (pont), les libellés de la légende sur la carte, et le rendu lissé au zoom 16 (vue recalculée à la résolution de l'écran, seulement les couleurs de la légende).

Le scénario « saisie sur un cours d'eau, seuils de franchissement » vérifie : fiche du tronçon au toucher (valeurs et origine, verdict par classe, MGRS), saisie refusée si invalide, saisie de profondeur → verdict changé, Annuler / Rétablir, tableau des seuils (valeur négative refusée, profondeur max modifiée → verdict changé, JSON synchronisé), export puis import dans un navigateur vierge (saisie et seuils conservés), saisie hors ligne. Captures dans `/tmp/saisie/`.

Un test qui échoue affiche la vérification en cause. Les scénarios sont indépendants : chacun repart d'un navigateur vierge.

Scénarios de l'outil Radars (`radars.html`) : **PC, grande zone** (relief synthétique) : modes Ami, Ennemi et Contre-batterie actifs, bandeau des masques (relief seul), réseau mixte MURIN + Giraffe 1X, couverture cumulée, portée inconnue signalée, trous, plancher chiffré en mètres, COBRA à secteur orienté (cible obus, MURIN aveugle), Annuler et Ctrl+Z, recherche en complément et plan à 2, « Ajouter au réseau », « Tester ici », bibliothèque (sources, ennemis, valeur saisie, JSON refusé), reprise après rechargement, liste MGRS ; **téléphone, zone terrain** (`terrain-demo.json`) : masques forêts + bâti, forêts qui réduisent la vue, pose au toucher, « Infos », onglets, pas de défilement horizontal ; **mode Ennemi, PC, grande zone** : radars ennemis à part du mode Ami, E1 repéré et E2? supposé à 3 km près (cercle, enveloppe plus large que depuis le centre), zones de défilement (surfaces, liste cliquable avec plancher), radars supposés exclus, mobilité simplifiée signalée et modifiable, A puis B (l'outil passe à B), le plus défilé moins vu et pas plus rapide, tronçons vus en MGRS, pénalité nulle = même chemin, arme / cible incohérentes signalées, Ctrl+Z sur B, liste copiable, reprise (mode, A, B, itinéraires redessinés), retour au mode Ami ; **mode Ennemi, téléphone, zone terrain** : onglet « Itinéraire », radar posé au toucher, mobilité de l'outil terrain et coupures listées, itinéraires sur le moteur terrain (ponts franchis), le plus défilé moins vu, résultats en MGRS, pas de défilement horizontal. **mode Contre-batterie, PC, grande zone** : outils et types propres au mode, Zoopark repéré orienté et Aistyonok supposé (ne voit pas les obus), objectif demandé puis posé, système CAESAR sourcé, surfaces par classe, meilleures positions non repérables d'abord, classes identiques à `MR.contreBatterie`, trajectoire tracée, « Infos », tir courbe (plus repérable), temps vu minimal (peu repérable), mortier 120 mm, azimut + portée, vue amie (COBRA, tirs 2S19 vers lui), Ctrl+Z, liste ; export `radars-gtia` (trois modes, résultats, rasters) puis import dans un navigateur vierge : mêmes réseaux et **mêmes résultats** ; **mode Contre-batterie, téléphone, zone terrain** : mortier et Aistyonok au toucher, résultats, trajectoire, export (référence + empreinte), import dans un navigateur vierge qui demande la zone puis y pose le travail (résultats identiques) ; **ancien fichier** `implantation-gtia` v1 : relief à recharger, radar ennemi repris. Captures `tests/out/radars-*.png` (dont `radars-ennemi-pc.png`, `radars-ennemi-telephone*.png`, `radars-cb-pc.png`, `radars-cb-telephone*.png`, `radars-cb-import.png`).

## Tests de calcul (sans navigateur)

```
node tests/moteur.js           # moteur-terrain.js seul, en Node pur (≈ 10 s)
VERBEUX=1 node tests/moteur.js # affiche aussi les vérifications réussies
```

Grilles synthétiques (pente, eau, pont, coupure, sol sec / humide, les 4 classes), `search` avec options (prédécesseurs, pondération, cible, départs décalés ; identique à l'ancien Dijkstra des pages ennemi), `searchEtapes` et `chamferEtapes` (versions par étapes de l'outil Ennemi : résultats identiques bit à bit à `search` et `chamfer`, avec et sans options, avec ouvrages coupé et dégradé), règle des cours d'eau sans pont, largeur mesurée sur un polygone synthétique, priorité saisie > mesure > étiquette OSM et origine des valeurs, saisies (export, rechargement, repli par position), lecture prudente des largeurs et profondeurs OSM (`metresOSM`), rattachement des pixels d'eau selon la largeur supposée, non-régression sur la démonstration v2 d'origine (`tests/fixtures/terrain-demo-v2.json`), aller-retour export v3 → chargement, lecture d'un fichier version 2, identité fichier / zone enregistrée (voir `CONTRAT-JSON.md`), obstacles en séquences et arrêt.

```
node tests/radars.js           # moteur-radar.js seul, en Node pur (≈ 5 s, 103 vérifications)
```

Bibliothèque (fiabilité et source de chaque valeur, MURIN / GM400α / Giraffe 1X, complément et contrôle d'une saisie), horizon radar en terrain plat conforme à la formule à 4/3 (antenne, cible, k), portées minimale et maximale, secteur orienté, plancher derrière une crête conforme à la géométrie, forêt à hauteur forfaitaire (masque, cible cachée sous le couvert, ignorée en relief seul), dôme large (crête militaire), réseau et trous, recherche (sommet trouvé, classement, plan à 2, complément d'un réseau, avancement) ; mode Ennemi : cercle d'incertitude et enveloppe pessimiste, zone défilée derrière une colline (surfaces, plancher), itinéraires défilés en mobilité simplifiée (crête percée d'une brèche : le plus défilé contourne la bande vue, plus long ; pénalité nulle = chemins identiques ; fantassin plus lent ; passage impossible expliqué) et sur le moteur terrain avec `terrain-demo.json` chargé dans un contexte `vm` (moins vu, pénalité nulle identique, pont détruit évité) ; contre-batterie : bibliothèque (Zoopark, COBRA, Aistyonok par projectile), systèmes de tir sourcés, parabole (45°, angles bas / haut), trajectoire vue en terrain plat, cachée derrière une crête haute, visible en tir courbe, hors de portée ou de secteur, carte des positions (classes, surfaces, meilleures positions et leur ordre : paliers de marge, ex æquo hors de portée départagés par la distance à la zone surveillée et le milieu de la plage de portée utile, durée minimale, azimut, calcul allégé, tranches) ; export / import `radars-gtia` v1 (aller-retour identique, refus des versions et formats inconnus), migration des `implantation-gtia` v1 ; empreinte du terrain identique à celle de l'outil Ennemi.

## Tests du socle de l'échelon Division (01/12/2026)

```
node tests/division.js         # socle Division, Node pur (≈ 10 s)
node tests/donnees.js division # analyse Division dans index.html, serveurs simulés (Chromium, ≈ 10 s)
node tests/perf-div.js         # mesure du gel sur 240 × 80 avec un jeu OSM lourd (Chromium ; MAILLAGE=0.75 pour plus lourd)
```

`tests/division.js` : grille rectangulaire nx × ny (chamfer comparé à la distance 3-4 exacte, obstacles d'un trait = par bandes, mailles ↔ coordonnées), formes carrées identiques à celles d'avant le socle (`chamfer`, `barriers`, `slopes`), calcul complet sur un rectangle (rivière, pont, pont détruit, zones coupées, intervisibilité), pont plus court que la maille détruit (pas de contournement par la maille, Division), contrat v4 (échelon, nx / ny, raster W × Wy, profil OSM, aller-retour octet pour octet, lien parent d'une sous-zone GTIA, v4 sans échelon = GTIA, v5 refusée) et `terrain-demo.json` toujours réexporté en v3 octet pour octet, paramètres Division (pas de fantassin, valeurs d'échelle fictives signalées), requête OpenStreetMap structurante, découpage en tuiles (zones GTIA de 10 à 50 km identiques à l'ancien découpage ; rectangle Division pavé par 12 tuiles d'environ 20 km), pentes d'un plan incliné sur 12 × 4 mailles, démonstration Division (emprise 120 × 40 km, ligne de hauteurs, deux massifs forestiers, trois villes, plan d'eau, réseau, 3 à 5 ponts sur la grande coupure, ponts détruits = sud coupé du nord, plus long bloc de l'ouverture < 1 s), empreinte d'une zone Division identique sur le document et la zone ouverte (outils Ennemi et Radars), et inchangée par les réglages divisionnaires `P.division` (ouverture dans Terrain, fuseaux, effort, couloirs).

## Tests de l'analyse divisionnaire de l'outil Terrain (01/12/2026)

```
node tests/division-terrain.js                  # analyse-division.js sur la démonstration Division, Node pur (≈ 15 s)
node tests/run.js "échelon Division"            # scénarios PC dans Chromium (≈ 30 s chacun), captures tests/out/division-*.png
```

`tests/division-terrain.js` (109 vérifications) : seuils `P.division` (valeurs fictives signalées, sources, complétion d'une zone ancienne, valeurs hors bornes écartées, anciennes clés tactiques ignorées), **absence de tout produit tactique** (couloirs, axes, fuseaux, MSR, zones clés : ni dans les résultats, ni dans les exports, ni dans le source), obstacles majeurs (grande coupure humide avec ses ponts, isolement si les ponts sont détruits, affluent, plan d'eau, massifs, agglomérations, ligne de hauteurs coupée par un col), compartiments sans orientation, points hauts (altitude, proéminence contrôlée sur une grille de valeurs connues, col, dénivelée), ponts détruits, fiche factuelle, cours d'eau coupés au cadre (`AD.couperAuCadre`), polygones KML, emprise d'une sous-zone, plus long bloc de calcul < 1 s, rendu lissé. Le scénario Chromium (1600 × 900) vérifie titres et bandeau « Division », absence des réglages et couches tactiques, couches factuelles, fond GO presque transparent, légende, étiquettes masquées en cas de collision, fiche d'un point haut et d'un compartiment, fiche factuelle, KML et image, rechargement, sous-zone GTIA. `tests/donnees.js` ajoute une zone Division près de la mer d'Azov (données synthétiques) : nom automatique MGRS après une zone GTIA ouverte (bogue du nom repris), nom saisi au clavier (avec et sans Tab) donné à la nouvelle zone sans renommer la zone ouverte, carte recadrée sur les 120 × 40 km, cours d'eau et coupures dans le cadre ; capture `tests/out/division-azov.png`. Le scénario Chromium « échelon Division : vocabulaire, export, fiches des obstacles, étiquettes, légende » vérifie : ni « couloir » ni « axe d'approche » dans le panneau Division (aide du modèle comprise), outil « Itinéraire A→B », export .json sans couloirs, axes ni leurs réglages, fiche propre au clic sur le contour d'un massif, d'une agglomération, d'un plan d'eau, d'une ligne de hauteurs, d'une emprise de localité et de la zone en aval d'un barrage, étiquette de localité au-dessus d'un pont, étiquettes dans le cadre de la zone, légende dépliée sans cacher la zone ; captures `tests/out/division-verif-*.png`.

**Faits complémentaires (mission 2, 01/12/2026)** : `tests/division-terrain.js`, section « faits complémentaires » : seuils nouveaux (FICTIFS, bornes, tableaux croissants), paliers hypsométriques adaptés à l'amplitude, lignes de crête, dénivelée locale, routes par classe (km par classe), nœuds routiers (branches) et ferroviaires, gares et triage, aérodromes (pistes, longueur, revêtement), port, barrage et zone plus basse que la retenue (APPROXIMATIVE, sous la cote, hors retenue et mer, dans la distance), seuil et digue, lignes électriques (400 et 225 kV), localités par emprise et par classe avec leur nom, littoral (côte, mer, lagune, marais, delta à trois bras), cours d'eau par franchissabilité avec ponts, gués et barrages, vues à longue portée (portée réglable : plus courte = moins vue), aller-retour `faits.objets_div` (v4) et lecture d'un ancien v4 sans ce champ, fiche. `tests/division.js` : contenu et taille de la requête OSM structurante (moins de 2 000 octets par tuile), cache `d2`. Scénario PC `tests/run.js` « échelon Division : faits complémentaires » : 17 couches factuelles à cocher, rien de tactique, couleurs de franchissabilité, toutes couches affichées, légende entière (aucun libellé tronqué), aucune étiquette superposée en vue d'ensemble (120 km) et au zoom sur le littoral, fiches au clic (aérodrome, localité, barrage, gare, nœud, route, rivière, maille en zone plus basse que la retenue, delta), portée réglée et portée refusée hors bornes, KML (un dossier par fait), fiche factuelle, légende de la carte en image, gel < 1 s ; captures `tests/out/division-faits-toutes-couches.png`, `division-faits-legende.png`, `division-faits-littoral.png`.

## Tests des lots Ennemi et Radars à l'échelon Division, et de leur intégration (01/12/2026)

```
node tests/ennemi-div.js                          # outil Ennemi en Division, Node pur (75 vérifications)
node tests/radars-div.js                          # outil Radars en Division, Node pur (49 vérifications)
node tests/integration-div.js                     # raccords entre les lots, Node pur (20 vérifications, dont axes ennemis Division comparés au code de main 12d19df lu par git)
node tests/run.js "ennemi Division"               # scénario PC de l'outil Ennemi sur la démonstration Division
node tests/run.js "radars, Division"              # scénario PC de l'outil Radars sur la démonstration Division
node tests/run.js "intégration Division"          # parcours PC Terrain → sous-zone GTIA → Ennemi → Radars → Implantation
```

`tests/ennemi-div.js` : doctrine Division FICTIVE (forme, sources, classes sans fantassin, unités de niveau brigade et régiment, vagues, validation selon l'échelon), **non-régression GTIA** contre le moteur ennemi du socle (fichiers du commit `85aa5b7` lus par git), axes nord-sud par les ponts de la grande coupure, ponts détruits, échelonnement des vagues, écart entre les axes d'une même vague, couloirs, conduite à la maille de 500 m, export et réimport, aucune valeur de doctrine en dur, gel. `tests/radars-div.js` : grille rectangulaire (identité avec la grille carrée), masques à la maille de 500 m, réseau, recherche, itinéraires sur trois classes, contre-batterie, export avec la référence de la zone Division. `tests/integration-div.js` : plus aucun couloir dans `analyse-division.js` ; l'outil Ennemi calcule ses couloirs (`ME.couloirsDiv`, valeurs de `DOCTRINE_DIV.axes.couloirs`, GO seulement, identiques à l'ancien calcul), mêmes axes avec ou sans `analyse-division.js`, surcharge de doctrine prise et validée, ancienne clé `P.division` sans effet, aucun effet en GTIA, itinéraires du mode Ennemi de l'outil Radars sur la mobilité Division (ponts détruits respectés), même empreinte et même référence de zone dans les outils Ennemi et Radars.

Scénario « intégration Division » (PC, 1600 × 950) : démonstration Division ouverte par le lien de l'outil Terrain, bandeau (« Division », Implantation grisé), sous-zone GTIA de 10 km (Overpass et relief simulés) puis retour, outil Ennemi par le bandeau (deux brigades, couloirs calculés par l'outil Ennemi, titre « Ennemi – Division »), outil Radars par le bandeau (mode Ennemi, deux Kredo-M1, itinéraire roue), outil Implantation par le bandeau (confirmation, sous-zone GTIA ouverte, zones Division écartées), gel maximal à chaque étape < 1 s. Captures `tests/out/integration-div-1-terrain.png`, `-2-sous-zone-gtia.png`, `-3-ennemi.png`, `-4-radars.png`, `-5-implantation.png`.

## Tests du rectangle orienté (02/12/2026)

```
node tests/oriente.js                       # Node pur (61 vérifications)
node tests/run.js "rectangle orienté"       # scénario Chromium, PC 1600 × 900 (≈ 30 s)
```

`tests/oriente.js` : géométrie (coins, emprise englobante, masque, découpe des lignes et des anneaux) ; **non-régression à l'orientation 0** : les deux démonstrations (GTIA et Division) recalculées par le code d'une révision de référence (`REF`, par défaut `34b514d`, lue par git) et par le code courant donnent des documents identiques octet pour octet, la même analyse Division, la même fiche et la même empreinte ; zone synthétique masquée (forêt, colline et pont hors du rectangle : absents des comptes, points hauts et ouvrages ; témoin sans orientation qui les compte) ; démonstration Division tournée à 8° (110 × 20 km) ; aller-retour du document ; empreinte ; axes ennemis et radars (balayage, réseau, candidats) sans aucune maille hors zone.

Scénario Chromium « rectangle orienté » (`tests/run.js`) : poignée tirée à la souris vers 30°, champ « Orientation », emprise annoncée (km², facteur) et cadre effectivement dessiné ; analyse Division orientée sur serveurs simulés (jeu de la démonstration Division) ; mailles hors zone masquées, ouvrages et points hauts dans le rectangle, OpenStreetMap demandé sur toute l'emprise ; KML et NVG téléchargés, tous leurs points dans le rectangle (tolérance 1 m) ; outil Ennemi (cadre tourné, voile, départ hors zone refusé, axes dans la zone) ; outil Radars (cadre, voile, radar hors zone refusé, rien de vu hors zone, surface de référence = zone). Captures `tests/out/oriente-1-cadre.png`, `oriente-2-analyse.png`, `oriente-3-ennemi.png`, `oriente-4-radars.png`.

## Tests des zones voisines raccordées (02/12/2026)

```
node tests/raccord.js                       # Node pur (78 vérifications)
node tests/run.js "zones raccordées"        # scénario Chromium PC 1600 × 900 (≈ 40 s)
```

`tests/raccord.js` : géométrie (contour de la réunion de zones accolées bord à bord, décalées, chevauchantes, orientées, disjointes ; point sur la couture dans la réunion ; lignes coupées à la réunion ; anneau coupé en morceaux disjoints sans double compte ; masque ; voile ; exports) ; refus (une zone, même zone deux fois, échelons différents, mailles différentes, zones disjointes avec écart chiffré, contact en un coin, emprise GTIA de 4 500 km² et Division de 4 zones ; cinq zones GTIA et trois zones Division en ligne acceptées) ; zone raccordée synthétique de deux zones GTIA accolées en escalier : itinéraire A (zone 1) → B (zone 2) qui traverse la jonction sur le bord commun sans sortir de la réunion, forêt hors réunion non comptée, coupures reprises par identifiant et par position, saisie d'eau et journal repris, contrat v4 (aller-retour octet pour octet, masque recalculé, `faits.raccord` illisible ignoré), empreinte, axes ennemis de part en part, radar sans maille vue hors zone ; deux moitiés de la démonstration Division raccordées = même terrain ; **non-régression** : démonstrations GTIA et Division, et Division orientée, identiques octet pour octet au code de la révision `REF` (par défaut `fa13df5`, lue par git).

Scénario Chromium « zones raccordées » (`tests/run.js`) : deux zones GTIA de 10 km analysées sur serveurs simulés (la seconde à 9 km à l'est et 4 km au nord), pont de la zone 2 détruit ; zone GTIA + démonstration Division cochées → refus « Échelons différents », bouton inactif ; deux zones voisines cochées → emprise et facteur annoncés, coupure à reprendre, contour de la réunion dessiné ; raccord : nouvelle zone de 190 × 140 mailles environ, 194 km² dans la réunion, reste HORS_ZONE, OpenStreetMap redemandé sur toute l'emprise, pont toujours détruit, zones sources intactes ; couloir A (zone 1) → B (zone 2) dans la réunion, présent dans les deux zones ; outil Ennemi (contour, voile, pont détruit, axe de la zone 1 à la zone 2) ; outil Radars (contour, voile, radar sur la jonction, rien vu hors réunion). Captures `tests/out/raccord-1-selection.png`, `raccord-2-zone.png`, `raccord-3-ennemi.png`, `raccord-4-radars.png`.

## Démonstration Division

`terrain-div-demo.json` (contrat v4, 120 × 40 km, maille 500 m) est fabriqué par `node tests/fabriquer-demo-div.js` dans Chromium, par le chemin réel de l'analyse Division (objets OpenStreetMap synthétiques du profil structurant, relief synthétique, `faitsZoneEtapes`, `nouvelleZone`, `buildNetwork`, `computeEtapes`, `documentTerrain`). `--verifier` vérifie que le fichier est à jour. Contenu : voir `CADRAGE.md`, « Échelon Division ».

## Tests de l'outil Ennemi (sans navigateur)

```
node tests/ennemi.js           # doctrine.js + moteur-ennemi.js + moteur-terrain.js sur terrain-demo.json (Node pur)
```

Étape 0 : chargement sous Node (`require` et contexte partagé), doctrine (classes = ARMS, vitesses par classe × mode, échelons, unités types, regroupement, seuils, délais d'isochrones, validation, surcharge partielle, migration meca/moto/pied), ouverture par étapes de la démonstration v3, cours d'eau guéable par le seul chenillé, référence terrain et empreinte (changée par une coupure ou un seuil), signatures du moteur ennemi. Lot A : axes (coupures, ru par classe), **gué sans ouvrage** (ru de la démonstration, pont coupé, chenillé : franchissement de l'axe avec sa durée, jalon horaire daté, tronçon ; rivière synthétique sans pont), horaires, isochrones multi-contacts, présence, regroupements, export / import v3, migration des v1, aucune valeur de doctrine en dur dans `moteur-ennemi.js`, ni dans `ennemi.html` et `rendu-ennemi.js` (champ de doctrine avec une valeur par défaut chiffrée, liste de doctrine ou valeur de doctrine suivie d'une unité dans un texte ; le contrôle reconnaît les anciennes valeurs en dur du glossaire et du rayon des zones).

`PERF=1 node tests/ennemi.js` ajoute la mesure sur une grille synthétique 500 × 500 : temps de chaque calcul, **gel maximal** (plus long bloc sans rendre la main) des versions par étapes (doit rester sous 0,5 s), `searchEtapes` seul, et identité des axes calculés par étapes et d'un trait.

## Tests de l'interface Ennemi (dans Chromium)

```
node tests/ennemi-ui.js            # ennemi.html avec le VRAI moteur et le VRAI rendu (≈ 3 min)
node tests/ennemi-ui.js import     # ceux dont le nom contient « import »
GRAND=300 node tests/ennemi-ui.js grand   # taille du grand terrain synthétique (défaut 500)
```

Mêmes prérequis et variables que `tests/run.js`. Aucun moteur simulé. Vérifie sur `terrain-demo.json` : ouverture, modes, aucun GPS, MGRS seul (texte, copies et étiquettes de la carte), rendu-terrain.js jamais chargé ; planification à deux unités (axes, axe choisi, horaires avec arrêts et regroupements **identiques à `ME.scenario`**, position de la colonne = `ME.positionSurAxe`), glisser, annuler / rétablir, légende repliable qui ne cache ni départ ni objectif, export v3 (résultats joints) et KML, reprise après rechargement ; conduite : deux contacts à des heures différentes (isochrones **identiques à `ME.isochrones`**, heure d'arrivée au plus tôt sur chaque contact, apport du contact le plus ancien), étiquettes T+x sur le front de leur ligne, zones à survoler, T+x, ennemi connu et scénario repère ; doctrine (glossaire : délais d'isochrones et rayon des zones lus dans la doctrine modifiée, « le plus discret ») ; import d'un `ennemi-prepa-gtia` v1 et d'un `ennemi-conduite-gtia` v1 (terrain inclus), export puis réimport, autre terrain, terrain modifié (refus puis import sur confirmation) ; **fichier d'un autre terrain** : terrain absent → importé quand même sur le terrain ouvert avec avertissement ; terrain enregistré → question, « Annuler » = importé quand même, « OK » = son terrain ouvert ; pont du ru détruit dans le terrain : seul le chenillé passe (à gué), raison affichée pour les autres classes, **gué** dans les franchissements de l'axe (durée), les horaires, les tronçons, la copie, la carte et le KML ; **ergonomie de la carte** en 1500 × 900 et 1366 × 768 : zone cadrée hors du panneau, de la barre et du curseur d'heure, couleurs GO / SLOW-GO / NO-GO / eau dans la légende quand le terrain est affiché, légende compacte repliée par défaut si elle couvre des résultats, étiquettes de départs et de contacts voisins sans chevauchement (zooms 11 et 13 compris) ; grand terrain synthétique **500 × 500** par défaut : progression, **gel maximal mesuré et vérifié à chaque passage** (< 400 ms), bouton « Arrêter » (vitesses restaurées, calcul suivant identique) ; téléphone ; redirections. Captures dans `/tmp/ennemi-ui/`.

## Tests du rendu Ennemi (dans Chromium)

```
node tests/rendu-ennemi.js         # rendu-ennemi.js sur le banc tests/banc-rendu-ennemi.html (≈ 1 min)
```

Résultats factices fabriqués avec le moteur terrain : terrain lissé, axes et plausibilités, points de décision, jalons, colonne, regroupements, saisies, isochrones, présence, légende des seules couches visibles, export KML (XML valide, lon,lat dans l'emprise, dossiers en français), performance du rendu sur 500 × 500 ; rendu lissé par `rendu-lisse.js` (une seule globale `RT`, aucun fetch, erreur claire s'il manque ; `index.html` reprend les mêmes fonctions) ; légende placée sans cacher les objectifs (objectif poussé dans chaque coin) et repliable (son contenu est lu qu'elle soit repliée ou non) ; jalons dessinés au-dessus de la colonne ; étiquettes T+x sur leur ligne, au front. Captures et KML dans `/tmp/rendu-ennemi/`.

## Terrain de démonstration

`terrain-demo.json` (contrat v3) est fabriqué, et non écrit à la main, par `node tests/fabriquer-demo.js` à partir de la démonstration v2 d'origine (`tests/fixtures/terrain-demo-v2.json`, figée, qui sert aussi aux tests de non-régression et de lecture v2 de `tests/moteur.js`) : chargement puis `documentTerrain()`, après ajout d'un affluent de 18 m × 0,9 m (« Ru de démonstration ») guéable par le seul chenillé, avec un pont sur la route tertiaire ouest. `node tests/fabriquer-demo.js --verifier` vérifie que le fichier est à jour (à relancer après tout changement du moteur qui modifie l'export).

## Tests des données (dans Chromium)

```
node tests/donnees.js          # tous les scénarios (≈ 2 min)
node tests/donnees.js mer      # ceux dont le nom contient « mer »
DENSITE=5 node tests/donnees.js grande   # densité du jeu 50 km (défaut 3)
```

Mêmes prérequis et variables que `tests/run.js` (`PLAYWRIGHT_MODULE`, `CHROMIUM`). Récupération des données (`donnees-osm.js`) avec serveurs Overpass et relief simulés (jeu OpenStreetMap synthétique près de Naples) : plusieurs tuiles, tuiles vides en mer et contrôle, bascule de serveur et remise à zéro des échecs, message quand tout échoue, arrêt puis reprise depuis le cache, mer sans trait de côte, grande zone 50 km (temps, réactivité, mêmes grilles en séquences), largeur et profondeur OSM des cours d'eau jusqu'au gué par classe, largeur mesurée sur les rivières dessinées en surface (natural=water + water=river, riverbank, relation avec île). Aucun accès aux vrais serveurs.
