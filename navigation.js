/* Bandeau de navigation commun aux quatre outils (Terrain, Ennemi, Radars, Implantation).
   Usage dans une page : <link rel="stylesheet" href="theme.css"> puis <script src="navigation.js"></script> (dans <head>).
   - Le bandeau est injecté en haut ; body reçoit la classe "avec-nav" (theme.css décale toute la page sous le bandeau).
   - Les liens ouvrent l'autre outil dans le même onglet, sur la zone courante (?zone=<id>, clé localStorage
     "terrain-gtia-zone-courante", déjà lue par les quatre outils).
   - API exposée : NAV.zone(nom, id, echelon) → affiche le nom de la zone ouverte et le mémorise pour les autres outils ;
                     echelon = "DIV" pour une zone Division (mémorisé avec la zone, clé "terrain-gtia-zone-courante-echelon"),
                     absent pour une zone GTIA ;
                   NAV.occupe = () => bool → si vrai au moment du clic, demande confirmation avant de quitter (calcul en cours, travail non enregistré) ;
                   NAV.affichage(echelon) → échelon affiché par cette page seulement (outil Terrain : échelon choisi dans le sélecteur, avant même
                     l'analyse) ; sans appel, l'échelon affiché est celui de la zone courante partagée.
   - Le bandeau et le titre de la page disent l'échelon (01/12/2026) : marque « Terrain GTIA » ou « Terrain Division » ; titre de la page
     suivi de « – Division » sur une zone Division (sauf si la page le gère elle-même, outil Terrain : NAV.affichage).
   - Échelon Division (01/12/2026) : Terrain, Ennemi et Radars s'ouvrent sur la même zone Division ; l'outil Implantation n'existe
     pas à cet échelon : son onglet est grisé quand la zone courante est une zone Division, et un clic propose d'ouvrir Implantation
     sur une zone GTIA (implantation.html écarte alors les zones Division). Le bandeau signale « Division » à côté du nom de la zone.
   Aucune dépendance. */
(function(){
 "use strict";
 var OUTILS = [
  {f:"index.html",        n:"1", t:"Terrain",      d:"Analyse du terrain : mobilité par classe, franchissements, couverts, vues"},
  {f:"ennemi.html",       n:"2", t:"Ennemi",       d:"Planification et conduite : axes, horaires, présence probable"},
  {f:"radars.html",       n:"3", t:"Radars",       d:"Couverture amie, défilement face aux radars ennemis, contre-batterie"},
  {f:"implantation.html", n:"4", t:"Implantation", d:"Où placer un char pour le meilleur champ de tir", gtia:true},   // gtia : pas d'échelon Division
  {f:"berges.html",       n:"5", t:"Berges",       d:"Coupures humides : gués, sites de pont flottant ami et ennemi, SPRAT"}   // zone propre (rectangle sur la carte), données IGN et Hub'Eau
 ];
 var KZ = "terrain-gtia-zone-courante", KN = "terrain-gtia-zone-courante-nom", KE = "terrain-gtia-zone-courante-echelon";
 function lire(k){ try { return localStorage.getItem(k); } catch(e) { return null; } }
 function ecrire(k, v){ try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch(e) {} }
 function page(){ var p = location.pathname.split("/").pop() || "index.html"; return p; }
 function esc(s){ return String(s).replace(/[&<>"]/g, function(c){ return {"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]; }); }

 var NAV = window.NAV = { occupe: null, el: null };

 var NOM_LOCAL = null;   // nom affiché seulement dans cette page (ex. « Grande zone » des radars), non partagé
 NAV.zone = function(nom, id, echelon){
  if (id == null && nom != null) { NOM_LOCAL = nom; maj(); return; }   // pas d'identifiant : affichage local, la zone terrain partagée reste inchangée
  NOM_LOCAL = null;
  if (id != null) { ecrire(KZ, id); ecrire(KE, echelon === "DIV" ? "DIV" : null); }
  if (nom != null) ecrire(KN, nom);
  maj();
 };

 var ECH_AFF = null, TITRE0 = null;   // échelon affiché imposé par la page (NAV.affichage) ; titre d'origine de la page
 NAV.affichage = function(echelon){ ECH_AFF = echelon === "DIV" ? "DIV" : "GTIA"; maj(); };
 // échelon de la zone courante partagée : "DIV" ou "GTIA"
 NAV.echelon = function(){ return lire(KE) === "DIV" ? "DIV" : "GTIA"; };

 function maj(){
  if (!NAV.el) return;
  var nom = NOM_LOCAL || lire(KN), z = NAV.el.querySelector(".no-zone"), div = !NOM_LOCAL && NAV.echelon() === "DIV";
  var aff = ECH_AFF ? ECH_AFF === "DIV" : div, t = NAV.el.querySelector(".no-marque-t");
  if (t) t.textContent = aff ? "Terrain Division" : "Terrain GTIA";
  if (!ECH_AFF && TITRE0 != null) document.title = div ? TITRE0.replace(/\s*\bGTIA\b/, "") + " – Division" : TITRE0;
  z.innerHTML = nom ? '<span>Zone</span>' + (div ? '<em class="no-div" title="Zone Division : 120 × 40 km, maille 500 m">Division</em>' : '') + '<b title="' + esc(nom) + '">' + esc(nom) + '</b>' : '<span>Aucune zone ouverte</span>';
  NAV.el.querySelectorAll(".no-onglets a[data-gtia]").forEach(function(a){
   a.classList.toggle("indispo", div);   // grisé mais cliquable : le clic propose d'ouvrir l'outil sur une zone GTIA
   a.title = div ? "Pas d'outil " + a.getAttribute("data-t") + " à l'échelon Division : ouvrir une zone GTIA (sous-zone depuis l'outil Terrain)" : a.getAttribute("data-d"); });
 }

 function aller(e){
  var a = e.currentTarget, f = a.getAttribute("data-f");
  e.preventDefault();
  if (a.classList.contains("on")) { NAV.el.classList.remove("ouvert"); return; }
  var occ = false; try { occ = typeof NAV.occupe === "function" && NAV.occupe(); } catch(x) {}
  if (occ && !confirm("Un calcul ou un travail non enregistré est en cours dans cet outil.\nQuitter quand même vers « " + a.getAttribute("data-t") + " » ?")) return;
  var id = lire(KZ);
  if (a.hasAttribute("data-gtia") && NAV.echelon() === "DIV") {   // outil sans échelon Division : il s'ouvre sur une zone GTIA
   if (!confirm("L'outil « " + a.getAttribute("data-t") + " » ne travaille pas à l'échelon Division (zone de 120 × 40 km).\nL'ouvrir sur la zone GTIA la plus récente (par exemple une sous-zone ouverte depuis l'outil Terrain) ?")) return;
   location.href = f + "?echelon=GTIA"; return;
  }
  location.href = f + (id ? "?zone=" + encodeURIComponent(id) : "");
 }

 function monter(){
  if (document.getElementById("navOutils")) return;
  var ici = page(), h = document.createElement("nav");
  TITRE0 = document.title;
  h.id = "navOutils"; h.setAttribute("aria-label", "Outils");
  h.innerHTML =
   '<button class="no-menu" type="button" aria-label="Menu des outils">☰</button>' +
   '<a class="no-marque" href="app.html" title="Accueil"><i></i><span class="no-marque-t">Terrain GTIA</span> <small>aide à l\'analyse · démonstrateur</small></a>' +
   '<div class="no-onglets">' + OUTILS.map(function(o){
     return '<a href="' + o.f + '" data-f="' + o.f + '" data-t="' + o.t + '" data-d="' + esc(o.d) + '"' + (o.gtia ? ' data-gtia="1"' : '') + ' title="' + esc(o.d) + '"' + (o.f === ici ? ' class="on" aria-current="page"' : '') +
      '><span class="n">' + o.n + '</span>' + o.t + '</a>'; }).join("") + '</div>' +
   '<div class="no-zone"></div>';
  document.body.insertBefore(h, document.body.firstChild);
  document.body.classList.add("avec-nav");
  NAV.el = h;
  h.querySelectorAll(".no-onglets a").forEach(function(a){ a.addEventListener("click", aller); });
  h.querySelector(".no-menu").addEventListener("click", function(){ h.classList.toggle("ouvert"); });
  document.addEventListener("click", function(e){ if (!h.contains(e.target)) h.classList.remove("ouvert"); });
  maj();
  // la carte MapLibre a pu être créée avant le décalage : on lui signale le changement de taille
  setTimeout(function(){ window.dispatchEvent(new Event("resize")); }, 0);
 }
 if (document.body) monter(); else document.addEventListener("DOMContentLoaded", monter);
 window.addEventListener("storage", function(e){ if (e.key === KN || e.key === KE) maj(); });
})();
