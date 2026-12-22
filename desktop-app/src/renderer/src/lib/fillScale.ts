/**
 * The colour of a lot's fill: one hue in four steps (`--fill-1` to
 * `--fill-4` in theme.css), a fuller lot standing out more from the page:
 * darker on the light theme, lighter on the dark one. The figure stands beside or in
 * the tooltip of every mark, so colour is never the only cue.
 */
export const FILL_STEPS = [
  { from: 0, color: "var(--fill-1)" },
  { from: 25, color: "var(--fill-2)" },
  { from: 50, color: "var(--fill-3)" },
  { from: 75, color: "var(--fill-4)" },
] as const;

/**
 * Colour for a fill in percent; null without one (a hollow mark). The class
 * follows the whole percent the figure beside it shows, or two marks of
 * "50%" would differ in colour.
 */
export function fillColor(fill: number | null | undefined): string | null {
  if (fill == null) return null;
  const shown = Math.round(fill);
  return (
    FILL_STEPS.findLast((step) => shown >= step.from)?.color ?? "var(--fill-1)"
  );
}
