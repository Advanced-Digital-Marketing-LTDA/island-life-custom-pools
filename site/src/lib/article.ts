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

// A post's last-updated day has to be a real day, on or after the day it was published. Only the days count: the editor saves
// a longer form with a time, and a hand-written file may not.
export const isUpdateDay = (updated: string | undefined, published = '') => {
  const day = (updated ?? '').slice(0, 10);
  const time = new Date(`${day}T00:00:00Z`).getTime();
  return !Number.isNaN(time) && new Date(time).toISOString().slice(0, 10) === day && day >= published.slice(0, 10);
};

// "2026-12-30" (or the longer form the editor saves) as "December 30, 2026".
export const longDate = (date: string) => new Date(`${date.slice(0, 10)}T00:00:00Z`).toLocaleDateString('en-US', { dateStyle: 'long', timeZone: 'UTC' });
