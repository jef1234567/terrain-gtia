/* doctrine.js – doctrine ennemie de l'outil Ennemi (ennemi.html), UNIQUE et séparée du fichier terrain.

   TOUTES LES VALEURS SONT FICTIVES, inventées pour le démonstrateur : « à remplacer » par la doctrine réelle
   (non classifiée) dès réception. Pour remplacer : modifier les nombres ci-dessous, ou charger une surcharge
   (objet partiel de même forme) avec completerDoctrine(surcharge) : seules les clés fournies changent.

   Reprend et unifie les réglages des anciens outils (ennemi-prepa.html DEF_R, ennemi-conduite.html DEF_R,
   qui divergeaient) et ajoute la classe « logistique ». Classes de mobilité = ARMS du moteur terrain :
   chenille, roue, logistique, fantassin (jamais « toutes armes »).

   Script classique (pas de module ES) : définit les globales DOCTRINE, DOCTRINE_CLASSES, DOCTRINE_MODES,
   DOCTRINE_ECHELONS, DOCTRINE_ANCIENS_TYPES, doctrineParDefaut(), completerDoctrine(), validerDoctrine(),
   classeDepuisAncienType(). Sous Node : require("./doctrine.js") renvoie les mêmes noms.

   ÉCHELON DIVISION (01/12/2026) : seconde doctrine, DOCTRINE_DIV, employée sur une zone Division de l'outil Terrain
   (120 × 40 km, maille de 500 m, classes chenillé, roue, logistique, sans fantassin). Elle a la même forme que DOCTRINE
   (le moteur ennemi s'en sert sans changement) et ajoute l'échelonnement en vagues (premier échelon, second échelon,
   réserve), la préférence pour les couloirs de mobilité et l'écart entre les axes de deux unités d'une même vague.
   Elle est TOUT AUSSI FICTIVE : aucune valeur n'est tirée d'un texte de doctrine (voir DOCTRINE_DIV._sources).
   Ajouts : DOCTRINE_DIV, DOCTRINE_CLASSES_DIV, DOCTRINE_ECHELONS_DIV, doctrineReference(echelon),
   classesDoctrine(echelon), echelonsDoctrine(echelon) ; doctrineParDefaut, completerDoctrine et validerDoctrine prennent
   un échelon facultatif en dernier paramètre ("DIV" ; absent = GTIA, comportement inchangé). */
"use strict";

const DOCTRINE_CLASSES = ["chenille", "roue", "logistique", "fantassin"];   // = ARMS de moteur-terrain.js
const DOCTRINE_MODES = ["attaque", "reco", "repli", "marche"];
const DOCTRINE_ECHELONS = ["section", "compagnie", "bataillon"];
// anciens types des outils ennemi-prepa / ennemi-conduite (format v1) → classe de mobilité
const DOCTRINE_ANCIENS_TYPES = {meca:"chenille", moto:"roue", pied:"fantassin"};

const DOCTRINE = {
 version: 1,
 source: "FICTIF – à remplacer",
 note: "Valeurs inventées pour le démonstrateur, à remplacer par la doctrine réelle. Aucune n'est issue d'un document de référence.",

 /* Vitesse tactique, en % de la vitesse calculée par le moteur terrain pour la classe (routes, pente, couvert,
    franchissements déjà pris en compte), par mode d'action. Ancienne « vitesse_tactique_pct » (meca 50, moto 60,
    pied 80) = mode « attaque ». */
 vitesses_pct: {
  chenille:   {attaque:50, reco:40, repli:70, marche:80},
  roue:       {attaque:60, reco:50, repli:75, marche:85},
  logistique: {attaque:60, reco:50, repli:70, marche:80},
  fantassin:  {attaque:80, reco:60, repli:85, marche:90}
 },

 /* Modes d'action et effet sur le choix d'axe.
    poids_surete_pct : part de la recherche de sûreté (0 = l'axe le plus rapide, 100 = le plus discret) ; multiplie surete.poids_max.
    ecart_axes_m : distance minimale entre deux axes proposés (au-delà, c'est une vraie variante).
    penalite_axe_deja_pris : multiplicateur de temps près d'un axe déjà trouvé (recherche de variante).
    suit_routes : l'unité reste sur le réseau routier autant que possible (temps hors route × surete.facteur_hors_route).
    regroupe : l'unité marque un regroupement avant l'objectif (zones de regroupement calculées). */
 modes_action: {
  attaque: {lbl:"attaque",           poids_surete_pct:70, ecart_axes_m:600,  penalite_axe_deja_pris:3, suit_routes:false, regroupe:true},
  reco:    {lbl:"reconnaissance",    poids_surete_pct:90, ecart_axes_m:400,  penalite_axe_deja_pris:3, suit_routes:false, regroupe:false},
  repli:   {lbl:"repli",             poids_surete_pct:30, ecart_axes_m:800,  penalite_axe_deja_pris:2, suit_routes:true,  regroupe:true},
  marche:  {lbl:"marche (déplacement)", poids_surete_pct:0, ecart_axes_m:1000, penalite_axe_deja_pris:2, suit_routes:true, regroupe:false}
 },
 surete: {poids_max:6, facteur_hors_route:1.5},

 /* Plancher de vitesse tactique (% de la vitesse du terrain) : aucune unité n'est plus lente, même mal réglée. */
 vitesse_min_pct: 5,

 /* Recherche des axes (planification).
    rayon_objectif_m : l'axe s'arrête dès qu'il entre à cette distance d'un objectif ;
    zone_libre_extremites_m : près du départ et de l'objectif, la variante n'est pas pénalisée (tous les axes y passent) ;
    recouvrement_max_sur_pct / recouvrement_max_variante_pct : au-delà de cette part de l'axe à moins de ecart_axes_m d'un axe
      déjà trouvé, l'axe n'est pas proposé (il se confond avec lui) ;
    nb_max : nombre d'axes proposés au plus ;
    surete_preferee_des_pct : un mode d'action dont poids_surete_pct atteint ce seuil préfère l'axe le plus discret
      (plausibilité forte), sinon l'axe le plus rapide. */
 axes: {nb_max:3, rayon_objectif_m:300, zone_libre_extremites_m:800, recouvrement_max_sur_pct:80, recouvrement_max_variante_pct:70, surete_preferee_des_pct:50},

 /* Exposition (axes discrets, regroupements) : maille vue depuis les points hauts du terrain et nos positions.
    observateurs_pour_plein : nombre d'observateurs qui voient la maille pour une exposition pleine ;
    attenuation_foret / attenuation_bati : réduction de l'exposition sous couvert (0 à 1) ;
    seuil_expose : exposition à partir de laquelle une maille compte comme « exposée » (part exposée, jalons) ;
    seuil_couvert : part de forêt ou de bâti à partir de laquelle une maille compte « à couvert ». */
 exposition: {observateurs_pour_plein:2, attenuation_foret:0.8, attenuation_bati:0.5, seuil_expose:0.5, seuil_couvert:0.5},

 /* Conduite : un contact (ou un départ) posé sur une maille impraticable pour sa classe part de la maille praticable
    la plus proche, à moins de rayon_praticable_m. */
 conduite: {rayon_praticable_m:600},

 /* Échelons : nombre de sous-unités, véhicules (ou groupes à pied), gabarit (front × profondeur) et dispersion
    (minutes d'écart entre la tête et la queue, sert d'incertitude de base sur les horaires). */
 echelons: {
  section:   {lbl:"section",   sous_unite:"groupe",    sous_unites:3, vehicules:4,  front_km:0.6, prof_km:0.4, dispersion_min:5},
  compagnie: {lbl:"compagnie", sous_unite:"section",   sous_unites:3, vehicules:13, front_km:1.5, prof_km:1,   dispersion_min:15},
  bataillon: {lbl:"bataillon", sous_unite:"compagnie", sous_unites:3, vehicules:45, front_km:4,   prof_km:3,   dispersion_min:40}
 },

 /* Unités types (bibliothèque). elements = nombre de véhicules, ou de groupes pour une unité à pied (element = "groupe").
    composition : détail des éléments (la somme des nombres = elements). Les 7 premières reprennent les anciens « modeles ». */
 unites_types: [
  {id:"sec-meca",   nom:"Section mécanisée",    echelon:"section",   classe:"chenille",   element:"véhicule", elements:4,  front_km:0.6, prof_km:0.4, dispersion_min:5,
   composition:[{designation:"véhicule de combat d'infanterie", nombre:4, classe:"chenille"}]},
  {id:"cie-meca",   nom:"Compagnie mécanisée",  echelon:"compagnie", classe:"chenille",   element:"véhicule", elements:13, front_km:1.5, prof_km:1,   dispersion_min:15,
   composition:[{designation:"véhicule de combat d'infanterie", nombre:12, classe:"chenille"}, {designation:"véhicule de commandement", nombre:1, classe:"chenille"}]},
  {id:"esc-chars",  nom:"Escadron de chars",    echelon:"compagnie", classe:"chenille",   element:"véhicule", elements:13, front_km:2,   prof_km:1.5, dispersion_min:15,
   composition:[{designation:"char de combat", nombre:13, classe:"chenille"}]},
  {id:"btn-meca",   nom:"Bataillon mécanisé",   echelon:"bataillon", classe:"chenille",   element:"véhicule", elements:45, front_km:4,   prof_km:3,   dispersion_min:40,
   composition:[{designation:"véhicule de combat d'infanterie", nombre:36, classe:"chenille"}, {designation:"char de combat", nombre:4, classe:"chenille"}, {designation:"véhicule de commandement", nombre:5, classe:"chenille"}]},
  {id:"cie-moto",   nom:"Compagnie motorisée",  echelon:"compagnie", classe:"roue",       element:"véhicule", elements:12, front_km:1.5, prof_km:1,   dispersion_min:15,
   composition:[{designation:"véhicule blindé à roues", nombre:11, classe:"roue"}, {designation:"véhicule de commandement", nombre:1, classe:"roue"}]},
  {id:"sec-pied",   nom:"Section à pied",       echelon:"section",   classe:"fantassin",  element:"groupe",   elements:3,  front_km:0.4, prof_km:0.3, dispersion_min:5,
   composition:[{designation:"groupe de combat", nombre:3, classe:"fantassin"}]},
  {id:"cie-pied",   nom:"Compagnie à pied",     echelon:"compagnie", classe:"fantassin",  element:"groupe",   elements:9,  front_km:1,   prof_km:0.8, dispersion_min:15,
   composition:[{designation:"groupe de combat", nombre:9, classe:"fantassin"}]},
  {id:"cvoi-log",   nom:"Convoi logistique",    echelon:"section",   classe:"logistique", element:"véhicule", elements:10, front_km:0.3, prof_km:2,   dispersion_min:10,
   composition:[{designation:"camion gros porteur", nombre:8, classe:"logistique"}, {designation:"véhicule d'escorte à roues", nombre:2, classe:"roue"}]}
 ],
 // unité type prise quand on ne connaît que la classe (ancien « unite_type » de la conduite)
 unite_par_defaut: {chenille:"cie-meca", roue:"cie-moto", logistique:"cvoi-log", fantassin:"cie-pied"},

 /* Zones de regroupement : surface libre nécessaire par véhicule (ou groupe), couvert minimal (part forêt + bâti
    de la zone, 0 à 1), distance à l'objectif (km), hors vue de nos positions et des points hauts, durée du
    regroupement par mode d'action (minutes). */
 regroupement: {
  surface_par_vehicule_m2:2500,
  distance_axe_max_m:1500,   // la zone doit être à moins de cette distance de l'axe suivi
  nb_max:5,
  couvert_min:0.5,
  distance_objectif_km:{min:2, max:8},
  hors_vue:true,
  duree_min:{attaque:45, reco:15, repli:30, marche:20}
 },

 /* Niveaux forte / moyenne / faible (présence probable, zones à survoler, plausibilité) : part du total, en %. */
 seuils: {forte_pct:30, moyenne_pct:10},

 /* Délais des isochrones (minutes). Planification : depuis le départ ; conduite : depuis chaque contact. */
 isochrones_min: {planification:[15, 30, 60, 120], conduite:[5, 10, 20, 40]},

 /* Horaires (planification) : un jalon tous les jalon_km et à chaque ouvrage ; incertitude = dispersion de
    l'unité + incertitude_pct du temps de route. */
 horaires: {jalon_km:3, incertitude_pct:10, halte_intervalle_min:120, halte_duree_min:15},   // + une halte de halte_duree_min toutes les halte_intervalle_min de route

 /* Présence probable (conduite), reprise de l'ancien outil de conduite : part du temps écoulé passée en mouvement,
    bonus d'attrait du terrain en mouvement ou à l'arrêt, bonus le long des axes prévus. */
 presence: {mobilite_pct:50, mouvement:{bonus_couloir:1.5, bonus_axe:1.3, attrait_min:0.02}, arret:{bonus_foret:1.5, bonus_bati:1, couvert_plein:0.5},
            axes_prevus:{bonus:2, largeur_m:500, poids:{forte:1, moyenne:0.6, faible:0.3}},
            // observation sans contact : les mailles vues sont « nettoyées », effet qui s'efface en duree_effet_min
            observation:{duree_effet_min:30}},
 /* Zones à survoler : rayon, nombre, espacement minimal entre deux zones (en rayons), masse minimale (éléments attendus)
    pour retenir une zone, seuils des raisons affichées (couvert, proximité d'un axe prévu = facteur d'axe). */
 zones_a_survoler: {rayon_m:500, nb:5, espacement_rayons:2, masse_min:0.001, seuil_raison_couvert:0.3, seuil_raison_axe:1.3},
 /* Ce qu'on cherche dans une zone à survoler, par classe. */
 a_chercher: {chenille:"véhicules à chenilles, poussière, bruit, traces dans les champs et sur les pistes",
              roue:"véhicules à roues, poussière, bruit de moteur, traces sur les pistes",
              logistique:"camions gros porteurs, colonnes sur les routes, aires de stationnement",
              fantassin:"groupes à pied, mouvements, traces, lueurs ou fumées"}
};

/* ====================================================================================================================
   DOCTRINE ENNEMIE DE NIVEAU DIVISION – TOUT EST FICTIF, À VÉRIFIER ET À REMPLACER.
   Même forme que DOCTRINE (mêmes rubriques, mêmes sens), valeurs à l'échelle d'une division ennemie qui engage des
   brigades et des régiments sur un front de 120 km, à la maille de 500 m. Aucune valeur n'est issue d'un document :
   ni les vitesses de marche, ni les haltes, ni les gabarits (front, profondeur, nombre de véhicules), ni les délais
   d'échelonnement, ni les distances de regroupement, ni les rayons des zones à survoler. Un doctrinaire doit les
   vérifier et les remplacer ; la rubrique _sources le rappelle.
   Rubriques propres à la Division (absentes de DOCTRINE : sans effet sur l'échelon GTIA) :
   - echelonnement : vagues successives d'une même manœuvre ; une unité planifiée appartient à une vague et part
     decalage_min après l'heure du scénario (sauf heure propre) ;
   - axes.facteur_hors_couloir : multiplicateur de temps, pour le choix du chemin seulement, hors des couloirs de mobilité
     de la zone ; 1 = aucun effet ;
   - axes.couloirs : définition de ces couloirs de mobilité, calculés par l'outil Ennemi lui-même (moteur-ennemi.js, ME.couloirsDiv ;
     l'outil Terrain Division ne donne que des faits, décision du 01/12/2026) : zones GO d'au moins largeur_m de large et
     surface_min_km2 de surface (valeurs reprises de l'ancienne analyse divisionnaire : axes inchangés) ;
   - axes.separation_unites : deux unités de la même vague cherchent des axes distincts ; près de l'axe déjà choisi d'une
     autre unité de la vague (à moins de ecart_m, hors des abords du départ et de l'objectif), temps multiplié par penalite,
     pour le choix du chemin seulement.
   ==================================================================================================================== */
const DOCTRINE_CLASSES_DIV = ["chenille", "roue", "logistique"];   // = ARMS_DIV de moteur-terrain.js (pas de fantassin)
const DOCTRINE_ECHELONS_DIV = ["bataillon", "regiment", "brigade"];
const DOCTRINE_DIV = {
 version: 1,
 echelon: "DIV",
 source: "FICTIF – à remplacer",
 note: "Doctrine ennemie de niveau division inventée pour le démonstrateur, à vérifier et à remplacer par la doctrine réelle. Aucune valeur n'est issue d'un document de référence.",
 _sources: {
  echelon_division: "Aucune source : valeurs inventées pour le démonstrateur (01/12/2026), à vérifier par un doctrinaire. Aucun texte de doctrine n'a été consulté.",
  a_verifier: "Vitesses de marche et d'attaque, haltes, gabarits des brigades et des régiments (front, profondeur, véhicules), délais entre vagues, écart entre les axes de deux unités, largeur et surface minimale des couloirs de mobilité suivis par les axes, distances et durées de regroupement, rayon des zones à survoler, délais des isochrones."
 },
 vitesses_pct: {
  chenille:   {attaque:40, reco:45, repli:60, marche:70},
  roue:       {attaque:50, reco:55, repli:65, marche:75},
  logistique: {attaque:45, reco:45, repli:60, marche:70}
 },
 modes_action: {
  attaque: {lbl:"attaque",           poids_surete_pct:50, ecart_axes_m:4000, penalite_axe_deja_pris:3, suit_routes:false, regroupe:true},
  reco:    {lbl:"reconnaissance",    poids_surete_pct:80, ecart_axes_m:3000, penalite_axe_deja_pris:3, suit_routes:false, regroupe:false},
  repli:   {lbl:"repli",             poids_surete_pct:30, ecart_axes_m:5000, penalite_axe_deja_pris:2, suit_routes:true,  regroupe:true},
  marche:  {lbl:"marche (déplacement)", poids_surete_pct:0, ecart_axes_m:6000, penalite_axe_deja_pris:2, suit_routes:true, regroupe:false}
 },
 surete: {poids_max:6, facteur_hors_route:1.5},
 vitesse_min_pct: 5,
 axes: {nb_max:3, rayon_objectif_m:1500, zone_libre_extremites_m:5000, recouvrement_max_sur_pct:80, recouvrement_max_variante_pct:70, surete_preferee_des_pct:50,
        facteur_hors_couloir:1.3, couloirs:{largeur_m:3000, surface_min_km2:20}, separation_unites:{ecart_m:6000, penalite:2}},
 exposition: {observateurs_pour_plein:2, attenuation_foret:0.8, attenuation_bati:0.5, seuil_expose:0.5, seuil_couvert:0.5},
 conduite: {rayon_praticable_m:2000},
 echelons: {
  bataillon: {lbl:"bataillon", sous_unite:"compagnie", sous_unites:3, vehicules:45,  front_km:4,  prof_km:6,  dispersion_min:30},
  regiment:  {lbl:"régiment",  sous_unite:"bataillon", sous_unites:3, vehicules:150, front_km:8,  prof_km:15, dispersion_min:60},
  brigade:   {lbl:"brigade",   sous_unite:"bataillon", sous_unites:4, vehicules:450, front_km:12, prof_km:30, dispersion_min:120}
 },
 unites_types: [
  {id:"bde-meca",  nom:"Brigade mécanisée",   echelon:"brigade",   classe:"chenille",   element:"véhicule", elements:450, front_km:12, prof_km:30, dispersion_min:120,
   composition:[{designation:"véhicule de combat d'infanterie", nombre:300, classe:"chenille"}, {designation:"char de combat", nombre:100, classe:"chenille"}, {designation:"véhicule de commandement et d'appui", nombre:50, classe:"roue"}]},
  {id:"bde-chars", nom:"Brigade blindée",     echelon:"brigade",   classe:"chenille",   element:"véhicule", elements:400, front_km:12, prof_km:28, dispersion_min:120,
   composition:[{designation:"char de combat", nombre:280, classe:"chenille"}, {designation:"véhicule de combat d'infanterie", nombre:90, classe:"chenille"}, {designation:"véhicule de commandement et d'appui", nombre:30, classe:"roue"}]},
  {id:"rgt-meca",  nom:"Régiment mécanisé",   echelon:"regiment",  classe:"chenille",   element:"véhicule", elements:150, front_km:8,  prof_km:15, dispersion_min:60,
   composition:[{designation:"véhicule de combat d'infanterie", nombre:120, classe:"chenille"}, {designation:"char de combat", nombre:20, classe:"chenille"}, {designation:"véhicule de commandement", nombre:10, classe:"chenille"}]},
  {id:"rgt-moto",  nom:"Régiment motorisé",   echelon:"regiment",  classe:"roue",       element:"véhicule", elements:160, front_km:8,  prof_km:16, dispersion_min:60,
   composition:[{designation:"véhicule blindé à roues", nombre:145, classe:"roue"}, {designation:"véhicule de commandement", nombre:15, classe:"roue"}]},
  {id:"rgt-art",   nom:"Régiment d'artillerie", echelon:"regiment", classe:"chenille",  element:"véhicule", elements:110, front_km:6,  prof_km:12, dispersion_min:60,
   composition:[{designation:"pièce automotrice", nombre:54, classe:"chenille"}, {designation:"véhicule de munitions", nombre:44, classe:"logistique"}, {designation:"véhicule de commandement", nombre:12, classe:"roue"}]},
  {id:"btn-reco",  nom:"Bataillon de reconnaissance", echelon:"bataillon", classe:"roue", element:"véhicule", elements:40, front_km:6, prof_km:5, dispersion_min:30,
   composition:[{designation:"véhicule de reconnaissance à roues", nombre:36, classe:"roue"}, {designation:"véhicule de commandement", nombre:4, classe:"roue"}]},
  {id:"grpt-log",  nom:"Groupement logistique divisionnaire", echelon:"regiment", classe:"logistique", element:"véhicule", elements:300, front_km:3, prof_km:25, dispersion_min:90,
   composition:[{designation:"camion gros porteur", nombre:270, classe:"logistique"}, {designation:"véhicule d'escorte à roues", nombre:30, classe:"roue"}]}
 ],
 unite_par_defaut: {chenille:"rgt-meca", roue:"rgt-moto", logistique:"grpt-log"},
 /* Vagues successives : une unité planifiée part decalage_min après l'heure du scénario (heure propre prioritaire). */
 echelonnement: {
  vague_par_defaut: "e1",
  vagues: [
   {id:"e1",      lbl:"premier échelon", decalage_min:0},
   {id:"e2",      lbl:"second échelon",  decalage_min:240},
   {id:"reserve", lbl:"réserve",         decalage_min:480}
  ]
 },
 regroupement: {
  surface_par_vehicule_m2:10000,
  distance_axe_max_m:5000,
  nb_max:5,
  couvert_min:0.3,
  distance_objectif_km:{min:8, max:30},
  hors_vue:true,
  duree_min:{attaque:180, reco:30, repli:90, marche:60}
 },
 // niveaux plus bas qu'en GTIA : une brigade en colonne s'étale sur des dizaines de kilomètres, chaque zone à survoler n'en porte qu'une petite part
 seuils: {forte_pct:12, moyenne_pct:5},
 isochrones_min: {planification:[60, 120, 240, 480], conduite:[30, 60, 120, 240]},
 horaires: {jalon_km:10, incertitude_pct:15, halte_intervalle_min:180, halte_duree_min:30},
 presence: {mobilite_pct:50, mouvement:{bonus_couloir:1.5, bonus_axe:1.3, attrait_min:0.02}, arret:{bonus_foret:1.5, bonus_bati:1, couvert_plein:0.5},
            axes_prevus:{bonus:2, largeur_m:2000, poids:{forte:1, moyenne:0.6, faible:0.3}},
            observation:{duree_effet_min:60}},
 zones_a_survoler: {rayon_m:2500, nb:6, espacement_rayons:2, masse_min:0.001, seuil_raison_couvert:0.3, seuil_raison_axe:1.3},
 a_chercher: {chenille:"colonnes de chars et de véhicules chenillés, poussière, traces dans les champs, aires de stationnement en lisière",
              roue:"colonnes de véhicules à roues sur les routes, poussière, postes de commandement en bord de route",
              logistique:"colonnes de camions sur les grands axes, dépôts, aires de stationnement, points de ravitaillement"}
};

const _clone = o => JSON.parse(JSON.stringify(o));
// doctrine de référence, classes et échelons d'unité selon l'échelon de la zone ("DIV" ; toute autre valeur = GTIA)
const _div = echelon => echelon === "DIV";
function doctrineReference(echelon){ return _div(echelon) ? DOCTRINE_DIV : DOCTRINE; }
function classesDoctrine(echelon){ return _div(echelon) ? DOCTRINE_CLASSES_DIV : DOCTRINE_CLASSES; }
function echelonsDoctrine(echelon){ return _div(echelon) ? DOCTRINE_ECHELONS_DIV : DOCTRINE_ECHELONS; }
function doctrineParDefaut(echelon){ return _clone(doctrineReference(echelon)); }
function classeDepuisAncienType(t){ return DOCTRINE_CLASSES.includes(t) ? t : DOCTRINE_ANCIENS_TYPES[t] || null; }

// Complète une surcharge partielle par les valeurs par défaut, clé par clé (sous-objets fusionnés, tableaux
// remplacés en entier, types différents ignorés, clés inconnues ignorées). Renvoie un nouvel objet complet.
// echelon : "DIV" = complétée par DOCTRINE_DIV ; absent = DOCTRINE (comme avant). L'échelon et les sources ne se surchargent pas.
function completerDoctrine(surcharge, echelon){
 const r = doctrineParDefaut(echelon);
 const fusion = (a, b) => { for (const k in b || {}) {
  if (!(k in a) || k === "version" || k === "echelon" || k === "_sources") continue;
  if (Array.isArray(a[k])) { if (Array.isArray(b[k])) a[k] = _clone(b[k]); }
  else if (a[k] && typeof a[k] === "object") { if (b[k] && typeof b[k] === "object" && !Array.isArray(b[k])) fusion(a[k], b[k]); }
  else if (typeof b[k] === typeof a[k]) a[k] = b[k];
 } };
 fusion(r, surcharge);
 return r;
}

// Complète puis contrôle une doctrine. Renvoie {doctrine (complète), erreurs:[texte], ok}.
// Une doctrine avec erreurs ne doit pas être employée (l'outil garde alors la précédente).
// echelon : "DIV" = doctrine de niveau division (classes et échelons d'unité de la Division, vagues contrôlées).
function validerDoctrine(surcharge, echelon){
 const d = completerDoctrine(surcharge, echelon), E = [], DOCTRINE_CLASSES = classesDoctrine(echelon), DOCTRINE_ECHELONS = echelonsDoctrine(echelon);
 const pos = (v, ou) => { if (!(typeof v === "number" && isFinite(v) && v > 0)) E.push(ou + " : nombre positif attendu (" + v + ")"); };
 const pct = (v, ou) => { if (!(typeof v === "number" && v >= 0 && v <= 100)) E.push(ou + " : pourcentage entre 0 et 100 attendu (" + v + ")"); };
 for (const k of DOCTRINE_CLASSES) for (const m of DOCTRINE_MODES) { const v = d.vitesses_pct[k] && d.vitesses_pct[k][m]; pos(v, `vitesses_pct.${k}.${m}`); if (v > 100) E.push(`vitesses_pct.${k}.${m} : au plus 100 % de la vitesse du terrain`); }
 for (const m of DOCTRINE_MODES) { const a = d.modes_action[m]; pct(a.poids_surete_pct, `modes_action.${m}.poids_surete_pct`); pos(a.ecart_axes_m, `modes_action.${m}.ecart_axes_m`);
  if (!(a.penalite_axe_deja_pris >= 1)) E.push(`modes_action.${m}.penalite_axe_deja_pris : au moins 1`); }
 if (!(d.surete.facteur_hors_route >= 1)) E.push("surete.facteur_hors_route : au moins 1");
 for (const e of DOCTRINE_ECHELONS) { const x = d.echelons[e]; for (const f of ["sous_unites", "vehicules", "front_km", "prof_km", "dispersion_min"]) pos(x[f], `echelons.${e}.${f}`); }
 const ids = new Set();
 d.unites_types.forEach((u, i) => { const ou = `unites_types[${i}] (${u && u.nom})`;
  if (!u || typeof u !== "object") return E.push(ou + " : objet attendu");
  if (!u.id || ids.has(u.id)) E.push(ou + " : identifiant absent ou en double"); ids.add(u.id);
  if (!DOCTRINE_CLASSES.includes(u.classe)) E.push(ou + " : classe inconnue « " + u.classe + " » (" + DOCTRINE_CLASSES.join(", ") + ")");
  if (!DOCTRINE_ECHELONS.includes(u.echelon)) E.push(ou + " : échelon inconnu « " + u.echelon + " »");
  for (const f of ["elements", "front_km", "prof_km", "dispersion_min"]) pos(u[f], ou + "." + f);
  if (Array.isArray(u.composition) && u.composition.length) { const s = u.composition.reduce((a, c) => a + (+c.nombre || 0), 0);
   if (s !== u.elements) E.push(ou + " : la composition compte " + s + " éléments, l'unité " + u.elements);
   u.composition.forEach(c => { if (!DOCTRINE_CLASSES.includes(c.classe)) E.push(ou + " : classe inconnue dans la composition « " + c.classe + " »"); }); } });
 for (const k of DOCTRINE_CLASSES) if (!ids.has(d.unite_par_defaut[k])) E.push(`unite_par_defaut.${k} : unité type « ${d.unite_par_defaut[k]} » introuvable`);
 const g = d.regroupement; pos(g.surface_par_vehicule_m2, "regroupement.surface_par_vehicule_m2");
 if (!(g.couvert_min >= 0 && g.couvert_min <= 1)) E.push("regroupement.couvert_min : entre 0 et 1");
 if (!(g.distance_objectif_km.min >= 0 && g.distance_objectif_km.max > g.distance_objectif_km.min)) E.push("regroupement.distance_objectif_km : 0 ≤ min < max");
 for (const m of DOCTRINE_MODES) pos(g.duree_min[m], `regroupement.duree_min.${m}`);
 pct(d.seuils.forte_pct, "seuils.forte_pct"); pct(d.seuils.moyenne_pct, "seuils.moyenne_pct");
 if (!(d.seuils.forte_pct > d.seuils.moyenne_pct)) E.push("seuils : forte_pct doit dépasser moyenne_pct");
 for (const k of ["planification", "conduite"]) { const a = d.isochrones_min[k];
  if (!Array.isArray(a) || !a.length || a.some((v, i) => !(v > 0) || (i && v <= a[i-1]))) E.push(`isochrones_min.${k} : délais positifs croissants attendus`); }
 pos(d.horaires.jalon_km, "horaires.jalon_km"); pct(d.horaires.incertitude_pct, "horaires.incertitude_pct");
 pos(d.horaires.halte_intervalle_min, "horaires.halte_intervalle_min"); if (!(d.horaires.halte_duree_min >= 0)) E.push("horaires.halte_duree_min : 0 ou plus");
 pct(d.vitesse_min_pct, "vitesse_min_pct"); if (!(d.vitesse_min_pct > 0)) E.push("vitesse_min_pct : strictement positif");
 for (const f of ["nb_max", "rayon_objectif_m", "zone_libre_extremites_m"]) pos(d.axes[f], "axes." + f);
 for (const f of ["recouvrement_max_sur_pct", "recouvrement_max_variante_pct", "surete_preferee_des_pct"]) pct(d.axes[f], "axes." + f);
 pos(d.exposition.observateurs_pour_plein, "exposition.observateurs_pour_plein");
 for (const f of ["attenuation_foret", "attenuation_bati", "seuil_expose", "seuil_couvert"]) if (!(d.exposition[f] >= 0 && d.exposition[f] <= 1)) E.push("exposition." + f + " : entre 0 et 1");
 pos(d.conduite.rayon_praticable_m, "conduite.rayon_praticable_m"); pos(g.distance_axe_max_m, "regroupement.distance_axe_max_m"); pos(g.nb_max, "regroupement.nb_max");
 pos(d.zones_a_survoler.rayon_m, "zones_a_survoler.rayon_m"); pos(d.zones_a_survoler.nb, "zones_a_survoler.nb"); pos(d.presence.observation.duree_effet_min, "presence.observation.duree_effet_min");
 // rubriques propres à la Division (présentes seulement dans DOCTRINE_DIV)
 if (d.axes.facteur_hors_couloir !== undefined && !(d.axes.facteur_hors_couloir >= 1)) E.push("axes.facteur_hors_couloir : au moins 1");
 if (d.axes.couloirs) { pos(d.axes.couloirs.largeur_m, "axes.couloirs.largeur_m"); pos(d.axes.couloirs.surface_min_km2, "axes.couloirs.surface_min_km2"); }
 if (d.axes.separation_unites) { pos(d.axes.separation_unites.ecart_m, "axes.separation_unites.ecart_m"); if (!(d.axes.separation_unites.penalite >= 1)) E.push("axes.separation_unites.penalite : au moins 1"); }
 if (d.echelonnement) { const V = d.echelonnement.vagues, vu = new Set();
  if (!Array.isArray(V) || !V.length) E.push("echelonnement.vagues : liste de vagues attendue");
  else V.forEach((v, i) => { if (!v || !v.id || vu.has(v.id)) E.push(`echelonnement.vagues[${i}] : identifiant absent ou en double`); else vu.add(v.id);
   if (!(typeof (v && v.decalage_min) === "number" && v.decalage_min >= 0)) E.push(`echelonnement.vagues[${i}].decalage_min : 0 ou plus`); });
  if (!vu.has(d.echelonnement.vague_par_defaut)) E.push("echelonnement.vague_par_defaut : vague « " + d.echelonnement.vague_par_defaut + " » introuvable"); }
 return {doctrine:d, erreurs:E, ok:!E.length};
}

if (typeof module !== "undefined" && module.exports)
 module.exports = {DOCTRINE, DOCTRINE_CLASSES, DOCTRINE_MODES, DOCTRINE_ECHELONS, DOCTRINE_ANCIENS_TYPES, doctrineParDefaut, completerDoctrine, validerDoctrine, classeDepuisAncienType,
  DOCTRINE_DIV, DOCTRINE_CLASSES_DIV, DOCTRINE_ECHELONS_DIV, doctrineReference, classesDoctrine, echelonsDoctrine};
