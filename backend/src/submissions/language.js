/** True when a document contains a substantial amount of Tibetan-script text (including Dzongkha). */
export function containsDzongkha(text) {
  const value = String(text || '');
  const letters = [...value.matchAll(/\p{L}/gu)].length;
  const tibetanLetters = [...value].filter((char) => /\p{Script=Tibetan}/u.test(char) && /\p{L}/u.test(char)).length;
  return tibetanLetters >= 8 && tibetanLetters / Math.max(letters, 1) >= 0.15;
}
