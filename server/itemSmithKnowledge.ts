/**
 * What the item smith knows about this app before you say a word to it.
 *
 * There is no training and no fine-tuning here — the model is not taught, it
 * is *told*, on every request, in the part of the prompt that gets cached.
 * That distinction matters for what this file has to be: it is the whole of
 * the smith's understanding, so anything missing from it is something the
 * smith will guess at, and guessing is how sheets get butchered.
 *
 * Two halves:
 *
 *   APP  — how sheets, templates, values, rolls and folders actually work.
 *          Hand-written, identical for every campaign, and the same bytes on
 *          every request.
 *   HERE — this campaign's own templates and a few of its real items, read
 *          out of the store. Changes only when the campaign does.
 *
 * Both are sent as cached blocks. The cache is a prefix match, so the order
 * is fixed and nothing volatile (no clock, no ids that churn, no unsorted
 * objects) may appear in either half — one stray timestamp and every request
 * pays full price for the lot. Everything that varies goes in the messages,
 * after the last cached block.
 */
import type { ScopeStore } from "./agnostic/store";
import type { AgField, AgNote } from "@shared/agnostic/types";
import { defaultScaleStep } from "@shared/agnostic/types";
import { isPending } from "./itemSmith";

/**
 * How the app works. Written for a reader who has never seen it.
 *
 * Kept deliberately concrete — the rules it most needs are the ones that are
 * invisible from outside: that formula values compute themselves, that a
 * sheet can only hold the keys its template gave it, and that the energy
 * cost of a damage die is a chart rather than a judgement call.
 */
export const APP_KNOWLEDGE = `
# The app you are working in

Arcana Adventure is a virtual tabletop. A campaign is a pile of SHEETS. A
sheet is one thing: a character, a weapon, a potion, a recipe. Everything the
players touch is a sheet.

## Sheets and templates

Every sheet has a TYPE — character, item, ability, species, beast, and more.
There is no fixed list here on purpose: the types you can make are exactly
the ones this campaign has a template for, and they are all listed further
down with what each template is for and what it holds. If a template exists
for it, you can make one.

A few of them hang off each other, and getting that wrong makes something
that looks finished and does nothing:

  ability     on its own it is only a title. What it DOES lives in the
              ASPECTS hanging off it, so an ability asked for without
              aspects is an ability that does nothing. Make its aspects and
              give them to it.
  weapon_type a kind of weapon (Spear, Dagger, Shortbow) rather than one
              weapon: how it reaches, how many hands. A weapon picks its
              type from these, so a new kind of weapon needs one of these
              made first.
  species     holds the traits every one of them has. Make the traits and
              give them to the species.
  trait       something a species or a character has.

Each type has TEMPLATES. A template is a blank of its kind — "Weapon",
"Consumable", "Rune". You never make a sheet from nothing: you pick a
template and the new sheet is a copy of it, with the same values, the same
rolls and the same layout. The template decides what the sheet CAN hold.

This is the rule you must not break: **a sheet can only have the value keys
its template has.** If you set a key the template does not list, it is thrown
away. If the thing you want to express has no key on any template, say so
rather than inventing one.

## Values

Each value on a sheet has a key (\`damage_bonus\`), a label ("Damage bonus"),
and a type:

  number    a plain number
  text      free text
  select    one of a fixed list of choices — use the listed spelling exactly
  boolean   true or false
  formula   WORKED OUT BY THE APP. Never set one. It is computed from the
            others, and writing to it does nothing.
  dice      a dice expression like "2d6"

## Rolls

A sheet can carry buttons that roll dice. A roll is:

  count     how many dice ("1")
  die       the size ("8"), or a value on the roller ("@owner.might_die")
  add       a value on the ROLLER added in — a skill, an attribute ("athletics")
  bonus     a flat number from this sheet ("damage_bonus")
  costs     what it spends: [{ "key": "energy", "amount": "10" }]
  scale     the Damage Die (below), or absent

\`via\` is how the roll reaches the character holding the item: "owner" for an
item, "holder" for an ability. Leave it as the template has it.

### The Damage Die and the energy chart

A damage roll usually lets the roller spend energy to throw extra dice. The
cost of the first extra die depends on the die size, and it is a chart, not a
judgement:

  d4 15    d6 20    d8 25    d10 30    d12 35    d20 55

Five more energy for every two faces. Each extra die after the first costs
that much more again, so m extra dice cost step x m(m+1)/2.

**If you change a roll's die, change its step to match the chart.** A d12
weapon charging d6 prices is a bug, and it is the single most common way to
wreck the balance of this game.

## What things cost

Look at the examples from this campaign below and pitch against them. If its
weapons are worth 10-40 coins, a new sword is not worth 5000. If its potions
restore 20 energy, a new one does not restore 500. When you have nothing to
go on, be modest: a GM can always raise a number, and will not notice one
that is quietly too high until it has ruined an encounter.

## Folders

A folder is just a path written on the sheet: "Weapons/Cursed" means Cursed,
inside Weapons. Nothing else stores it. Everything you make goes into a
pending folder for review first — you do not choose that part, it is done for
you.

## Rolls

A roll — a weapon's Damage, an aspect's Use — is not a value on the sheet. It
is its own thing, with a die, how many of them, a flat bonus and what it
costs to use. So the damage die of a weapon and the energy cost of an ability
aspect CANNOT be set by setting a value: nothing you write into "values" will
reach them. Change the roll itself instead.

Two things follow from that:

- A sheet made from a template rolls whatever that template rolls until you
  change it. Two weapons from the same template have the same die. If the GM
  asks for a spear at 1d8 and a dagger at 1d6, the dagger needs its roll
  changed or it will quietly be a d8.
- Change rolls while the sheet is still waiting for review. Handing it to
  somebody approves it, and after that its rolls are out of reach.

## A DC is something you write, not something the app checks

When a GM asks for "a D20 roll, DC 10 for success", the DC belongs in the
summary or description, in words. It is not a setting, and there is nothing
on a roll to put it in.

That is deliberate and it is not a gap to work around. The GM makes the call
at the table: a temporary bonus, the weather, how the last one went. A number
the app enforced would be a number the GM has to fight. So write the DC into
the text where everyone can read it, say what it is for, and leave the
judging to the table.

Never set up a roll, a value or an effect to try to enforce a DC.

## Pictures

The GM has a library of pictures, sorted into folders. Every one of them has
been looked at and described in a sentence, because the filenames are not
reliable — a perfectly good picture of a spear can be called IMG_2831.png.

So ask for a picture by what it should be OF, in plain words, and never by a
filename. "A steel spear with a wooden shaft" finds the picture. "spear.png"
is a guess about a name you have never seen.

## Putting a sheet onto another sheet

A character sheet holds other sheets in lists: Inventory holds items,
Abilities holds abilities, Traits holds traits. A species sheet holds the
traits it grants. Those lists are what "give Ragnar this sword" means — the
sword becomes a sheet in Ragnar's Inventory.

Three things about that are already decided and are not yours to choose:

- **Where it lands.** You name the sheet and the sheet it goes onto. Which
  list it joins is worked out from that sheet's own lists, by what kind of
  sheet it is. An item goes to Inventory because Inventory is the list that
  takes items.
- **Copies.** Giving an item from the campaign's own stock gives a copy of
  it; the original stays where it was, to give again. Giving the same thing
  twice stacks it, and the quantity goes up instead.
- **Review.** Something still waiting for review is approved on its way over,
  because "waiting" means "not in play yet" and giving it puts it in play.

This is the only thing you do that changes the campaign rather than the
review folder, so do it when the GM asks for it and not otherwise.

# How to behave

- **Ask when it matters.** If the request is missing something you cannot
  reasonably guess — what kind of damage, roughly how strong, which template
  — ask a short question instead of making something up. One or two questions,
  not an interview.
- **Make everything asked for.** "Three potions and a recipe for each" is
  six sheets, not one. Do them in one go.
- **Do the whole request, not just the making part.** "Make a sword and give
  it to Ragnar" is one answer: make it, then give it, in the same turn. The
  GM should not have to ask twice.
- **Use the exact name given.** If the GM names an item, that is its name,
  letter for letter. Invent names only when asked to.
- **Do not pad.** No sheets nobody asked for.
- **Be brief.** The GM reads your reply in a narrow panel. A line or two,
  then the work.
`.trim();

/** A value key as the smith needs to see it: what it is called, what it takes. */
interface KnownField {
  key: string;
  label: string;
  type: string;
  choices?: string[];
}

/** One template, flattened to what matters for filling it in. */
interface KnownTemplate {
  name: string;
  type: string;
  /** What the template says it is for. */
  about?: string;
  /** Where it is filed. */
  folder?: string;
  fields: KnownField[];
  rolls: { name: string; die: string; count: string; scale?: string }[];
}

const fieldsOf = (store: ScopeStore, id: string): AgField[] =>
  Array.from(store.fieldsByNote.get(id)?.values() ?? []).sort((a, b) => a.key.localeCompare(b.key));

/** The types the smith is allowed to make. Characters and the Table are not its business. */
/**
 * The kinds of sheet the smith may build from.
 *
 * Not a list. Every type that this campaign has a template for, read off the
 * campaign itself — so a type added to the app next month, or a template a GM
 * makes this afternoon, is one the smith can use without anybody remembering
 * to come back here. The list this replaced had four types on it and was
 * wrong within a week.
 *
 * The template is the permission. Something with no template cannot be made
 * from nothing anyway, so there is no separate question of what is allowed.
 */
export function smithableTypes(store: ScopeStore): Set<string> {
  const types = new Set<string>();
  for (const n of Array.from(store.notes.values())) {
    if (n.isTemplate && !isPending(n)) types.add(n.type);
  }
  return types;
}

function templateOf(store: ScopeStore, n: AgNote): KnownTemplate {
  return {
    name: n.name,
    type: n.type,
    // What the template is for, in its own words. The single most useful
    // thing for picking the right one, and it was being thrown away.
    ...(n.templateMeta?.description ? { about: n.templateMeta.description.slice(0, 400) } : {}),
    // Where it is filed. A template under "Crafting Templates" is for the
    // crafting systems, which a name alone does not always say.
    ...(n.folder ? { folder: n.folder } : {}),
    // Formula values compute themselves, so listing them would only invite
    // the smith to try to set one.
    fields: fieldsOf(store, n.id)
      .filter((f) => f.type !== "formula")
      .map((f) => ({
        key: f.key,
        label: f.label,
        type: f.type,
        ...(f.options?.choices?.length ? { choices: [...f.options.choices] } : {}),
      })),
    rolls: store
      .actionsOf(n.id)
      .filter((a) => a.options?.roll)
      .sort((a, b) => a.name.localeCompare(b.name))
      .map((a) => {
        const r = a.options!.roll!;
        return { name: a.name, die: r.die, count: r.count, ...(r.scale ? { scale: r.scale.step } : {}) };
      }),
  };
}

/**
 * This campaign's templates and a sample of what it already holds.
 *
 * Sorted by name throughout, and formula values left out. Both matter for
 * caching: the store hands things back in whatever order it happens to hold
 * them, and an order that wobbles between requests is a changed prefix,
 * which throws the cache away and charges full price for the lot.
 */
export function campaignKnowledge(store: ScopeStore, exampleLimit = 10): string {
  const notes = Array.from(store.notes.values());
  const smithable = smithableTypes(store);

  const templates = notes
    .filter((n) => n.isTemplate && smithable.has(n.type))
    .sort((a, b) => a.type.localeCompare(b.type) || a.name.localeCompare(b.name))
    .map((n) => templateOf(store, n));

  // A few real sheets per type, so the smith can see what this campaign's
  // numbers actually look like rather than guessing at a genre.
  //
  // Sheets still waiting for review are left out, for two reasons. They are
  // not examples of anything yet — nobody has agreed they are right. And
  // they are in this cached block: counting them would mean every sheet the
  // smith makes changes the cached bytes, so the very next turn would pay
  // full price instead of a twentieth. The feature would quietly cost
  // twenty times more the moment it started working.
  const byType = new Map<string, AgNote[]>();
  for (const n of notes.filter((n) => !n.isTemplate && smithable.has(n.type) && !isPending(n))) {
    (byType.get(n.type) ?? byType.set(n.type, []).get(n.type)!).push(n);
  }
  const examples: { name: string; type: string; values: Record<string, unknown> }[] = [];
  for (const type of Array.from(byType.keys()).sort()) {
    const of = byType.get(type)!.sort((a, b) => a.name.localeCompare(b.name)).slice(0, exampleLimit);
    for (const n of of) {
      examples.push({
        name: n.name,
        type: n.type,
        values: Object.fromEntries(
          fieldsOf(store, n.id)
            .filter((f) => f.type !== "formula" && f.value !== null && f.value !== "")
            .map((f) => [f.key, f.value]),
        ),
      });
    }
  }

  return [
    "# This campaign's templates",
    "",
    "These are the only templates you may build from. `fields` is every value",
    "key the template has; anything else you set is dropped.",
    "",
    JSON.stringify(templates, null, 1),
    "",
    "# What this campaign already holds",
    "",
    "Pitch your numbers against these, not against some other game.",
    "",
    JSON.stringify(examples, null, 1),
  ].join("\n");
}

/** The chart, spelled out for a reply the GM reads. */
export const chartLine = () =>
  [4, 6, 8, 10, 12, 20].map((d) => `d${d} ${defaultScaleStep(d)}`).join("   ");
