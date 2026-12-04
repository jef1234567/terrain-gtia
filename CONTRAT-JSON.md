# Contrat JSON `terrain-gtia` versions 3 et 4

Un seul document décrit un terrain analysé. **Le fichier exporté (`.json`) et la zone enregistrée dans le navigateur (IndexedDB, base `terrain-gtia`, magasin `zones`, clé `id`) ont exactement le même contenu** : tous deux sont produits par `documentTerrain()` (`moteur-terrain.js`).

**Version 4 (socle de l'échelon Division, 01/12/2026)** : ajoute l'échelon (`echelon` : `"GTIA"` ou `"DIV"`), une grille rectangulaire (`faits.nx` × `faits.ny`), un raster fin de hauteur `faits.Wy`, le profil OpenStreetMap (`faits.profil_osm`) et le lien vers la zone parente (`parent`). **Un document n'est écrit en version 4 que s'il en a besoin** : zone Division, grille non carrée, raster fin différent de 4 pixels par maille, ou sous-zone rattachée à une zone Division (`besoinV4`, `moteur-terrain.js`). Une zone GTIA ordinaire reste écrite en **version 3, octet pour octet comme avant** (non-régression, lisible par les versions précédentes des outils ; vérifié par `tests/division.js` et `node tests/fabriquer-demo.js --verifier`). Un document v3 se lit comme un v4 d'échelon GTIA, `nx = ny = n`, sans parent.

**Un seul chemin de lecture** : `lireTerrain()` puis `ouvrirTerrainEtapes()` (fichier v2, v3 ou v4, zone v3 ou v4, zone enregistrée avant la v3). Les résultats sont **toujours recalculés** à partir des faits et des paramètres : ceux du document servent aux autres outils et à la traçabilité, ils ne sont pas relus. Les paramètres absents sont complétés par `DEF_TERRAIN`, clé par clé (`withDefaultsTerrain`).

## Champs

| Champ | Obligatoire | Contenu |
|---|---|---|
| `format` | oui | `"terrain-gtia"` |
| `version` | oui | `3` ou `4` (un document de version supérieure à 4 est refusé ; la version 2 est lue) |
| `echelon` | v4 (absent en v3) | `"GTIA"` ou `"DIV"` ; absent, ou toute autre valeur, = `"GTIA"`. `"DIV"` : 3 classes (`chenille`, `roue`, `logistique`), paramètres complétés par `DEF_TERRAIN_DIV` |
| `parent` | v4 (absent en v3) | `null`, ou lien vers la zone Division dont une sous-zone GTIA a été ouverte : `{id, nom, bbox:{w,e,s,n}}` (`id` obligatoire, les deux autres facultatifs ; un parent sans `id` est ignoré à la lecture) |
| `id` | oui | identifiant de la zone (clé IndexedDB). Fichier v2 sans `id` : empreinte nom + date + emprise |
| `t` | non | date de création, en ms (tri des zones) |
| `nom`, `date` | oui | nom de la zone, date d'analyse (texte) |
| `note` | non | rappel du contrat |
| `parametres` | oui | jeu **complet** (`DEF_TERRAIN` complété), dont `_sources` |
| `faits.bbox` | oui | `{w, e, s, n}` en degrés |
| `faits.n`, `faits.maille_m` | oui | grille de n × n mailles de `maille_m` mètres (v4 : `n` = `nx`, gardé pour les lecteurs v3) |
| `faits.nx`, `faits.ny` | v4 | grille de `nx` colonnes (ouest → est) × `ny` lignes (nord → sud) ; Division : 240 × 80 mailles de 500 m (120 × 40 km) |
| `faits.sur_echantillonnage`, `faits.W` | oui | raster fin des obstacles : S = `sur_echantillonnage` pixels par maille et par côté (4 ; seule valeur écrite à ce jour, y compris en Division), W = n × S pixels de large |
| `faits.Wy` | v4 | hauteur du raster fin : ny × S pixels |
| `faits.profil_osm` | v4 (facultatif) | `"complet"` (requête OpenStreetMap de l'outil GTIA) ou `"structurant"` (requête allégée de la Division, `donnees-osm.js` : `PROFILS_OSM`) |
| `faits.grilles` | oui | (n × n, ou nx × ny en v4) `altitude_m`, `pente_pct`, `gradient_est`, `gradient_sud`, `fraction_<couche>` (forêt, eau, bâti, marais, vigne, prairie, ruisseau, autoroute, fer, haie, route) |
| `faits.obstacles_fins` | oui | `{bits, donnees}` : raster W × W (v4 : W × Wy, ligne 0 au nord), bits eau 1, ruisseau 2, autoroute 4, fer 8, route 16, haie 32 |
| `faits.voies` | oui | routes, ponts, tunnels, gués OSM : `{hw, br, tu, fd, nm, nd, g}` (ou `{rail:1, br:1, …}`) |
| `faits.points` | oui | nœuds OSM ponctuels : `{id, t: echangeur/pn/gue, lon, lat, nm}` |
| `faits.cours_eau` | oui (peut être `null`) | tronçons de rivières et canaux : `{id, w: largeur OSM m (0 = absente), p: profondeur OSM m (0 ou absent = absente), wm: largeur mesurée sur le tracé m (0 ou absent = non mesurée), k: "r"/"c", nm, g}` (`id` et `wm` depuis le 12/11/2026, facultatifs à la lecture) |
| `faits.ruisseaux` | oui (peut être `null`) | tracés des ruisseaux `[[lon, lat], …]` |
| `faits.objets_div` | v4, Division (facultatif) | objets complémentaires lus dans OpenStreetMap pour la description du terrain Division (voies ferrées, gares, aérodromes, ports, barrages, lignes électriques, lieux, zones humides, côte) : voir « Objets complémentaires de l'échelon Division ». Absent d'une zone GTIA et des documents Division antérieurs au 01/12/2026 |
| `faits.cadre_oriente` | v4, facultatif | rectangle orienté de la zone (02/12/2026) : `{orientation_deg, centre:[lon, lat], front_m, profondeur_m, coins:[[lon, lat] × 4]}` ; absent = zone sans orientation, lue comme avant. Voir « Rectangle orienté » |
| `faits.masque_zone` | v4, avec `faits.cadre_oriente` ou `faits.raccord` | `Uint8Array` nx × ny : 1 = maille dans la zone (rectangle orienté, ou réunion des zones raccordées), 0 = maille masquée ; absent ou de mauvaise taille = recalculé depuis `faits.cadre_oriente` ou `faits.raccord` |
| `faits.raccord` | v4, facultatif | zone raccordée (02/12/2026) : `{sources:[{id, nom, date, echelon, maille_m, anneau:[[lon, lat] × 5], cadre_oriente?}], contours:[anneaux]}` ; absent = zone ordinaire, lue comme avant. Voir « Zones voisines raccordées » |
| `resultats.sol` | oui | `"sec"` ou `"humide"` |
| `resultats.par_arme.<classe>` | oui | pour `chenille`, `roue`, `logistique`, `fantassin` (Division : les trois premières seulement) : `classes` (0 eau, 1 NO-GO, 2 SLOW-GO, 3 GO ; 4 hors zone, seulement sur une zone orientée ou raccordée), `vitesse_kmh`, `couloirs_mobilite`, `couvert`, `pourcentages_hors_eau`, `couloirs`, `axes_approche`, `goulets` (`{ouvrage: indice, id_ouvrage, isole_pct}`), `zones_coupees` ; Division : ni `couloirs_mobilite`, ni `couloirs`, ni `axes_approche` (voir « Échelon Division ») |
| `resultats.ouvrages` | oui | `{id: indice, id_ouvrage, type, precision, nom, lon, lat, longueur_m, cours_eau_important, etat}` |
| `resultats.intervisibilite`, `resultats.couloirs_AB` | oui | points hauts, observations, « qui voit », couloirs A→B |
| `couloirs`, `obs`, `vus` | oui | saisies (indices de mailles) |
| `coupures` | oui | `{ouvrage: id_ouvrage, type, lon, lat, nm, etat: detruit/bloque/degrade, t}` |
| `journal_coupures` | oui | `{t, txt}` |
| `saisies_eau` | non (absent = aucune) | saisies de largeur ou profondeur sur un tronçon (renseignement, reconnaissance) : `{troncon: id du tronçon, largeur_m, profondeur_m (null = non saisie), source, nm, lon, lat, t}` |

## Encodage des grilles

Grille n × n (v4 : nx × ny), ligne 0 au nord, colonne 0 à l'ouest, indice `j*n + i` (v4 : `j*nx + i`, 0 ≤ i < nx, 0 ≤ j < ny). Chaque tableau binaire est `{type, b64}` : `type` = `Float32Array`, `Uint8Array`, `Int32Array` ou `Float64Array`, `b64` = octets bruts (petit-boutiste) en base64.

## Identifiant d'ouvrage

`id_ouvrage` = `<type>:n<plus petit identifiant de nœud OSM de l'ouvrage>` (ex. `pont:n123456`), à défaut `<type>:@lon,lat` ; doublons suffixés `#2`, `#3`. Une coupure est rattachée par cet identifiant ; sinon (fichier ancien, ouvrage disparu) par même type à moins de max(100 m, `regroupement_ouvrages_m`), et reçoit alors l'identifiant trouvé.

## Cours d'eau : identifiant de tronçon, valeurs et origine

`id` = `eau:w<identifiant de la voie OSM>` (posé à l'analyse) ; à défaut (zone analysée avant le 12/11/2026) `eau:@<lon>,<lat>` du milieu du tracé, doublons suffixés `#2`, `#3` (calculé à l'ouverture, stable d'une ouverture à l'autre, puis enregistré). Une saisie est rattachée par cet identifiant ; sinon au tronçon le plus proche à moins de 100 m de son point (`lon`, `lat`), qui lui donne son identifiant.

Valeur retenue par le verdict (`valeursEau`, `verdictEau`), avec son origine :
- **largeur** : saisie > mesurée sur le tracé (`wm`) > étiquette OSM (`w`) > inconnue (valeur supposée `parametres.eau.largeur_supposee_*`, prudente) ;
- **profondeur** : saisie > étiquette OSM (`p`) > inconnue (valeur supposée `parametres.eau.profondeur_supposee_*`).

`wm` : rivière dessinée en surface dans OSM (`natural=water` + `water=river`/`canal`, ou `waterway=riverbank`, voies fermées et relations, anneaux intérieurs ignorés) ; perpendiculairement à la ligne, au milieu de chaque pas de 20 m, distance entre les deux berges ; on garde la plus grande largeur locale du tronçon (prudent), arrondie au mètre supérieur. Ces surfaces font partie de la requête Overpass unique (aucune requête en plus ; cache des tuiles `q2`).

Un document v3 sans `saisies_eau`, ni `id`/`wm` dans `cours_eau`, reste lu (aucune saisie, largeur non mesurée).

## Échelon Division (version 4)

Exemple : `terrain-div-demo.json` (démonstration synthétique, fabriquée par `node tests/fabriquer-demo-div.js`). En tête : `{"format":"terrain-gtia", "version":4, "id":"demo-div", …, "echelon":"DIV", "parent":null, …, "faits":{"bbox":…, "n":240, "nx":240, "ny":80, "maille_m":500, "sur_echantillonnage":4, "W":960, "Wy":320, "profil_osm":"structurant", "grilles":…}}`.

- **Paramètres** : jeu de `DEF_TERRAIN_DIV` (pas de clé `fantassin` ; valeurs d'échelle FICTIVES signalées dans `_sources.echelon_division`), **sans** les réglages des couloirs de mobilité et des axes d'approche (`largeur_couloir_m`, `surface_min_couloir_km2`, `ecart_max_axe_m` : `PARAMS_DEDUCTIONS`, `parametresDocDiv`, depuis le 01/12/2026). À la lecture, ces trois clés prennent toujours les valeurs FICTIVES de `DEF_TERRAIN_DIV`, même si un fichier plus ancien en porte d'autres (`withDefaultsTerrain`) : le moteur en a encore besoin pour l'outil Ennemi.
- **Résultats** : `par_arme` pour `chenille`, `roue`, `logistique` seulement ; grilles nx × ny ; mêmes champs qu'en v3 **sauf** `couloirs_mobilite`, `couloirs` et `axes_approche` (déductions tactiques, décision du 01/12/2026 : l'analyse terrain Division ne contient que des faits ; ils ne sont relus par aucun outil). Un fichier plus ancien qui les porte reste lisible (champs ignorés).
- **Réglages de la description du terrain Division** (`parametres.division`, outil Terrain, `analyse-division.js`) : présents seulement sur une zone Division (ignorés en GTIA). Seuils de description des faits : longueur minimale d'une coupure, surfaces minimales des plans d'eau, massifs, agglomérations et compartiments, dénivelé, rayon et longueur des lignes de hauteurs, rayon de la dénivelée des points hauts ; sources dans `parametres.division._sources`. Toutes ces valeurs sont **FICTIVES**. Les anciennes clés tactiques (`sens_effort`, `nb_fuseaux`, `classe_reference`, largeurs de couloir, seuils des zones clés…) sont ignorées sans message (`AD.OBSOLETES`). À la lecture, une valeur inconnue, de mauvais type ou hors bornes (`AD.BORNES`) est remplacée par sa valeur par défaut, et l'outil Terrain le signale quand les paramètres sont saisis en JSON. Ces réglages n'entrent pas dans l'empreinte (voir plus bas).
- **Faits de terrain Division** (obstacles majeurs, compartiments, points hauts) : **recalculés** à l'ouverture de la zone et après chaque changement (paramètres, sol, coupures, saisies de cours d'eau) ; **non stockés** dans le document (aucun champ `resultats` ajouté). Aucun produit tactique (couloirs, axes, fuseaux, MSR, zones clés) en Division.
- **Faits complémentaires de la description Division (01/12/2026)** : teintes hypsométriques, lignes de crête, dénivelée locale, vues à longue portée, cours d'eau par franchissabilité, littoral et zones humides, routes par classe, voies ferrées, nœuds, aérodromes, ports, barrages et zone plus basse que la retenue, lignes électriques, localités : **recalculés** comme les autres faits (`analyse-division.js`), non stockés dans `resultats`. Seuls les objets OpenStreetMap qu'ils lisent sont stockés (`faits.objets_div`, ci-dessous) ; les autres sont lus dans les grilles, les voies et les cours d'eau déjà présents.
- **Sous-zone GTIA ouverte depuis une zone Division** (outil « Sous-zone GTIA (zoom) » de l'outil Terrain) : document d'échelon `"GTIA"` (maille 100 m, 4 classes), écrit en v4 parce qu'il porte `parent:{id:<id de la zone DIV>, nom, bbox}`.
- **Empreinte** (`ME.empreinteTerrain`, `MR.empreinteTerrain`) : même calcul qu'en v3, **non étendue** par les lots Ennemi et Radars (décision de l'intégration du 01/12/2026). Elle porte l'emprise, `n` (= nx) et la maille, pas `ny` ni l'échelon : `ny` est fixé par l'emprise et la maille, et l'emprise distingue une zone Division d'une zone GTIA. Les réglages `parametres.division` n'y entrent pas (sans effet sur la mobilité). L'empreinte d'une zone GTIA est donc inchangée, et une zone Division a la même empreinte dans les outils Terrain, Ennemi et Radars (`tests/division.js`, `tests/integration-div.js`).
- **Couloirs pour l'outil Ennemi** : en Division, l'outil Ennemi calcule ses couloirs lui-même (`ME.couloirsDiv`, `couloirsMobilite` de `moteur-terrain.js`) avec la doctrine ennemie (`DOCTRINE_DIV.axes.couloirs`, FICTIVE) ; rien n'est lu dans `parametres.division`, rien n'est ajouté au document.
- **Outils qui lisent une zone Division** : Terrain (`index.html`), Ennemi (`ennemi.html`) et Radars (`radars.html`). L'outil Implantation (`implantation.html`) refuse une zone ou un fichier d'échelon `"DIV"` et ne liste que les zones GTIA.

## Rectangle orienté (version 4, facultatif, 02/12/2026)

Le cadre de la zone peut être tourné (outil Terrain, échelons GTIA et Division). **La grille reste nord-sud** : elle couvre l'emprise englobante du rectangle tourné (`faits.bbox`, `faits.nx` × `faits.ny`), et le relief et OpenStreetMap sont téléchargés sur cette emprise. Les mailles hors du rectangle sont **masquées**.

- **`faits.cadre_oriente`** : `orientation_deg` = azimut (degrés, sens horaire depuis le nord, arrondi au dixième) **vers lequel fait face le front** ; le front (`front_m`, 120 km en Division, côté du carré en GTIA) lui est perpendiculaire, la profondeur (`profondeur_m`) est comptée dans cet azimut. `centre` = centre du rectangle ; `coins` = avant gauche, avant droit, arrière droit, arrière gauche (redondants, pour les lecteurs simples ; à la lecture le rectangle est recalculé depuis l'orientation, le centre et les dimensions). Projection locale : 111 320 × cos(latitude du centre) m par degré de longitude, 110 574 m par degré de latitude (celle des cadres de l'outil). 0 (et 180, ou 90, 180 et 270 pour le carré GTIA) donne le cadre d'origine : **aucun champ n'est alors écrit**, et le document est identique, octet pour octet, à celui d'avant cette évolution.
- **`faits.masque_zone`** : grille `Uint8Array` (encodage habituel), 1 si le centre de la maille est dans le rectangle. Les faits bruts (`faits.grilles`, `obstacles_fins`, voies, cours d'eau) couvrent toute l'emprise ; ce qui est hors du rectangle n'est pas utilisé.
- **Résultats** : hors zone, `classes` = 4 (hors zone), `vitesse_kmh` = 0, couvert nul ; aucun obstacle, compartiment, point haut, goulet, ouvrage de franchissement ni nœud routier n'est retenu hors du rectangle ; tous les pourcentages et surfaces (classes, couvert, zones coupées, goulets, points hauts, faits Division) sont rapportés aux mailles de la zone. Les exports KML et NVG sont coupés au rectangle.
- **Version** : un document qui porte `faits.cadre_oriente` est écrit en version 4 (`besoinV4`), même en GTIA. Un lecteur plus ancien de la v4 l'ouvrirait sans masque (emprise entière).
- **Empreinte** (`ME.empreinteTerrain`, `MR.empreinteTerrain`) : l'élément `["orientation", orientation_deg, front_m, profondeur_m]` est ajouté **seulement** si `faits.cadre_oriente` existe ; l'empreinte d'une zone sans orientation est inchangée.
- **Outils Ennemi et Radars** : même masque (maille hors zone = hors terrain : aucun départ, objectif, radar ni calcul hors du rectangle), cadre tourné et voile gris sur l'extérieur.

## Zones voisines raccordées (version 4, facultatif, 02/12/2026)

Plusieurs zones enregistrées **du même échelon et de la même maille**, accolées ou se chevauchant, forment une **nouvelle zone** (outil Terrain, rubrique « Zones enregistrées »). Elle est calculée d'un bloc (relief et OpenStreetMap téléchargés de nouveau) sur l'**emprise englobante nord-sud** de la réunion de leurs cadres (`faits.bbox`, `faits.nx` × `faits.ny`, grille rectangulaire même en GTIA) ; les mailles hors de la réunion sont **masquées**, avec les mêmes règles que hors d'un rectangle orienté. Les zones sources ne sont pas modifiées.

- **`faits.raccord.sources`** (2 à 6) : une entrée par cadre de zone source : `id` et `nom` de la zone source, `date`, `echelon` (`"GTIA"` ou `"DIV"`), `maille_m`, `anneau` = cadre de la zone source, quadrilatère convexe fermé `[[lon, lat] × 5]` (rectangle nord-sud de son `faits.bbox`, ou les quatre coins de son rectangle orienté), et `cadre_oriente` (`{orientation_deg, centre, front_m, profondeur_m}`) si la zone source était orientée. Une zone raccordée prise comme source apporte les cadres de ses propres sources. **L'anneau fait foi** : le masque est l'ensemble des mailles dont le centre est dans au moins un anneau (calcul dans le plan lon/lat ; bord compris, à 1e-9 degré près, pour que deux zones exactement accolées ne laissent pas de couture).
- **`faits.raccord.contours`** : contour(s) de la réunion (anneaux fermés ; sens direct = contour extérieur, sens inverse = trou ; le plus grand d'abord), redondants pour les lecteurs simples : à la lecture ils sont recalculés depuis les anneaux.
- **`faits.masque_zone`** : comme pour le rectangle orienté ; absent ou de mauvaise taille = recalculé. Un document qui porte `faits.raccord` n'a pas de `faits.cadre_oriente` (s'il en avait un, il serait ignoré).
- **Lecture** : `faits.raccord` illisible (moins de deux sources, anneau absent ou non numérique) = ignoré, la zone se lit sans masque (emprise entière). Version 4 obligatoire (`besoinV4`). Un lecteur plus ancien de la v4 l'ouvrirait sans masque.
- **Saisies** : `coupures`, `saisies_eau` et `journal_coupures` du document sont ceux de la zone raccordée ; à sa création, ce sont ceux des zones sources réunis (même ouvrage ou même tronçon dans deux zones : la saisie la plus récente est gardée ; journal préfixé par le nom de la zone source), rattachés ensuite par identifiant d'ouvrage ou de tronçon, sinon par position (règles habituelles). Couloirs A→B, points d'observation et « qui voit » des zones sources ne sont pas repris.
- **Empreinte** (`ME.empreinteTerrain`, `MR.empreinteTerrain`) : l'élément `["raccord", id des sources…]` est ajouté **seulement** si `faits.raccord` existe ; l'empreinte des autres zones est inchangée.
- **Plafonds** de l'emprise englobante (`RACCORD_MAX_KM2`, `moteur-terrain.js`) : GTIA 2 500 km² (50 × 50 km, la plus grande zone GTIA déjà calculée d'un bloc), Division 14 400 km² (3 fois le rectangle de 4 800 km², un peu plus que l'emprise d'un rectangle orienté à 45°, 2,7 fois). Refus aussi : échelons ou mailles différents, zones disjointes (écart annoncé), contact en un point seulement, plus de 6 cadres.

## Objets complémentaires de l'échelon Division (`faits.objets_div`)

Écrit seulement en version 4, sur une zone Division analysée depuis le 01/12/2026 (`extractFactsEtapes` avec l'option `objets`, `donnees-osm.js` ; requête `OSM_FILTRES_DIV`, cache `d2`). Coordonnées en degrés arrondies à 1e-5 ; tracés `g` simplifiés à 25 m (Douglas-Peucker). Toutes les listes sont présentes (éventuellement vides) :

| Champ | Contenu |
|---|---|
| `fer` | voies ferrées principales (`railway=rail` sans `service`) : `{nm, usage, electrifiee: 0/1, g: [[lon, lat], …]}` |
| `gares` | `railway=station` : `{nm, lon, lat, voies: null}` |
| `triages` | `railway=yard`, ou voies `service=yard` regroupées à moins de 1 km : `{nm, lon, lat, voies, longueur_m}` (`voies`, `longueur_m` : `null` si le triage n'est connu que par son point) |
| `noeuds_fer` | nœuds ferroviaires : sommets de degré 3 ou plus du graphe des voies principales, regroupés dans un cercle de 500 m (FICTIF) : `{lon, lat, branches}` (voies qui sortent du cercle) |
| `aerodromes` | `aeroway=aerodrome` : `{nm, icao, type, militaire: 0/1, lon, lat, g: contour ou null}` |
| `pistes` | `aeroway=runway` : `{ref, surface, longueur_m (mesurée sur le tracé ; grand axe si la piste est une surface), largeur_m ou null, g}` |
| `ports` | `harbour=yes` ou `landuse=port` : `{nm, lon, lat, g: contour ou null}` |
| `ouvrages_eau` | `waterway=dam/weir`, `man_made=dyke` : `{t: "barrage"/"seuil"/"digue", nm, hauteur_m ou null, lon, lat, g: tracé ou null}` |
| `lignes_ht` | `power=line` de 60 kV ou plus : `{kv: tension la plus haute en kV (ou null), nm, g}` |
| `lieux` | nœuds `place=city/town/village` : `{nm, t, population ou null, lon, lat}` |
| `marais` | `natural=wetland` : `{t: valeur de wetland=*, nm, g: [anneaux]}` |
| `lagunes` | `natural=water` + `water=lagoon` : `{nm, g: [anneaux]}` |
| `cote` | tronçons de `natural=coastline` : `[[lon, lat], …]` (terre à gauche dans le sens du tracé) |

**Lecture** : `lireTerrain` garde `faits.objets_div` s'il s'agit d'un objet (version 4) ; sinon `G.objets = null`. **Un ancien document v4 sans ce champ se lit sans changement** : les faits tirés des grilles (teintes, crêtes, dénivelée, vues, cours d'eau par franchissabilité, routes par classe, nœuds routiers, localités par emprise, côte et mer déduites de l'altitude) sont calculés ; les objets qui manquent (gares, aérodromes, ports, barrages, lignes électriques, noms de lieux, marais et lagunes OSM) sont absents, et la fiche de synthèse le signale (« réanalyser la zone »). Ces objets **n'entrent pas dans l'empreinte** (ils ne changent pas la mobilité ; les marais restent dans la grille `fraction_marais` comme avant). Exemple : `terrain-div-demo.json` (objets de démonstration FICTIFS).

## Lecture des anciens formats

- **Document sans `faits.cadre_oriente`** (tous ceux d'avant le 02/12/2026) : lu exactement comme avant (pas de masque, mêmes résultats, même empreinte ; vérifié par `tests/oriente.js`).
- **Document sans `faits.raccord`** (toutes les zones non raccordées) : lu exactement comme avant ; documents, faits Division, exports coupés et empreinte identiques au code d'avant les zones raccordées (révision `fa13df5`), vérifié par `tests/raccord.js`.

- **v2** : mêmes champs sans `id`, `t`, `coupures[].ouvrage`, `id_ouvrage` ; paramètres souvent incomplets (complétés).
- **Zone enregistrée avant la v3** : `{id, t, nom, date, parametres, faits:{b, n, cell, W, sl, el, gx, gy, L, M, ways, pnodes, rivs, rus}, couloirs, obs, vus, coupures, journal}` (tableaux binaires, ou `{type, b64}`). Réenregistrée en v3 à la première sauvegarde.

# Export `ennemi-gtia` version 3 (outil Ennemi unique, `ennemi.html`)

Posé à l'étape 0 de la refonte (12/11/2026) ; écrit et lu par `ME.exporter` / `ME.importer` (`moteur-ennemi.js`). Remplace `ennemi-prepa-gtia` v1 et `ennemi-conduite-gtia` v1 (lus par migration, voir plus bas).

Principes :
- **Le terrain n'est pas inclus** : seulement une **référence** (`terrain.id` + `terrain.empreinte`). À l'ouverture, l'outil cherche la zone `id` (IndexedDB de l'outil terrain, ou fichier terrain ouvert à côté) et compare l'empreinte : différente = le terrain a changé (coupure, saisie d'eau, paramètres) depuis l'export, l'outil le signale et recalcule.
- **L'outil Ennemi ne coupe rien** : les coupures d'ouvrages sont dans le terrain (champ `coupures`, outil Terrain) ; l'export ennemi n'en contient pas.
- **Doctrine** : `doctrine.js` (globale `DOCTRINE`) ; l'export ne porte qu'une **surcharge partielle** éventuelle (`doctrine_surcharge`), complétée à la lecture par `completerDoctrine` puis contrôlée par `validerDoctrine`.
- **Classes** : `chenille`, `roue`, `logistique`, `fantassin` (= `ARMS`) ; **modes d'action** : `attaque`, `reco`, `repli`, `marche`.
- **Ouvrages** désignés par `id_ouvrage` (voir « Identifiant d'ouvrage »), jamais par leur indice.
- Positions : `lonlat` = `[lon, lat]` WGS84 ; `mgrs` (texte) ajouté pour lecture humaine, ignoré à la lecture. Heures : `"hh:mm"`.

| Champ | Obligatoire | Contenu |
|---|---|---|
| `format` | oui | `"ennemi-gtia"` |
| `version` | oui | `3` (version supérieure refusée) |
| `nom`, `date` | oui | nom du travail, date d'export (texte) |
| `t` | non | date d'export en ms |
| `terrain` | oui | référence : `{id, nom, date, empreinte, bbox:{w,e,s,n}, n, maille_m}` (`ME.referenceTerrain()`) |
| `doctrine_surcharge` | non | objet partiel de même forme que `DOCTRINE` (absent = doctrine par défaut) ; `doctrine_version` : version de la doctrine utilisée |
| `nos_positions` | oui (peut être vide) | `[{id, nom, lonlat, mgrs}]`, communes aux deux modes |
| `planification.scenarios` | oui (peut être vide) | `[{id, nom, mode_action, heure_depart, unites:[unité planifiée], axe_choisi:{<id unité>: "rapide"/"sur"/"variante"}}]` : **plusieurs unités par scénario** (ex. trois compagnies) |
| unité planifiée | | `{id, nom, unite_type, classe, echelon, elements, front_km, prof_km, dispersion_min, depart:lonlat, objectifs:[lonlat], heure_depart (facultatif, sinon celle du scénario), mode_action (facultatif, sinon celui du scénario)}` |
| `conduite.heure` | oui | heure de la situation (`"hh:mm"`) |
| `conduite.unites` | oui (peut être vide) | `[{id, nom, unite_type, classe, echelon, elements, front_km, prof_km, dispersion_min, mode_action, en_mouvement, scenario_ref:{scenario, unite} ou null}]` ; `scenario_ref` relie l'unité à une unité planifiée (axes prévus) |
| `conduite.contacts` | oui (peut être vide) | `[{id, unite:<id d'unité de conduite>, lonlat, mgrs, heure:"hh:mm", elements_vus, note}]` : **plusieurs contacts horodatés par unité** |
| `resultats` | non | pour la traçabilité seulement, **toujours recalculés** à l'ouverture : `axes:{<scénario>:{<unité>:[{genre, nom, plausibilite, longueur_km, temps_min, ouvrages:[id_ouvrage], goulets:[id_ouvrage], trace:[lonlat]}]}}`, `horaires`, `zones_regroupement`, `zones_a_survoler`, `heure_calcul` |

**Empreinte** (`ME.empreinteTerrain`) : `"e"` + FNV-1a 32 bits (8 chiffres hexadécimaux) du JSON de `[emprise arrondie à 1e-6°, n, maille_m, paramètres complets (withDefaultsTerrain) sauf `division`, coupures triées [id_ouvrage, état], saisies d'eau triées [tronçon, largeur, profondeur]]`. Même valeur calculée sur le terrain ouvert (`G`, `P`) ou sur le document `terrain-gtia` v3. La clé `parametres.division` (seuils de description des faits de terrain Division) n'entre pas dans l'empreinte : elle ne change ni la mobilité ni les ouvrages, et ouvrir ou régler une zone Division dans Terrain ne doit pas faire refuser un travail Ennemi ou Radars exporté avant.

## `ennemi-gtia` sur une zone Division (01/12/2026)

Même version 3 (pas de nouvelle version : un lecteur GTIA lit le fichier, mais ne sait pas exploiter une zone Division). Champs ajoutés, **seulement sur une zone Division** ; un fichier GTIA est inchangé :

| Champ | Contenu |
|---|---|
| `echelon` | `"DIV"` : doctrine de référence `DOCTRINE_DIV` (`doctrine.js`, FICTIVE) ; absent = GTIA |
| `terrain` | référence complétée de `echelon:"DIV"`, `nx`, `ny` (`ME.referenceTerrain()`) ; `n` = `nx` comme en v3 |
| `doctrine_surcharge` | surcharge partielle de `DOCTRINE_DIV` (et non de `DOCTRINE`) ; à la lecture, complétée et contrôlée selon l'échelon du fichier (`completerDoctrine(…, "DIV")`, `validerDoctrine(…, "DIV")`) |
| unité planifiée, unité de conduite | champ `vague` en plus (`e1`, `e2`, `reserve` dans la doctrine fictive : `doctrine.echelonnement`) ; classes `chenille`, `roue`, `logistique` seulement (une classe `fantassin` est ramenée à une classe de l'échelon à la lecture) |
| `resultats.echelonnement` | par scénario : `{vagues:[{id, lbl, depart, arrivee_tete, fin, unites:[{id, nom, depart, arrivee_tete, arrivee_queue}]}], ecarts}` (heures `"hh:mm"`, pour la traçabilité, recalculé à l'ouverture) |

## Migration des anciens exports ennemi (v1)

`ME.migrer(o)` (lot A) produit un document v3 ; le terrain qu'ils incluaient est rendu à part (`{document, terrain}`) pour que l'interface l'ouvre ou l'enregistre, puis la référence est calculée sur ce terrain.

- **Classes** : `meca` → `chenille`, `moto` → `roue`, `pied` → `fantassin` (`classeDepuisAncienType`, `doctrine.js`). Aucun ancien type ne donne `logistique`.
- **`ennemi-prepa-gtia` v1** : chaque ancien scénario (`saisies.scen[]`, une seule unité) devient un scénario à **une** unité (`ennemi` → unité planifiée : `type` → `classe`, `nb` → `elements`, `nom`, `front_km`, `prof_km`, `dispersion_min` repris ; `depart`, `objectifs` repris ; `h0` → `heure_depart` ; `axe` → `axe_choisi`) ; `mode_action` = `attaque` ; `saisies.amis` → `nos_positions` ; `doctrine.modeles` et `doctrine.types.*.vitesse_tactique_pct` → `doctrine_surcharge` (`unites_types` ; `vitesses_pct.<classe>.attaque`) ; `axes` et `horaires` ignorés (recalculés) ; `terrain` inclus → référence.
- **`ennemi-conduite-gtia` v1** : l'ennemi unique (`saisies.enemy` ou `ennemi`) devient une unité de conduite (inconnu : unité par défaut de sa classe, `unite_par_defaut`) ; `en_mouvement` (ou `saisies.mouv`) repris ; `saisies.amis` → `nos_positions` ; chaque contact (`saisies.contacts`) est rattaché à cette unité avec son heure ; `scenarios_prepa` migrés comme ci-dessus dans `planification.scenarios` ; `zones_a_survoler` ignorées (recalculées) ; `terrain` inclus (fichier ou `terrain-gtia-zone`) → référence.
- Les anciens fichiers ne portent pas de coupures propres à l'outil ennemi : rien à reprendre de ce côté.

# Export `radars-gtia` version 1 (outil Radars, `radars.html`)

Posé au lot 3 (13/11/2026) ; écrit par `MR.exporter`, lu par `MR.importer` (`moteur-radar.js`, testés en Node par `tests/radars.js`). Remplace l'export provisoire des lots 1 et 2 (`implantation-gtia` v1, lu par migration, voir plus bas). Un seul fichier porte **les trois modes** (Ami, Ennemi, Contre-batterie).

Principes :
- **Zone terrain : le terrain n'est pas inclus**, seulement une référence (`id` + `empreinte`, même calcul que `ennemi-gtia` v3 : `MR.empreinteTerrain` = `ME.empreinteTerrain`, vérifié par les tests). À l'ouverture, la zone `id` est ouverte si elle est dans ce navigateur ; sinon l'outil demande de l'ouvrir (zone, fichier terrain ou démonstration) et y pose le travail. Empreinte différente : signalé, résultats recalculés sur le terrain actuel.
- **Grande zone** : relief inclus (`relief_m`, Float32 par maille), le fichier se rouvre sans réseau.
- **Bibliothèque** et **réglages** complets inclus (sources et fiabilité de chaque valeur) ; repris à l'ouverture (bibliothèque contrôlée par `MR.verifierBib`, refusée sinon).
- **Résultats** : pour les autres outils et la traçabilité ; **toujours recalculés** à l'ouverture (un export, une ouverture et un nouvel export donnent les mêmes résultats : vérifié par `tests/run.js`).
- Positions : `lonlat` = `[lon, lat]` WGS84 ; `mgrs` ajouté pour lecture humaine, ignoré à la lecture. Tableaux binaires : `{type, b64}` (comme le contrat terrain).

| Champ | Obligatoire | Contenu |
|---|---|---|
| `format`, `version` | oui | `"radars-gtia"`, `1` (version supérieure refusée) |
| `outil`, `nom`, `date`, `t`, `note` | non | `"radars.html"`, nom de la zone, date d'export (texte, ms) |
| `zone` | oui | `{type:"terrain", terrain:{id, nom, date, empreinte, bbox:{w,e,s,n}, n, maille_m}}` ou `{type:"grande", grande:{centre:lonlat, taille_km, bbox, n, maille_m, date, source, relief_m:{type:"Float32Array", b64}}}` (`Int16Array` au mètre accepté à la lecture) |
| `masques` | non | rappel : `type` (« relief, forêts et bâti à hauteur forfaitaire » / « relief seul »), `refraction_k`, `hauteur_foret_m`, `hauteur_bati_m`, `cible_sous_couvert` |
| `mode` | oui | mode actif : `ami`, `ennemi` ou `cb` |
| `cible` | non | identifiant de la cible choisie (modes Ami et Ennemi) |
| `bibliotheque` | oui | `{_avertissement, cibles:[{id, nom, h_m, note}], radars:[fiche]}` ; fiche : voir `moteur-radar.js` (chaque valeur `{v, fiab, src, note}`) |
| `reglages` | oui | réglages complets de l'outil (dont `cb` : `sys_ennemi`, `sys_ami`, `angle` auto/bas/haut, `visee_ennemi`, `visee_ami`, `azimut_deg`, `portee_km`, `duree_min_s`, `saisies` = portées de systèmes modifiées) |
| `reseaux.ami` | oui | `{radars:[radar]}` |
| `reseaux.ennemi` | oui | `{radars:[radar], itineraire:{depart, arrivee}}` (`{lonlat, mgrs}` ou `null`) |
| `reseaux.contre_batterie` | oui | `{vue:"ennemi"/"ami", ennemi:{radars, objectif}, ami:{radars, objectif}}` : vue « ennemi » = radars de contre-batterie ennemis face à nos tirs ; vue « ami » = notre radar face aux tirs ennemis |
| radar | | `{id, nom, type (id de fiche), camp, lonlat, mgrs, orient_deg, antenne_m (null = fiche)}` + camp ennemi : `statut` (`repere`/`suppose`), `incertitude_m` |
| `resultats.ami` | non | `cible`, `vu_km2`, `vu_pct`, `dans_portee_km2`, `trous_km2`, `par_radar`, `trous:[{centre, km2, plancher_max_m}]`, `emplacements` (dernière recherche : proposés, plan), `rasters:{vus (Uint8 : nombre de radars qui voient), plancher_m}` |
| `resultats.ennemi` | non | `cible`, `par_radar`, `defilement:{vu_km2, defile_km2, hors_portee_km2, non_vu_km2, non_vu_pct}`, `zones_defilees`, `itineraires:{arme, penalite, mobilite, identiques, plus_rapide, plus_defile}` (chacun : longueur, durée, distance et temps sous vue, `trace:[lonlat]`, `vu_par_point`, `troncons_vus`, `ouvrages` par `id_ouvrage`), `rasters` |
| `resultats.contre_batterie` | non | vue en cours : `systeme:{id, nom, projectile, portee_min_km, portee_max_km (valeurs sourcées), v0_equivalente_ms}`, `angle`, `visee` (`objectif`/`radar`/`azimut`), `objectif`, `azimut_deg`, `portee_tir_km`, `duree_min_s`, `par_radar`, `pas_mailles` (1 = toutes les mailles ; k = une sur k, calcul allégé), `positions_evaluees`, `surfaces_km2:{reperable, peu_reperable, non_reperable, objectif_hors_portee, sans_objet}`, `meilleures_positions:[{lonlat, mgrs, classe, temps_vu_s, marge_m, hors_portee_radars, distance_km, distance_zone_surveillee_km (hors de portée : distance à la plus proche maille dans la portée et le secteur d'un radar ; null si aucune), trajectoire_hors_zone, explication}]` (ordre : voir `MR.ORDRE_TOPS`), `rasters:{classes (Uint8 : 0 sans objet, 1 non repérable, 2 peu repérable, 3 repérable, 4 objectif hors de portée), plancher_m}` ; ou `manque` (texte) |

**Zone Division** (lot Radars DIV, 01/12/2026) : même version 1. `zone.terrain` porte en plus `echelon:"DIV"`, `nx`, `ny` et, s'il existe, `parent` (`MR.refTerrain`) ; ces champs sont facultatifs et absents sur une zone GTIA. Les rasters des résultats ont alors `nx × ny` valeurs, ligne 0 au nord, maille `c = j*nx + i`. Les itinéraires du mode Ennemi utilisent la mobilité Division du moteur terrain (classes `chenille`, `roue`, `logistique`). Un ancien lecteur v1 ignore ces champs mais ne sait pas exploiter une zone Division. À l'import, un fichier fait sur une zone Division posé sur une zone GTIA (ou l'inverse) est signalé.

**`plancher_m`** : Uint16 par maille, plancher de détection arrondi au mètre, `65535` = hors portée ou hors secteur (`MR.plancherCompact` / `MR.plancherLu`).

## Lecture des anciens fichiers radars (`implantation-gtia` v1)

`MR.migrerImplantation` :
- **Export des lots 1 et 2 de l'outil Radars** (`outil:"radars.html"`, `mode` `radar` ou `radar-ennemi`) : `reseau[]` → radars du mode Ami ou Ennemi (type, position, orientation, antenne, statut, incertitude), `cible.id`, `reglages`, `itineraires.depart/arrivee` → A et B. Zone terrain désignée **par son nom seulement** (pas d'empreinte : posée sur la zone terrain ouverte, signalé) ; grande zone **sans relief** : la carte est centrée sur les radars du fichier et l'outil demande de recharger le relief (`reglages.taille_km`).
- **Ancien mode Radars d'Implantation** (`mode:"radar"`, sans `outil`) : pas de réseau posé ; le meilleur emplacement de chaque radar comparé devient un radar « Générique » posé (antenne `reglages.antenne_m`), centre et taille de la grande zone repris, relief à recharger (signalé).
- Fichier Implantation des chars : refusé, expliqué.


# Export `berges-gtia` version 1 (outil Berges, `berges.html`, 04/12/2026)

Fichier autonome : il ne dépend pas d'une zone de l'outil Terrain (zone propre, rectangle de 30 × 15 km au plus).

```
{ "type": "berges-gtia", "version": 1, "date": "ISO 8601",
  "zone": { "bbox": [lonMin, latMin, lonMax, latMax], "nom": "…",          // bbox : emprise nord-sud téléchargée
            "cadre": { "centre": [lon, lat], "L": 20000, "H": 9000, "az": 30 } },   // cadre orienté (m, degrés sens horaire) ; absent : bbox
  "sources": ["IGN BD TOPO …", "IGN RGE ALTI …", "Hub'Eau Hydrométrie …"],
  "eau": { "dh": 0, "prof": 2, "courant": 1.2 },          // m (variation du niveau), m (profondeur supposée), m/s (retenu)
  "station": { "code", "nom", "H": {v, date}, "Q": {v, date} } | null,   // H en m (échelle de la station), Q en m³/s
  "bibliotheque": [ { "id", "camp": "gue"|"ami"|"eni", "nom", "type", "s": { "<seuil>": {"v": nombre, "src": "…"} | {"v", "prov": true} }, "note" } ],
  "franchissements": [ {
     "id": "F12", "rive1": [lon, lat], "rive2": [lon, lat],   // derniers points d'eau de chaque côté
     "largeur": 84, "oblique": 12,                            // m ; degrés d'écart à la perpendiculaire
     "z_eau": 17.3,                                           // m NGF, niveau de l'eau au levé du relief (médiane des points d'eau, contrôlée par les voisins)
     "ile": { "a": false, "b": true },                         // la rive 1 (a) ou 2 (b) est une île
     "rives": { "1": { "profil": [{"d": 0, "z": 18.1}, …], "zBerge": 19.0, "penteBerge": 22, "penteApproche": 6, "route": 140 }, "2": {…} },
     "verdicts": { "<id matériel>": { "v": "ok"|"prov"|"non"|"nd", "motifs": ["…"] } }
  } ],
  "a_reconnaitre": "…" }
```

Seuils (`s`) : `largeurMax`, `largeurMin` (m), `courantMax` (m/s), `profMax` (m, gués), `hautBergeMax` (m), `penteBergeMax`, `penteApprocheMax` (%), `accesMax` (m). Profil : distances `d` en m depuis le bord de l'eau vers l'intérieur des terres (0 à 30 m). `route` : distance de l'extrémité du profil à la route la plus proche (null = plus de 2 km). Les pentes du fichier sont celles du niveau 0 ; l'outil les recalcule pour un autre niveau (partie noyée ignorée). Les verdicts sont ceux des réglages `eau` et de la bibliothèque au moment de l'export ; à l'ouverture, l'outil les recalcule.
