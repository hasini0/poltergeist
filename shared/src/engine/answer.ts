/**
 * Normalizes a puzzle answer: NFKC; unify curly/straight quotes; remove apostrophes
 * and hyphens (incl. Unicode dashes); trim; collapse whitespace; lower-case.
 * Diacritics are kept. Idempotent.
 */
export function normalizeAnswer(s: string): string {
  return s
    .normalize("NFKC")
    .replace(/[\u2018\u2019\u201A\u201B\u2032]/g, "'")
    .replace(/[\u201C\u201D\u201E\u201F\u2033]/g, '"')
    .replace(/['\-\u2010\u2011\u2012\u2013\u2014\u2015\u2212\uFE58\uFE63\uFF0D]/g, "")
    .trim()
    .replace(/\s+/gu, " ")
    .toLowerCase();
}
