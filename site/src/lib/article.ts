// Text helpers for blog articles.

export interface TextPart { text: string; href?: string; external?: boolean }

// Splits article text into plain parts and links. An editor writes a link as [words](address), where the address is a page
// on this site ("/gallery/", "#quote") or a full https address. Anything else stays as the text it is.
export const textParts = (text: string): TextPart[] => {
  const parts: TextPart[] = [];
  let end = 0;
  for (const match of text.matchAll(/\[([^[\]]+)\]\((https?:\/\/[^\s()]+|\/(?![/\\])[^\s()]*|#[^\s()]+)\)/g)) {
    if (match.index > end) parts.push({ text: text.slice(end, match.index) });
    parts.push({ text: match[1], href: match[2], external: /^https?:/.test(match[2]) });
    end = match.index + match[0].length;
  }
  if (end < text.length) parts.push({ text: text.slice(end) });
  return parts;
};

// Whole minutes at 200 words a minute, rounded up. The address of a link is not read, so it does not count.
export const readingMinutes = (texts: string[]) => {
  const words = texts.flatMap((text) => textParts(text).map((part) => part.text).join('').split(/\s+/).filter(Boolean)).length;
  return Math.max(1, Math.ceil(words / 200));
};

// A real day, written "2026-12-30" or in the longer form with a time that the editor saves.
const isDay = (date?: string): date is string => {
  if (!date) return false;
  const time = new Date(date);
  return /^\d{4}-\d{2}-\d{2}(T\S+)?$/.test(date) && !Number.isNaN(time.getTime())
    && new Date(`${date.slice(0, 10)}T00:00:00Z`).toISOString().startsWith(date.slice(0, 10));
};

// A post is updated on or after the day it was published. Only the days are compared, because the two forms can be mixed.
export const isUpdateDay = (updated?: string, published?: string) =>
  isDay(published) && isDay(updated) && updated.slice(0, 10) >= published.slice(0, 10);

// "2026-12-30" (or the longer form the editor saves) as "December 30, 2026".
export const longDate = (date: string) => new Date(`${date.slice(0, 10)}T00:00:00Z`).toLocaleDateString('en-US', { dateStyle: 'long', timeZone: 'UTC' });
