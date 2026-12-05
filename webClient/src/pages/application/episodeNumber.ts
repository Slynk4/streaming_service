/** Episode number written in a file name (same rules as the backend's extractEpisodeNumber). */
export const extractEpNum = (name: string): number => {
  let m: RegExpMatchArray | null;
  if ((m = name.match(/s\d+e(\d+)/i))) return parseInt(m[1]);
  if ((m = name.match(/(?:ep?isode?[_\-\s]?)(\d+)/i))) return parseInt(m[1]);
  if ((m = name.match(/^(\d+)[^0-9]/))) return parseInt(m[1]);
  if ((m = name.match(/(\d+)/))) return parseInt(m[1]);
  return Infinity;
};

/**
 * Display numbers for a sorted episode list: the number from each file name (ep_17.mp4 -> 17).
 * Falls back to the list position (1-based) for every episode when any name has no number
 * or two names give the same number, so labels stay unique.
 */
export const episodeLabels = (filenames: string[]): number[] => {
  const nums = filenames.map(extractEpNum);
  const ok = nums.every((n) => Number.isFinite(n)) && new Set(nums).size === nums.length;
  return ok ? nums : filenames.map((_, i) => i + 1);
};
