/**
 * The front door the captions were being turned away at.
 *
 * Everything upstream was working. The computer opened all eight
 * pictures, described all eight, and posted them back. The server then
 * put that answer through the parser written for conversations — the
 * one that looks for a reply, sheets to make, sheets to change, rolls to
 * tune — found none of those words in it, decided it was not an answer
 * at all, and failed the job.
 *
 * So no caption has ever got past the front door, on any version. Every
 * fix before this one was upstream of a closed gate: the file naming,
 * the tools, the turns, the fetching, all of it correct and all of it
 * pointless, because the answer was thrown away on arrival.
 *
 * It only became visible when failures started reporting their real
 * reason instead of "your computer said nothing about the pictures".
 */
import { describe, it, expect } from "vitest";
import { readAnswer } from "../itemSmithPc";

const captions = [
  { id: "1aBcD", caption: "a ballista, wooden siege crossbow" },
  { id: "2eFgH", caption: "a glass vial of red liquid" },
];

describe("an answer that is nothing but captions", () => {
  it("gets through", () => {
    expect(readAnswer({ captions })).not.toBeNull();
  });

  it("arrives with the captions still on it", () => {
    const got = readAnswer({ captions });
    expect(got?.captions).toHaveLength(2);
    expect(got?.captions?.[0]).toEqual(captions[0]);
  });

  it("works when it comes as text, the way the computer sends it", () => {
    const got = readAnswer(JSON.stringify({ captions }));
    expect(got?.captions).toHaveLength(2);
  });

  it("drops the half-made ones without dropping the rest", () => {
    const got = readAnswer({ captions: [...captions, { id: "", caption: "x" }, { caption: "no id" }, { id: "3" }] });
    expect(got?.captions).toHaveLength(2);
  });
});

describe("what is still not an answer", () => {
  it("an empty list of captions, with nothing else in it", () => {
    expect(readAnswer({ captions: [] })).toBeNull();
  });

  it("an object with nothing the server knows about", () => {
    expect(readAnswer({ something: "else" })).toBeNull();
  });

  it("and nothing at all", () => {
    expect(readAnswer(null)).toBeNull();
    expect(readAnswer("not json")).toBeNull();
  });
});

describe("conversations, which must not have changed", () => {
  it("still come through", () => {
    const got = readAnswer({ reply: "made you a sword", make: [] });
    expect(got?.reply).toBe("made you a sword");
    expect(got?.captions ?? []).toHaveLength(0);
  });

  it("and still carry what they are making", () => {
    const got = readAnswer({ reply: "", make: [{ template: "CA Weapon", name: "Sword", type: "item" }] });
    expect(got?.make).toHaveLength(1);
  });
});

/**
 * The whole way round, through the real queue.
 *
 * Each piece of this was tested on its own and the join between two of
 * them was where it all fell over, so this walks the actual path: ask
 * for captions, take the job the way the computer does, hand back what
 * the computer hands back, and see the captions come out the other end.
 */
describe("a picture job, start to finish", () => {
  it("comes back as captions, not as a failure", async () => {
    const { look, claimWaiting, finish, readAnswer: parse } = await import("../itemSmithPc");

    const asking = look([
      { id: "1aBcD", kind: "png", data: "AAAA", name: "a.png", folder: "art" },
      { id: "2eFgH", kind: "png", data: "AAAA", name: "b.png", folder: "art" },
    ] as any, 5_000);

    const job = await claimWaiting(2_000);
    expect(job).toBeTruthy();
    expect(job!.pictures).toHaveLength(2);

    // Exactly what the program posts: the body of its answer, as text,
    // through the same parser the route uses.
    const sent = parse(JSON.stringify({ captions }));
    expect(sent).not.toBeNull();
    expect(finish(job!.id, sent!)).toBe(true);

    const got = await asking;
    expect(got.get("1aBcD")).toContain("ballista");
    expect(got.get("2eFgH")).toContain("vial");
  });
});
