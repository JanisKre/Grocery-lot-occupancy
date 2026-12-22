/**
 * The marks of a chain-quarter, the same in every chart: a filled dot with
 * the minimum number of pairs, a hollow one below it, a diamond for the
 * held-out period.
 */
export function QuarterMark({
  x,
  y,
  thin = false,
  heldOut = false,
  active = false,
  muted = false,
  size = 4.5,
  color = "var(--chart-1)",
}: Readonly<{
  x: number;
  y: number;
  thin?: boolean;
  heldOut?: boolean;
  active?: boolean;
  /** Context, not the subject: another chain than the chosen one. */
  muted?: boolean;
  /** Radius. */
  size?: number;
  color?: string;
}>): React.JSX.Element {
  const paint = muted ? "var(--muted-foreground)" : color;
  const style = {
    fill: thin ? "var(--card)" : paint,
    stroke: thin ? paint : "var(--card)",
    strokeWidth: 2,
    opacity: muted ? 0.45 : 1,
  };
  const r = active ? size + 2 : size;
  return (
    <>
      {active && (
        <circle cx={x} cy={y} r={r + 3.5} fill={paint} opacity={0.2} />
      )}
      {heldOut ? (
        <path
          d={`M${x} ${y - r - 1.5}L${x + r + 1.5} ${y}L${x} ${y + r + 1.5}L${x - r - 1.5} ${y}Z`}
          {...style}
        />
      ) : (
        <circle cx={x} cy={y} r={r} {...style} />
      )}
    </>
  );
}

/** A horizontal grid line with its tick label left of the plot. */
export function YTick({
  y,
  left,
  right,
  label,
  strong = false,
}: Readonly<{
  y: number;
  left: number;
  right: number;
  label: string;
  /** The zero line. */
  strong?: boolean;
}>): React.JSX.Element {
  return (
    <>
      <line
        x1={left}
        x2={right}
        y1={y}
        y2={y}
        stroke="var(--foreground)"
        strokeOpacity={strong ? 0.45 : 0.1}
      />
      <text
        x={left - 8}
        y={y}
        dy="0.32em"
        textAnchor="end"
        className="fill-muted-foreground tabular"
      >
        {label}
      </text>
    </>
  );
}
