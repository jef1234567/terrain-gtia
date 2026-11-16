/* Bandeau de navigation commun aux quatre outils (Terrain, Ennemi, Radars, Implantation).
   Usage dans une page : <link rel="stylesheet" href="theme.css"> puis <script src="navigation.js"></script> (dans <head>).
   - Le bandeau est injecté en haut ; body reçoit la classe "avec-nav" (theme.css décale toute la page sous le bandeau).
   - Les liens ouvrent l'autre outil dans le même onglet, sur la zone courante (?zone=<id>, clé localStorage
     "terrain-gtia-zone-courante", déjà lue par les quatre outils).
   - API exposée : NAV.zone(nom, id)  → affiche le nom de la zone ouverte et le mémorise pour les autres outils ;
                   NAV.occupe = () => bool → si vrai au moment du clic, demande confirmation avant de quitter (calcul en cours, travail non enregistré).
   Aucune dépendance. */
(function(){
 "use strict";
 var OUTILS = [
  {f:"index.html",        n:"1", t:"Terrain",      d:"Analyse du terrain : mobilité par classe, franchissements, couverts, vues"},
  {f:"ennemi.html",       n:"2", t:"Ennemi",       d:"Planification et conduite : axes, horaires, présence probable"},
  {f:"radars.html",       n:"3", t:"Radars",       d:"Couverture amie, défilement face aux radars ennemis, contre-batterie"},
  {f:"implantation.html", n:"4", t:"Implantation", d:"Où placer un char pour le meilleur champ de tir"}
 ];
 var KZ = "terrain-gtia-zone-courante", KN = "terrain-gtia-zone-courante-nom";
 function lire(k){ try { return localStorage.getItem(k); } catch(e) { return null; } }
 function ecrire(k, v){ try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch(e) {} }
 function page(){ var p = location.pathname.split("/").pop() || "index.html"; return p; }
 function esc(s){ return String(s).replace(/[&<>"]/g, function(c){ return {"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]; }); }

 var NAV = window.NAV = { occupe: null, el: null };

 var NOM_LOCAL = null;   // nom affiché seulement dans cette page (ex. « Grande zone » des radars), non partagé
 NAV.zone = function(nom, id){
  if (id == null && nom != null) { NOM_LOCAL = nom; maj(); return; }   // pas d'identifiant : affichage local, la zone terrain partagée reste inchangée
  NOM_LOCAL = null;
  if (id != null) ecrire(KZ, id);
  if (nom != null) ecrire(KN, nom);
  maj();
 };

 function maj(){
  if (!NAV.el) return;
  var nom = NOM_LOCAL || lire(KN), z = NAV.el.querySelector(".no-zone");
  z.innerHTML = nom ? '<span>Zone</span><b title="' + esc(nom) + '">' + esc(nom) + '</b>' : '<span>Aucune zone ouverte</span>';
 }

 function aller(e){
  var a = e.currentTarget, f = a.getAttribute("data-f");
  e.preventDefault();
  if (a.classList.contains("on")) { NAV.el.classList.remove("ouvert"); return; }
  var occ = false; try { occ = typeof NAV.occupe === "function" && NAV.occupe(); } catch(x) {}
  if (occ && !confirm("Un calcul ou un travail non enregistré est en cours dans cet outil.\nQuitter quand même vers « " + a.getAttribute("data-t") + " » ?")) return;
  var id = lire(KZ);
  location.href = f + (id ? "?zone=" + encodeURIComponent(id) : "");
 }

 function monter(){
  if (document.getElementById("navOutils")) return;
  var ici = page(), h = document.createElement("nav");
  h.id = "navOutils"; h.setAttribute("aria-label", "Outils");
  h.innerHTML =
   '<button class="no-menu" type="button" aria-label="Menu des outils">☰</button>' +
   '<a class="no-marque" href="app.html" title="Accueil"><i></i>Terrain GTIA <small>aide à l\'analyse · démonstrateur</small></a>' +
   '<div class="no-onglets">' + OUTILS.map(function(o){
     return '<a href="' + o.f + '" data-f="' + o.f + '" data-t="' + o.t + '" title="' + esc(o.d) + '"' + (o.f === ici ? ' class="on" aria-current="page"' : '') +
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
 window.addEventListener("storage", function(e){ if (e.key === KN) maj(); });
})();
