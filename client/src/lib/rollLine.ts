/**
 * A roll line pulled apart for the log: what was rolled, and the working
 * behind it. The total is parsed separately.
 *
 * Rolls reach the chat as text, in more than one shape. The dice roller
 * writes one line, "<name>: <working> = <total>"; C.A.'s own rolls run to a
 * second line with the attribute on it. Taking the name off the front and
 * the total off the end leaves the working, whichever shape it was.
 *
 * If there is nothing recognisable to take off, the whole line is the
 * working — better to show the line than an empty panel.
 */
export function splitRollLine(text: string): { name: string; working: string } {
  const line = String(text ?? "");
  const colon = line.indexOf(":");
  const firstBreak = line.indexOf("\n");
  // Only a colon on the first line names the roll; one further down belongs
  // to the working.
  const nameEnd = colon >= 0 && (firstBreak < 0 || colon < firstBreak) ? colon : -1;
  const name = nameEnd > 0 ? line.slice(0, nameEnd).trim() : "";
  let working = (nameEnd > 0 ? line.slice(nameEnd + 1) : line).trim();
  working = working.replace(/=\s*-?\d+\s*$/, "").replace(/[\s·—-]+$/, "").trim();
  return { name, working: working || line.trim() };
}
