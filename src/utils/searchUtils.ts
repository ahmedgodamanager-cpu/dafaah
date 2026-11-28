/**
 * Shared Arabic-aware, case-insensitive search helpers.
 * Normalizes Arabic character variants (أ/إ/آ -> ا, ى -> ي, ة -> ه, ؤ -> و, ئ -> ي),
 * strips Arabic diacritics (tashkeel) and tatweel, converts Arabic-Indic digits (٠-٩)
 * to Western digits (0-9), and lowercases Latin text.
 */

const ARABIC_DIACRITICS_REGEX = /[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED\u0640]/g;
const ARABIC_INDIC_DIGITS = '٠١٢٣٤٥٦٧٨٩';

export function normalizeArabicSearch(input?: string | number | null): string {
  if (input === null || input === undefined) return '';
  const str = String(input)
    .trim()
    .toLowerCase()
    .replace(ARABIC_DIACRITICS_REGEX, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/ؤ/g, 'و')
    .replace(/ئ/g, 'ي')
    .replace(/[٠-٩]/g, (d) => String(ARABIC_INDIC_DIGITS.indexOf(d)))
    .replace(/\s+/g, ' ');
  return str;
}

/**
 * Returns true if the normalized query matches any of the provided searchable fields.
 * Supports multi-word queries where every word must appear in at least one field.
 */
type SearchableValue = string | number | null | undefined;

export function matchesArabicQuery(
  query: string | undefined | null,
  ...fields: Array<SearchableValue | SearchableValue[]>
): boolean {
  const normalizedQuery = normalizeArabicSearch(query);
  if (!normalizedQuery) return true;

  const flatFields: SearchableValue[] = [];
  for (const entry of fields) {
    if (Array.isArray(entry)) {
      flatFields.push(...entry);
    } else {
      flatFields.push(entry);
    }
  }

  const combined = flatFields
    .filter((f) => f !== null && f !== undefined && String(f).trim() !== '')
    .map((f) => normalizeArabicSearch(f))
    .join(' ');

  if (!combined) return false;

  const tokens = normalizedQuery.split(' ').filter(Boolean);
  return tokens.every((token) => combined.includes(token));
}
