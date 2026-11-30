// Constantes partagées par la scène d'arène et ses modules (src/render/arena/).

/** Monde 270 x 480 affiché en 1080 x 1920. */
export const SCALE = 4;
/** Au-dessus de cette profondeur, un objet appartient à l'interface : la caméra de jeu ne le zoome pas. */
export const UI_DEPTH = 9900;

/** Couleur CSS « #rrggbb » en entier 0xrrggbb. */
export const hex = (color: string): number => parseInt(color.slice(1), 16);
