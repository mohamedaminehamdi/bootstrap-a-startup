// Honesty rules for words (spec §8, KB §3). Owner: architect. Used twice:
//   - tests/guards.test.ts lints every UI string in src/app, src/components, src/config, templates/, pages-site/src.
//   - the engine checks model prose at run time; a hit is flagged and re-asked once.
// "first" and "only" are banned as claims ("the first tool"), not as plain words ("first impressions").
// A UI line that must quote a banned word (e.g. "we never say validated") carries the comment `copy-lint-ok`.
export const BANNED_COPY: { re: RegExp; why: string }[] = [
  { re: /\bvalidat(e|ed|es|ing|ion|or)s?\b/i, why: 'Never "validated": a simulation cannot validate demand.' },
  { re: /\bprove[ns]?\b|\bproof of demand\b/i, why: 'Never "proven".' },
  { re: /\baccura(te|tely|cy)\b/i, why: 'Never "accurate".' },
  { re: /\bwill (buy|pay|sign up|convert)\b/i, why: 'Never "will buy": say what simulated people said, with a range.' },
  { re: /\b(the|our|world'?s|is the)\s+(first|only)\b|\bfirst[- ]ever\b|\bthe world'?s\b/i, why: 'Never "first" or "only" as a claim; use the dated line.' },
  { re: /\bguarantee[ds]?\b|\bproduct[- ]market fit score\b|\bPMF score\b/i, why: 'No guarantees and no fit score from simulated people.' },
];

export function findBannedCopy(text: string): { match: string; why: string }[] {
  const hits: { match: string; why: string }[] = [];
  for (const { re, why } of BANNED_COPY) {
    const m = text.match(re);
    if (m) hits.push({ match: m[0], why });
  }
  return hits;
}
