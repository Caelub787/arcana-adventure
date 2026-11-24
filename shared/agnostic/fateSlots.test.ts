/**
 * Which fate slots are lit.
 *
 * It used to be a count, filled left to right, so the third could not be lit
 * without the first two. It is a list now — any of them, in any order — and
 * campaigns that stored the old count still have to read correctly.
 */
import { describe, it, expect } from "vitest";
import { fateSlotsOf, TABLE_FATE_SLOTS } from "./types";

const read = (fate: unknown) => fateSlotsOf({ table: { fate } } as any);

describe("fateSlotsOf", () => {
  it("reads a list of lit slots", () => {
    expect(read([false, false, true])).toEqual([false, false, true]);
    expect(read([true, false, true])).toEqual([true, false, true]);
  });

  it("reads a campaign that stored the old count", () => {
    expect(read(0)).toEqual([false, false, false]);
    expect(read(2)).toEqual([true, true, false]);
    expect(read(TABLE_FATE_SLOTS)).toEqual([true, true, true]);
  });

  it("is all out when there is nothing stored", () => {
    expect(read(undefined)).toEqual([false, false, false]);
    expect(fateSlotsOf(undefined)).toEqual([false, false, false]);
    expect(fateSlotsOf(null)).toEqual([false, false, false]);
    expect(fateSlotsOf({} as any)).toEqual([false, false, false]);
  });

  it("always answers for exactly the slots there are", () => {
    expect(read([true]).length).toBe(TABLE_FATE_SLOTS);
    expect(read([true, true, true, true, true]).length).toBe(TABLE_FATE_SLOTS);
    expect(read(99)).toEqual([true, true, true]);
    expect(read(-5)).toEqual([false, false, false]);
  });

  it("is not fooled by rubbish", () => {
    expect(read("two")).toEqual([false, false, false]);
    expect(read({ 0: true })).toEqual([false, false, false]);
    expect(read([1, 0, "yes"])).toEqual([true, false, true]);
  });
});
