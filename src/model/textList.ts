/** Same text, ignoring line breaks and runs of spaces. */
export const sameText = (t: string) => t.replace(/\s+/g, ' ').trim();
