# Charte visuelle

Ce fichier fait foi pour la direction artistique de la vidéo. Sa traduction en code est `src/render/charte.ts` :
toute valeur partagée par plusieurs écrans en vient. Aucun nouvel asset n'entre dans le projet sans respecter
cette charte ; le relecteur bloque toute livraison qui en sort.

## Occuper tout l'écran, sans rien sous les overlays

- Le cadre vertical 1080 × 1920 est utilisé en entier : l'arène et l'interface comblent les vides.
- Aucune information (texte, jauge, héros nommé, bandeau d'annonce) sous l'interface des applications :
  zone sûre retenue `SAFE` dans `src/render/safeZone.ts` (haut 220, légende longue dès 1240, rail droit 140 px
  entre 700 et 1500), plus prudente que l'union des relevés TikTok, Reels et Shorts.
- Les zones couvertes servent au décor (gradins, public, neige), jamais à l'information.
- Contrôle : `?safe=1` (zone retenue), `?safe=tiktok`, `reels`, `shorts` ou `all` (masques par plateforme), sur chaque écran.

## Palette

Peu de couleurs, toujours les mêmes (`CHARTE.palette`) :

| Rôle | Couleur |
| --- | --- |
| Texte courant | `#ffffff` |
| Accent (titres, chiffres) | `#ffe14a` |
| Annonce d'incident | `#ffb347` |
| Raté, danger | `#ff8080` |
| Encre (bulles) | `#141420` |
| Fond de panneau | `#2a1a10` (Noël : aplat `#4a2a1c`) |
| Camps | ceux du thème (`teams` : Noël lutins `#ff6b6b` / vilains `#b48cff`) |

## Contour unique

Noir, d'un pixel : 1 pixel d'art pour les sprites (4 px écran), 1 pixel de police pour les textes.

## Échelle des pixels

1 pixel d'art = 4 px écran (`CHARTE.pixelScale`) pour l'arène, les unités, le décor et tout nouvel asset.
Exception connue, à résorber : les cadres et cartes PixelLab actuels sont posés à 1,5 (voir docs/audit-assets.md).

## Cadres

Un seul jeu :

- **Carte** (`art.menu.card`, 9-slice, `src/render/frame.ts`) : tout cadre d'information (bandeau d'annonce, cartes de vote, plaques).
- **Étiquette** : aplat uni du thème (`staging.reveal.textBacking`) avec contour noir, pour les noms et titres courts.
- **Bulle** : blanche, contour noir, pointe vers l'orateur, réservée aux répliques (scénette d'ouverture, face-à-face).

Le haut de la zone sûre est fixe, de haut en bas : le panneau de score `CHARTE.board` (petite plaque de bois
260 × 76 clouée sous la loge de l'empereur, seulement les deux chiffres dans la couleur de chaque camp, vilains à gauche
comme la jauge : « 0 – 2 » ; liseré rouge qui pulse en match décisif ; « MANCHE 3 » passe dans le bandeau au coup
d'envoi), la jauge `CHARTE.gauge`, puis le bandeau d'annonce `CHARTE.banner` (840 × 132).
Le titre de la scénette (« L'ARÈNE DE L'AVENT · JOUR 2 ») est en taille M, sous la jauge ; au dézoom, « LE PÈRE NOËL
A DISPARU » (taille L, étiquette) puis « BAGARRE GÉNÉRALE ! » (taille XL). Carte de vote : le même panneau de score,
accroché sous le titre, avec « MANCHE 1 SUR 5 » en étiquette dessous ; le numéro de vote de chaque héros est une
pastille à cheval sur le bord haut de sa carte, jamais sur le portrait. Bandes de cinéma (ralenti du
dernier K.O.) : encre de la palette avec un liseré doré, jamais un noir brut.

## Typographie

- **Pixelify Sans** seule (licence SIL OFL 1.1, vérifiée : paquet `@fontsource/pixelify-sans`), toujours contourée.
- Plus d'effet pixellisé (demande de Clément du 30/11/2026) : chaque texte est rendu en pleine résolution et lissé,
  à des tailles multiples de 11 (`textStyle`, `src/render/text.ts`).
- Pas de shader de pixelisation sur une police classique.

## Hiérarchie des textes en combat

1. Onomatopées des troupes : très petites, très brèves, 3 au plus à l'écran (`CHARTE.comic`).
2. Actions courantes (roulade, attaque) : aucun texte, l'animation suffit.
3. Grands moments (sorts des mini-boss, incidents, héros en feu, héros K.O., fin) : dans le bandeau unique,
   un seul à la fois, file par priorité, temps d'affichage minimum (`src/render/announcer.ts`).

Unités mortes : silhouettes grisées et plus transparentes (`CHARTE.corpse`). Héros K.O. : barre retirée, nom estompé.

## Économie d'assets (principe permanent)

- Réutiliser avant de créer : un nouvel asset n'est généré que si aucun existant ne peut servir, recoloré ou recadré.
- Après chaque lot : `npm run audit -- --write` puis validation de Clément avant de retirer quoi que ce soit.
- Moins d'assets = une DA plus cohérente et moins de générations PixelLab.
