# BACKLOG — améliorations à traiter

Ce fichier alimente la boucle autonome (voir « Mode d'emploi » en bas). Un point = une amélioration, avec sa **condition de réussite** vérifiable.
Les points marqués **[à valider]** demandent une décision de l'utilisateur : ne pas les traiter seul, poser la question.

Statuts : `[ ]` à faire · `[x]` fait · `[~]` en cours · `[à valider]`

## Priorité haute

- [à valider] **GTIA : pont détruit plus court que la maille contourné par la maille** (constaté le 01/12/2026 en posant le socle Division) : quand les deux extrémités d'un pont tombent dans la même maille de 100 m (pont de moins de 100 m environ, cas courant), le graphe relie chaque extrémité à la maille, donc l'une à l'autre : un pont détruit ou bloqué est contourné. Reproduit sur une grille synthétique (pont de 50 m détruit : la logistique passe encore). Corrigé pour l'échelon Division seulement (`buildNetwork` : un nœud routier n'est relié à sa maille que si le segment vers le centre de la maille ne traverse pas d'eau), pas en GTIA pour ne changer aucun résultat GTIA sans décision du propriétaire.
  Réussite : décision prise ; si la règle est étendue au GTIA, `tests/moteur.js` mis à jour (références de non-régression recalculées et expliquées) et un test de pont court détruit en GTIA.
- [ ] **Largeur mesurée d'un affluent à sa confluence** (constaté le 01/12/2026 sur la démonstration Division) : un affluent dont la ligne OSM se prolonge jusqu'à l'axe de la rivière principale dessinée en surface reçoit comme largeur mesurée (`wm`, plus grande largeur locale) une corde de la surface de la rivière principale (491 m pour un affluent de 20 m) : il devient infranchissable à gué. Concerne aussi le GTIA. Piste : ignorer les points de mesure situés dans la surface d'un autre cours d'eau, ou ne retenir que la surface qui contient la plus grande part du tronçon.
  Réussite : test dans `tests/moteur.js` (affluent prolongé dans une rivière en surface : largeur mesurée = celle de l'affluent ou non mesurée).

- [ ] **Vérifier l'outil Radars avec un vrai relief** (`radars.html`, grande zone puis zone terrain) : lancer « Charger le relief ici » sur une vraie région (réseau normal), chercher, comparer le meilleur site radar à la géographie connue (les sites hauts doivent ressortir pour les cibles basses).
  Réussite : un compte rendu avec captures ; les écarts avec l'intuition sont expliqués (maille, mât, altitude de la cible).
- [ ] **Lisibilité des axes sur téléphone** (retour utilisateur) : vérifier sur un vrai terrain que les trois axes se distinguent (couleur, trait) et que les horaires ne se chevauchent pas ; décaler ou regrouper les étiquettes proches.
  Réussite : capture Pixel 7 sur une zone de 20 km avec 3 axes, étiquettes lisibles.
- [~] **Temps de calcul sur téléphone** : mesurer l'ouverture d'une zone de 20 km (maille 100 m) dans l'outil Ennemi ; si plus de 8 s, passer le calcul lourd dans un Web Worker.
  Réussite : message de progression visible, interface jamais figée plus de 1 s.
  Fait le 12/11/2026 sur PC (Chromium) : calculs Ennemi par étapes, recherche de chemins découpée (`searchEtapes`), barre de progression et « Arrêter » ; gel maximal ≈ 0,3 s sur 500 × 500 (avant ≈ 2 s). Reste : mesure sur un vrai téléphone ; le temps total n'a pas baissé (Web Worker non fait).
- [ ] **Outil Ennemi : plusieurs objectifs enchaînés** : aujourd'hui l'axe va à l'objectif le plus proche (en temps de trajet) ; proposer un axe qui passe par les objectifs dans l'ordre (objectif intermédiaire, puis final).
  Réussite : deux objectifs posés → un axe qui les relie dans l'ordre, horaires à chacun ; test sur `terrain-demo.json`.
- [ ] **Outil Ennemi : essai sur un vrai terrain de 20 à 50 km** (zone analysée dans l'outil Terrain) : axes, horaires, zones à survoler, temps de calcul et gel mesurés.
  Réussite : compte rendu avec captures ; gel < 1 s.
- [ ] **Outil Ennemi : étiquettes qui se chevauchent** (regroupement et jalon proches, zone à survoler sur un contact) : décaler ou masquer par collision.
  Réussite : capture sans chevauchement sur la démonstration à deux unités.
- [ ] **Chars : tenir compte du couvert** (défilement, lisière, crête) en plus du champ de tir : un bon emplacement est caché de l'ennemi.
  Réussite : le résultat distingue « vu de loin » et « abrité » ; test sur relief synthétique avec une crête.

- [à valider] **Seuils de gué par classe** (`eau_largeur_max_m`, `eau_profondeur_max_m`, `franchissement_eau_min`, valeurs supposées `eau.*`) : inventés ; à fixer par le propriétaire (doctrine, fiches véhicules).
- [ ] **Essais réels du produit Terrain** (contrat v3, lots A-B-C) : analyse 50 × 50 km près de Naples sur les vrais serveurs Overpass (Europe, puis principal, puis private.coffee) ; mer et trait de côte justes sur une vraie côte ; part des rivières avec `depth` renseigné dans OSM.
  Réussite : compte rendu (durées par phase, serveurs utilisés, captures de la côte, verdicts de gué d'un pont coupé).
- [ ] **Étape « Couloirs A→B »** d'un seul bloc (≈ 2 s sans réponse sur 50 km, mesuré par `tests/donnees.js`) : la découper en séquences.

### Échelon Division (après l'intégration du 01/12/2026)

- [ ] **Essai réel d'une zone Division de 120 × 40 km, sur un PC de l'utilisateur** (à faire par l'utilisateur : le conteneur de développement n'atteint ni Overpass ni les tuiles de relief). Outil Terrain, échelon « Division », analyser une vraie zone ; noter le temps de téléchargement des 12 tuiles OpenStreetMap « structurantes » (environ 20 km) et du relief, les refus ou délais dépassés des serveurs Overpass, le temps d'analyse, la taille de la zone enregistrée, le gel de l'interface ; puis ouvrir la même zone dans Ennemi et Radars par le bandeau.
  Réussite : compte rendu avec captures ; si les serveurs refusent ou expirent, taille de tuile réduite dans `PROFILS_OSM.structurant` et test `tests/division.js` adapté.
- [ ] **Valeurs doctrinales de l'échelon Division** : seuils de description des faits de terrain (`P.division`, `DEF_TERRAIN_DIV`), largeur et surface des couloirs de l'outil Ennemi (`DOCTRINE_DIV.axes.couloirs`), doctrine ennemie divisionnaire (`DOCTRINE_DIV` : vitesses, vagues, échelonnement, écart entre unités, préférence aux couloirs), portées et masques radars à 500 m : toutes FICTIVES. À remplacer par des valeurs sourcées (texte de doctrine consulté et cité dans `_sources`).
  Réussite : chaque valeur a une source réelle dans `_sources`, ou reste marquée « à vérifier ».
- [ ] **Pentes en Division** : le relief au niveau 11, échantillonné tous les 250 m, adoucit les pentes (un talus de 100 m n'apparaît pas). Vérifier sur une vraie zone si les seuils de pente du GTIA restent pertinents à 500 m.
  Réussite : comparaison des classes de mobilité d'une même vraie zone en GTIA (100 m) et en Division (500 m), écarts expliqués.
- [ ] **Outil Ennemi en Division : largeur des couloirs** : l'outil Ennemi calcule ses couloirs (`DOCTRINE_DIV.axes.couloirs`, 3 000 m et 20 km², FICTIFS). Les couloirs couvrent environ 90 % de la démonstration, si bien que la préférence change peu les axes : à revoir sur une vraie zone.
  Réussite : valeurs sourcées ou décision de l'utilisateur, test dans `tests/integration-div.js`.
- [ ] **Outil Ennemi en Division : zones à survoler par unité** : classées par masse, l'unité la plus concentrée peut toutes les prendre (dans le test, l'unité du sud n'en a aucune). Répartir un minimum de zones par unité.
  Réussite : avec deux unités et six zones, chaque unité a au moins une zone ; test dans `tests/ennemi-div.js`.
- [ ] **Rendu Division (Ennemi, Terrain)** : étiquettes de départ des unités placées au nord, hors du cadre de la zone ; étiquette d'isochrone « T+120 » qui touche un symbole d'unité ; raster de présence peu contrasté ; Terrain : étiquettes de points hauts en bord de cadre qui débordent un peu, delta et lagunes vérifiés seulement sur données synthétiques.
  Réussite : captures de la démonstration Division sans chevauchement.
- [ ] **Faits complémentaires Division sur un vrai serveur Overpass** (mission 2 du 01/12/2026, essayée seulement sur la démonstration synthétique) : la requête structurante a grossi (gares, aérodromes, ports, barrages, digues, lignes de 60 kV et plus, lieux, gués, côte, zones humides ; ≈ 1,6 ko par tuile au lieu de 0,6). Volume des réponses, durée, refus et délais dépassés inconnus sur une vraie zone de 120 × 40 km ; tensions OSM multiples (« 225000;63000 ») et pistes dessinées en surface vérifiées sur données synthétiques seulement ; `railway=yard` rare dans OSM (triages reconnus surtout par les voies `service=yard`).
  Réussite : compte rendu d'une vraie zone (côtière de préférence : delta, lagune, port) avec captures ; si une tuile est refusée, filtres allégés ou tuiles plus petites, test `tests/division.js` adapté.
- [ ] **Zone plus basse que la retenue d'un barrage** : fait APPROXIMATIF (cote du plan d'eau = altitude médiane de la retenue ou pied + hauteur OSM, mailles de 500 m plus basses dans 10 km, sans écoulement ni volume). À confronter à une carte de zone inondable officielle sur un vrai barrage.
  Réussite : comparaison illustrée ; libellé « approximatif » gardé ou méthode révisée sur décision du propriétaire.
- [ ] **Seuils des faits complémentaires Division** (paliers hypsométriques, creux et longueur des crêtes, rayon de dénivelée, rayon des nœuds routiers et ferroviaires, surface et classes des localités, distance en aval des barrages, portée des vues à longue portée) : tous FICTIFS (`_sources.complements`). Le rayon des nœuds ferroviaires (500 m) est fixé à l'extraction OSM, pas réglable après coup.
  Réussite : valeurs sourcées ou validées par l'utilisateur.
- [x] **Étiquettes du rendu Division recouvertes par les symboles d'ouvrages** (fait le 01/12/2026) : étiquettes des faits dessinées au-dessus des pictogrammes d'ouvrages (sous les marques de coupure) ; un clic sur l'étiquette « Ville-Centre » ouvre la localité. Contrepartie : un ouvrage placé exactement sous une étiquette n'est visible qu'en zoomant (ou en décochant la couche).
- [ ] **Outil « Itinéraire A→B » en Division** : renommé (« couloir » en GTIA) et gardé, puisqu'il trace entre deux points posés par l'utilisateur ; à confirmer par l'officier (le masquer en Division est une ligne de code). La clé `tolerance_couloir` des paramètres et les champs `couloirs` / `couloirs_AB` du fichier gardent leur nom (contrat commun au GTIA).
- [ ] **Nom saisi puis « Analyser la zone »** : le nom va à la nouvelle zone et la zone ouverte reprend son nom d'avant, même si l'utilisateur voulait d'abord la renommer puis analyser une autre zone avec ce même nom affiché ; il la renomme alors après coup (liste des zones). Comportement à confirmer à l'usage.
  Réussite : capture de la démonstration sans recouvrement étiquette / symbole.
- [ ] **Radars en Division : forêts et bâti sous la demi-maille** : une forêt ou un bâti ne masque que s'il couvre au moins la moitié d'une maille de 500 m ; un petit bois ou une lisière ne masquent pas.
  Réussite : décision du propriétaire (garder, ou masque partiel proportionnel à la surface) et test dans `tests/radars-div.js`.

### Rectangle orienté (02/12/2026)

- [ ] **Essai réel d'une zone orientée, sur un PC de l'utilisateur** : fait sur données simulées seulement, **non testé sur serveurs réels**. Analyser une zone Division à 30° puis à 45° (emprise 2,5 puis 2,7 fois le rectangle) : durée, tuiles Overpass refusées ou non, rendu, exports KML et NVG ouverts dans l'outil cible.
  Réussite : compte rendu avec captures ; si la durée est excessive, réduire l'emprise (tuiles hors du rectangle non demandées) et test dans `tests/oriente.js`.
- [ ] **Tuiles hors du rectangle** : OpenStreetMap et relief sont téléchargés sur toute l'emprise englobante, même les tuiles entièrement hors du rectangle. Ne pas demander ces tuiles.
  Réussite : à 45° en Division, nombre de requêtes Overpass réduit, résultats identiques (test Chromium).
- [ ] **Sous-zone GTIA depuis une zone orientée** : la sous-zone n'hérite pas de l'orientation et son carré peut déborder du rectangle. Décider : orientation héritée, ou carré coupé au rectangle.
  Réussite : décision de l'utilisateur et test.
- [ ] **Outil Implantation sur une zone GTIA orientée** : masque appliqué par le moteur, cadre affiché non tourné, non vérifié.
  Réussite : cadre tourné et voile, chars refusés hors zone, test dans `tests/run.js`.
- [ ] **Export KML de l'outil Ennemi** : unités, contacts et nos positions saisis ne sont pas coupés au rectangle (choix : ce sont des saisies). À confirmer.

### Zones voisines raccordées (02/12/2026)

- [ ] **Essai réel sur un PC de l'utilisateur** : fait sur données simulées seulement, **non testé sur serveurs réels**. Raccorder deux zones GTIA voisines de 20 km, puis deux zones Division accolées (240 × 40 km = 9 600 km²) : durée, tuiles Overpass refusées ou non, rendu, itinéraire traversant, exports.
  Réussite : compte rendu avec captures ; plafonds (`RACCORD_MAX_KM2`) confirmés ou ajustés.
- [ ] **Tuiles hors de la réunion** : comme pour le rectangle orienté, relief et OpenStreetMap sont retéléchargés sur toute l'emprise englobante (deux zones en escalier : coins vides téléchargés), et les tuiles déjà reçues pour les zones sources ne sont pas réutilisées (le cache est vidé après chaque analyse réussie ; les tuiles d'une zone raccordée ne coïncident pas avec celles des sources).
  Réussite : tuiles entièrement hors de la réunion non demandées (attention au trait de côte et à la mer, calculés depuis les tuiles) ; test Chromium.
- [ ] **Zones voisines non jointives** : refusées (choix retenu : refus avec l'écart chiffré). Deux zones posées à l'œil ne sont presque jamais exactement accolées : il faut les faire se chevaucher. À reconsidérer si l'usage le demande (tolérance d'écart, ou outil pour accoler une nouvelle zone au bord d'une zone ouverte).
- [ ] **Saisies non reprises** : couloirs A→B, points d'observation et « qui voit » des zones sources ne passent pas dans la zone raccordée (annoncé dans l'interface). Deux coupures du même ouvrage venues de deux zones : toutes deux gardées, la plus récente s'applique.
- [ ] **Outil Implantation** : n'ouvre pas les zones raccordées (grille rectangulaire), comme les zones Division.

### Outil Berges (04/12/2026)

Audit du 04/12 (services réels, code, méthode génie) : corrigés le jour même — îles signalées, crue avec recul de la rive et rive noyée, niveau d'eau protégé des bancs et contrôlé par les voisins, rive et largeur exactes (arêtes des polygones), hauteur de berge = marche raide (≥ 33 %), pentes sur 5 m, gués jamais refusés sur la profondeur supposée, courant × 1,5 (FM 90-13), seuils sourcés (VBCI, Griffon, Leclerc, FM 90-13, PFM 1,80 m, SPRAT ±10 %, PMP, PP-91), relief LiDAR HD puis RGE ALTI, 3 lots en parallèle, arrêt immédiat, verrou de l'interface et de la zone pendant le calcul, import sans mélange, échappement HTML, fiche dans le panneau sur téléphone, export KML / NVG, écran maintenu allumé, station au plus fort débit, filtres BD TOPO par liste blanche (nature, importance).

- [à essayer sur PC / téléphone] Analyse complète de la zone d'essai avec Hub'Eau (jamais atteint sur téléphone à ce jour).
- [lot 2] Enregistrer l'analyse et le cache des altitudes (IndexedDB) : un onglet tué par Android perd tout.
- [lot 2] Relier le curseur de crue à la date du levé LiDAR (dalle) et à la hauteur Hub'Eau de ce jour (`obs_elab`) ; cartes Vigicrues ZIP/ZICH.
- [lot 2] Organisation de la zone de franchissement (FM 3-90.12) : sites regroupés sur 100 à 300 m de front, 300 m entre axes de pont, zones d'appel et d'attente, levées et digues (accès), parc à 1 km.
- [lot 2] Profondeur et courant par bras (répartition du débit) ; bathymétrie GIP Loire Estuaire en aval des Ponts-de-Cé (à demander).
- [lot 2] Portance : BD Charm-50 (BRGM), Géorisques ; défilement (`moteur-radar.js`) ; enchaînement des bras autour des îles.
- [lot 2] Relief par image WMS-R (`image/x-bil;bits=32`, jusqu'à 5010 px) au lieu de lots de points : nom de couche MNT à confirmer.
- [à valider] Seuils encore provisoires : pente de berge PFM, berges et profondeur PMP / PP-91 / PMM-2M, dénivelé entre rives du SPRAT, courant pour le gué à pied.

## Priorité moyenne

- [x] **Radars : plancher de détection plus lisible** : légende chiffrée en mètres faite (13/11/2026, 7 classes). Reste : courbes de niveau de détection tous les 100 m.
- [ ] **Radars, mode Ennemi : importer les axes de l'outil Ennemi** (hors périmètre du lot 2) : lire les axes en planification du travail conservé de `ennemi.html` (même zone terrain) et donner la part de chacun vue par nos radars (mode Ami) ou comparer un axe ennemi et un itinéraire défilé (mode Ennemi).
  Réussite : un axe ennemi importé sur `terrain-demo.json`, part vue affichée, comparée à l'itinéraire défilé.
- [ ] **Radars, mode Ennemi : pénalité par maille vue** : aujourd'hui la pénalité porte sur le TEMPS passé sous vue (une minute vue = N minutes) ; option de pénalité fixe par maille vue (indépendante de la vitesse, une route vue « coûte » autant qu'un champ vu) si l'utilisateur le préfère.
- [ ] **Radars, mode Ennemi : itinéraires sur téléphone réel et grand terrain** (50 km, maille 100 m : deux recherches du moteur terrain, ≈ 2 s chacune) : mesurer le gel.
- [ ] **Radars, contre-batterie : balistique plus juste** (traînée, table de tir, altitude de l'objectif, phase propulsée des roquettes) et **limite haute du faisceau** (site maximal de la barrière de recherche) ; aujourd'hui parabole sans traînée et géométrie seule.
  Réussite : sommet et durée de vol à moins de 10 % d'une table de tir publique pour le 155 mm ; test.
- [à valider] **Radars, contre-batterie : ordre des meilleures positions** (revu le 13/11/2026, `MR.ORDRE_TOPS`) : non repérables d'abord, trajectoire restée dans la zone ; plus grande marge sous le plancher par paliers de 50 m (plafond 1 000 m) ; à marge égale, hors de portée des radars et le plus loin de la zone surveillée ; puis au milieu de la plage de portée utile (et non plus collées à la portée minimale). Paliers et plafonds estimés, à faire valider.
- [à valider] **Radars, contre-batterie : valeurs** à remplacer par des valeurs de référence : temps vu minimal (3 s, estimé), portées minimales estimées (mortier 120 mm, 2S19), portée du COBRA pour les mortiers (inconnue). Portées ennemies vérifiées le 13/11/2026 (2B11 0,5–7,1 km, 2S19 24,7 km, BM-21 9M22U 5–20,4 km : encyclopédie et FAS, fiabilité moyenne).
- [ ] **Radars : export vers les autres outils** (lire `radars-gtia` dans l'outil Ennemi : axes vus, positions de nos radars).
- [à valider] **Radars : valeurs estimées de la bibliothèque** (hauteurs d'antenne, secteur du COBRA, portées par cible du Giraffe 1X et du GM400α) : à remplacer par des valeurs de référence du propriétaire.
- [ ] **Radars : vulnérabilité du site** (visibilité depuis le sol, pente, distance à une route) pour classer autrement les emplacements.
- [ ] **Lien Radars ↔ outil Ennemi (planification)** : mesurer la part de chaque axe ennemi couverte par le radar choisi ; exporter les positions vers « Nos positions » de l'outil Ennemi.
- [ ] **Outil terrain : points hauts amis / ennemis / inoccupés** (défaut 2 de la liste du 16/10) : l'axe discret de la prépa suppose tous les points hauts libres.
- [ ] **Conduite : direction du mouvement** (si le contact avance vers un point connu, étirer la carte de présence dans cette direction).
- [ ] **Chiffres vs niveaux** : vérifier que toute valeur chiffrée à l'écran (zones, axes, couverture) a son niveau forte / moyenne / faible (défaut 5).
- [ ] **Accessibilité tactile** : tailles de boutons ≥ 44 px, contraste des étiquettes sur fond IGN photo.

## À valider avec l'utilisateur

- [à valider] **Doctrine ennemie non classifiée** : remplacer les valeurs fictives (modèles d'unités, vitesses, niveaux) dès réception du document.
- [à valider] **Posture défensive / offensive** : ne plus l'utiliser (retirée du parcours) ; confirmer la suppression définitive de l'archive `ennemi-v2-posture.html`.
- [à valider] **Outil ami** : « prisme terrain » annoncé dans CADRAGE.md ; périmètre à préciser.
- [à valider] **Hébergement** : accès restreint aux outils (aujourd'hui public sur GitHub Pages) si des données sensibles sont saisies.

## Fait récemment

- [x] Zones voisines raccordées (02/12/2026) : choix de 2 zones ou plus du même échelon dans « Zones enregistrées », contrôle (échelons, mailles, zones disjointes, contact en un point, emprise plafonnée) et aperçu, nouvelle zone calculée d'un bloc sur l'emprise de la réunion, masque = réunion des cadres, coupures et saisies d'eau reprises, outils Ennemi et Radars ; zones simples identiques octet pour octet. Non testé sur serveurs réels.
- [x] Rectangle orienté, calcul masqué (02/12/2026) : orientation du cadre (champ et poignée), emprise englobante annoncée, mailles hors zone masquées dans tous les calculs et les rendus, exports KML et NVG coupés, outils Ennemi et Radars masqués ; orientation 0 identique octet pour octet. Non testé sur serveurs réels.

- [x] Outil Terrain Division, faits complémentaires (mission 2, 01/12/2026) : teintes hypsométriques, lignes de crête, dénivelée locale, vues à longue portée réglable, cours d'eau par franchissabilité avec inventaire des ponts / gués / barrages, littoral et zones humides, routes par classe, voies ferrées / gares / triages, nœuds, aérodromes, ports, barrages et zone plus basse que la retenue (approximative), lignes électriques, localités par emprise ; couches à cocher, légende, fiches, KML ; `faits.objets_div` (v4) ; démonstration étendue ; tests Node et scénario PC. Faits seulement, aucune déduction tactique.

- [x] Outil Radars, lot 3 (13/11/2026) : mode Contre-batterie (deux points de vue, systèmes de tir sourcés, trajectoire parabolique comparée au plancher de détection, carte repérable / peu / non repérable, meilleures positions expliquées, trajectoire tracée, calcul par tranches et allégé si besoin) ; export / import `radars-gtia` v1 (trois modes, référence terrain + empreinte ou relief, résultats recalculés identiques) et migration des `implantation-gtia` v1 ; tests Node (98 vérifications, 103 après la vérification indépendante) et trois scénarios navigateur.

- [x] Outil Radars, lot 2 (13/11/2026) : mode Ennemi (radars ennemis repérés / supposés, incertitude de position à enveloppe pessimiste, zones de défilement et plancher, liste des zones défilées, itinéraires le plus rapide et le plus défilé avec tronçons vus en MGRS, mobilité du moteur terrain et coupures, mobilité simplifiée en grande zone) ; tests Node (`tests/radars.js`, 59 vérifications) et deux scénarios navigateur (PC grande zone, téléphone zone terrain).

- [x] Outil Radars `radars.html`, lot 1 (13/11/2026) : bibliothèque sourcée (amis, ennemis, fiabilité par valeur), masques zone terrain (forêts, bâti) / grande zone (relief seul), vu / non vu et plancher chiffré, réseau mixte, trous, recherche et plan à N radars en complément du réseau, « Tester ici » ; `moteur-radar.js` + `tests/radars.js` ; mode Radars retiré d'Implantation.

- [x] Outil Ennemi unique (12/11/2026) : `ennemi.html` branché sur le vrai moteur et le vrai rendu (calcul par étapes, « Arrêter », import / export par le moteur, migration des v1), rendu lissé commun `rendu-lisse.js` (plus de fetch), légende repliable placée sans cacher les objectifs, étiquettes de jalons et d'isochrones corrigées, anciennes pages redirigées, tests `ennemi-ui.js` et `rendu-ennemi.js` sur le moteur réel, `run.js` réécrit pour `ennemi.html`.

- [x] Outil terrain (10/11) : rendu lissé, légende sur la carte, fond à 35 %, cours d'eau en vraies lignes (tracé des ruisseaux conservé), test associé.
- [ ] Reste : mêmes améliorations de rendu dans les outils Implantation et Radars (fait pour l'outil Ennemi par `rendu-lisse.js`).
- [x] Téléchargement OpenStreetMap (10/11) : serveur Europe en premier, délais courts, file par serveur, pause après refus, progression vivante, cache 30 jours, test de repli.
- [ ] Reste : essai réel sur 50 km (Naples) ; source de secours sans Overpass (tuiles vectorielles) à étudier.

- [x] Finitions d'interface : aide au premier lancement (bouton « Aide »), bandeau d'erreur persistant, focus clavier visible, « Maintenant » (conduite), « Copier les horaires » et étiquettes d'axes selon le zoom (prépa).
- [ ] Reste : pastilles radar/altitude sur la carte (Implantation), accueil avec nom de la zone courante et « travail en cours ».

- [x] Outil 1 « Ennemi prépa mission » et outil 2 « Ennemi conduite » (remplacés le 12/11/2026 par l'outil unique `ennemi.html`, modes Planification / Conduite).
- [x] Web app installable (accueil, manifeste, hors ligne), ergonomie téléphone (barre du bas, pastilles).
- [x] Zone courante partagée et travail conservé terrain par terrain.
- [x] Outil 4 « Implantation » (radars et chars) et dossier `tests/`.

## Mode d'emploi de la boucle autonome

À lancer avec `/loop` (voir le prompt dans la conversation) :

1. Lire `CADRAGE.md` et ce fichier ; prendre le premier point non fait qui n'est pas « à valider ».
2. Résumer en 3 lignes ce qui sera fait, puis le faire, en gardant le style du code existant (pas de sigle non expliqué à l'écran, valeurs fictives visibles et modifiables).
3. Lancer `node tests/run.js` ; regarder les captures dans `tests/out/` ; corriger jusqu'à ce que tout passe. Ajouter un test pour chaque nouvelle fonction.
4. Mettre à jour `CADRAGE.md` (état de l'outil) et ce fichier (cocher, noter les limites trouvées).
5. Commiter, pousser, ouvrir la pull request, la fusionner seulement si tous les tests passent.
6. S'arrêter et poser la question si le point demande une décision d'ergonomie ou de doctrine.
7. Terminer par un compte rendu de 5 lignes : fait, testé, limites, prochain point, questions.
