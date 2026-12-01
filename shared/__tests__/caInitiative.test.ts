/**
 * Which attribute initiative adds.
 *
 * Finesse is the rule; a trait can move it, the same way one moves which
 * saving throw the DC comes from. The formula is the whole of that rule, so
 * it is evaluated here for real rather than eyeballed — a wrong index would
 * quietly give every character somebody else's initiative.
 */
import { describe, it, expect } from "vitest";
import { parseFormula, evaluate } from "../agnostic/formula";
import { INIT_ATTR_FORMULA, INIT_ATTR_PICK, INIT_ATTR_CHOICES, INIT_ATTR_NONE, CA_ATTRS } from "../agnostic/caSkills";

const run = (src: string, vals: Record<string, number | string>) =>
  evaluate(parseFormula(src), {
    ref: (path) => {
      const k = path[path.length - 1];
      if (!(k in vals)) throw new Error(`unknown ${k}`);
      return vals[k] as any;
    },
  }).value;

const attrs = { might: 3, finesse: 1, constitution: 2, will: -1, anemos: 0, intelligence: -2 };

describe("what initiative adds", () => {
  it("is Finesse when nothing has moved it", () => {
    expect(run(INIT_ATTR_FORMULA, { ...attrs, init_attr_n: 0 })).toBe(attrs.finesse);
  });

  it("is each attribute in turn, in the order the choices list them", () => {
    CA_ATTRS.forEach((a, i) => {
      expect(run(INIT_ATTR_FORMULA, { ...attrs, init_attr_n: i + 1 })).toBe((attrs as any)[a.key]);
    });
  });

  it("does not fall off either end for a number nobody meant", () => {
    expect(run(INIT_ATTR_FORMULA, { ...attrs, init_attr_n: 99 })).toBe(attrs.intelligence);
    expect(run(INIT_ATTR_FORMULA, { ...attrs, init_attr_n: -5 })).toBe(attrs.finesse);
  });
});

describe("the trait's dropdown", () => {
  it("offers leaving it alone, and then every attribute", () => {
    expect(INIT_ATTR_CHOICES[0]).toBe(INIT_ATTR_NONE);
    expect(INIT_ATTR_CHOICES.slice(1)).toEqual(CA_ATTRS.map((a) => a.name));
  });

  it("turns each choice into the number the character reads", () => {
    expect(run(INIT_ATTR_PICK, { init_attr: INIT_ATTR_NONE })).toBe(0);
    CA_ATTRS.forEach((a, i) => {
      expect(run(INIT_ATTR_PICK, { init_attr: a.name })).toBe(i + 1);
    });
  });

  it("joins up: picking an attribute on a trait makes initiative add that one", () => {
    // The two halves are written apart and have to agree. This is the only
    // test that would catch them drifting by one.
    for (const a of CA_ATTRS) {
      const n = run(INIT_ATTR_PICK, { init_attr: a.name }) as number;
      expect(run(INIT_ATTR_FORMULA, { ...attrs, init_attr_n: n })).toBe((attrs as any)[a.key]);
    }
  });
});
