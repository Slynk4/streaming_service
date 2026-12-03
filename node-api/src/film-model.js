/** "A, B" -> ['A','B'] (null/empty -> []) */
export function parseGenreList(genere) {
  if (genere == null) return [];
  return String(genere).split(',').map((g) => g.trim()).filter((g) => g !== '');
}
