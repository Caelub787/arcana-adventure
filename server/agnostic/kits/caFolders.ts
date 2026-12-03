/**
 * Where the C.A. kit's templates are filed.
 *
 * Just the folder names, and deliberately nothing else: this is imported by
 * the kit and by the crafting kit, which already import each other, and a
 * module that both of those need must not need either of them back. A list
 * computed from their contents would load before they had any.
 */
import { childFolder } from "@shared/agnostic/folders";

export const CA_KIT_FOLDER = "Cultivator's Adventure";

/**
 * Everything to do with forging, brewing and runes.
 *
 * A whole system's worth of templates that a campaign not using crafting
 * never touches, and most of what a GM scrolls past. Its own folder, shut
 * unless somebody opens it.
 */
export const CA_CRAFTING_FOLDER = childFolder(CA_KIT_FOLDER, "Crafting Templates");

/**
 * Wounds: the template, and every wound anybody is carrying.
 *
 * They share the Characters tab with the character sheets, and there are a
 * great many more of them — every scratch anybody has taken is a sheet. A
 * folder of their own keeps the tab readable without hiding anything.
 */
export const CA_WOUNDS_FOLDER = childFolder(CA_KIT_FOLDER, "Wounds");

/** Templates the kit has since renamed, old name first. */
export const RENAMED_TEMPLATES: ReadonlyArray<readonly [from: string, to: string]> = [
  // It was the miscellaneous one all along and said so nowhere, so the one
  // template for "a thing that is just a thing" was the hardest to find.
  ["CA Item", "CA Miscellaneous"],
];

export const CA_DEF_TEMPLATE_NAMES = { forge: "CA Blueprint", alchemy: "CA Recipe", rune: "CA Rune Recipe" } as const;
export const CA_CRAFT_ITEM_TEMPLATE_NAMES: Record<string, string> = { Material: "CA Material", Ingredient: "CA Ingredient", Ink: "CA Ink", Tool: "CA Tool", Part: "CA Part", Station: "CA Station", Scroll: "CA Scroll" };

export const CA_STATION_TEMPLATES: Array<{ name: string; craft: "Blacksmithing" | "Alchemy" | "Rune Making"; description: string; weight: number; value: number }> = [
  { name: "CA Forge", craft: "Blacksmithing", description: "A forge for Blacksmithing: whoever carries it forges here.", weight: 50, value: 150 },
  { name: "CA Alchemist Pot", craft: "Alchemy", description: "An alchemist's pot for brewing: whoever carries it brews here.", weight: 8, value: 60 },
  { name: "CA Runemaking Pen", craft: "Rune Making", description: "A runemaking pen: whoever carries it inscribes runes (it draws them).", weight: 0.1, value: 40 },
];

/**
 * Every template that belongs to the crafting systems.
 *
 * Built from the lists above rather than written out again, so a template
 * added here is filed with its own kind without anybody remembering to.
 */
export const CA_CRAFTING_TEMPLATE_NAMES: ReadonlySet<string> = new Set<string>([
  ...Object.values(CA_CRAFT_ITEM_TEMPLATE_NAMES),
  ...Object.values(CA_DEF_TEMPLATE_NAMES),
  ...CA_STATION_TEMPLATES.map((st) => st.name),
]);

/** Which of the kit's folders a template of this name belongs in. */
export function folderForTemplate(name: string): string {
  if (CA_CRAFTING_TEMPLATE_NAMES.has(name)) return CA_CRAFTING_FOLDER;
  if (name === "CA Wound") return CA_WOUNDS_FOLDER;
  return CA_KIT_FOLDER;
}

/** Is this one of the kit's own folders, wherever a template sits within it? */
export const isKitFolder = (folder: string | null | undefined): boolean =>
  folder === CA_KIT_FOLDER || folder === CA_CRAFTING_FOLDER || folder === CA_WOUNDS_FOLDER;
