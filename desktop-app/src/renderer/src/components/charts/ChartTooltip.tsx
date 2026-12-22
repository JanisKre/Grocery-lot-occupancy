/** The box beside the pointed-at mark: a heading and label/value rows. */
export function ChartTooltip({
  x,
  top = 8,
  width,
  title,
  rows,
  hint,
}: Readonly<{
  /** Position of the mark in the chart; the box takes the freer side. */
  x: number;
  top?: number;
  /** Width of the chart. */
  width: number;
  title: string;
  rows: ReadonlyArray<{ label: string; value: string }>;
  hint?: string;
}>): React.JSX.Element {
  const leftSide = x > width / 2;
  return (
    <div
      className="pointer-events-none absolute z-10 w-72 rounded-md border bg-popover px-3 py-2 text-xs text-popover-foreground shadow-md"
      style={leftSide ? { right: width - x + 14, top } : { left: x + 14, top }}
    >
      <p className="mb-1 font-medium">{title}</p>
      <dl className="grid grid-cols-2 gap-x-3 gap-y-0.5">
        {rows.map((row) => (
          <div key={row.label} className="contents">
            <dt className="text-muted-foreground">{row.label}</dt>
            <dd className="tabular text-right font-medium">{row.value}</dd>
          </div>
        ))}
      </dl>
      {hint && <p className="mt-1.5 text-muted-foreground">{hint}</p>}
    </div>
  );
}
