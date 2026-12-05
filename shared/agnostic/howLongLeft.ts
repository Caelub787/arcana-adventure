/**
 * How much longer, said the way somebody would say it.
 *
 * Shared because the server works the number out and the panel prints
 * it, and two copies of a rounding rule is two answers to the same
 * question on the same screen.
 *
 * Deliberately vague at the top end. "4 hours 12 minutes" on a number that
 * swings with how busy the computer is reads as a promise, and it is not
 * one. Round numbers and "about" are honest about what this is.
 */
export function etaWords(ms: number | null): string {
  if (ms === null || !isFinite(ms) || ms <= 0) return "";
  const mins = ms / 60_000;
  if (mins < 1) return "under a minute";
  if (mins < 60) return `about ${Math.round(mins)} minute${Math.round(mins) === 1 ? "" : "s"}`;
  const hours = mins / 60;
  if (hours < 1.5) return "about an hour";
  if (hours < 36) return `about ${Math.round(hours)} hours`;
  const days = hours / 24;
  return `about ${Math.round(days)} day${Math.round(days) === 1 ? "" : "s"}`;
}
