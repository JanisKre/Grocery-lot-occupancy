/**
 * How many stores of each chain a draw takes when more match than there is
 * room for: the same number of every chain, up to its size. A chain that has
 * fewer leaves its room to the others; what cannot be divided evenly goes to
 * the largest chains, one each. A share in proportion would leave a small
 * chain below the 30 pairs a quarter needs. The add dialog shows the same
 * numbers before anything is added.
 */
export function drawSizes(wanted: readonly number[], room: number): number[] {
  const sizes = wanted.map(() => 0);
  let left = room;
  let open = wanted
    .flatMap((n, i) => (n > 0 ? [i] : []))
    .sort((a, b) => wanted[b] - wanted[a] || a - b);
  while (left > 0 && open.length > 0) {
    // At least 1: the last ones go to the first chains in the order above.
    const each = Math.max(1, Math.floor(left / open.length));
    for (const i of open) {
      const more = Math.min(each, wanted[i] - sizes[i], left);
      sizes[i] += more;
      left -= more;
    }
    open = open.filter((i) => sizes[i] < wanted[i]);
  }
  return sizes;
}
