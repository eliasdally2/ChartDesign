/** Same text, ignoring line breaks and runs of spaces. */
export const sameText = (t: string) => t.replace(/\s+/g, ' ').trim();

/** A list line split into its bullet or number (kept as typed) and its item. */
export const LIST_LINE = /^(\s*(?:[-*+•▪◦‣·–—]|\d{1,3}[.)])\s+)?(.*)$/;
