/**
 * The battlemap a campaign starts with.
 *
 * One constant rather than the same string typed into three places, which is
 * what it was: the campaign page writing a new scene, the Agnostic
 * provisioner, and the route that makes a campaign. Three copies of a
 * filename is three places to miss when the picture changes, and the picture
 * changing is the only thing this is for.
 */
export const DEFAULT_BATTLEMAP = "/attached_assets/market_battlemap.webp";

/**
 * Pictures that have been the default before now.
 *
 * A scene still showing one of these is a scene nobody has chosen a picture
 * for, so it follows the default when the default moves. One somebody picked
 * themselves is theirs and is never touched.
 */
export const PAST_DEFAULT_BATTLEMAPS: readonly string[] = [
  "/attached_assets/default_battlemap.webp",
  "/attached_assets/market_battlemap.webp",
];

/** Is this scene still on whatever the default happened to be when it was made? */
export const onDefaultBattlemap = (background: string | null | undefined): boolean =>
  !background || PAST_DEFAULT_BATTLEMAPS.includes(background.trim());
