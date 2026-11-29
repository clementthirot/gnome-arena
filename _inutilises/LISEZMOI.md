# Assets inutilisés

Fichiers que le jeu ne charge plus (aucune référence dans le code, les manifestes ou les thèmes), déplacés ici
depuis `public/` le 29/11/2026 à la demande de Clément, en gardant leur chemin (`public/sprites/...` → `_inutilises/sprites/...`).
Ce dossier est hors du build (Vite ne publie que `public/`). Rien n'est supprimé : à toi de trier.

Pour en remettre un en service : le redéplacer à son chemin d'origine sous `public/` et le référencer dans le manifeste.
La liste à jour vient de `npm run audit -- --write` (docs/audit-assets.md).
