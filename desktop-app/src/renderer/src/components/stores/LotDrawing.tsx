import { useMemo } from "react";
import { cn } from "@renderer/lib/utils";

const WIDTH = 320;
const HEIGHT = 200;
/** Rows of spaces in the drawing, and how many each has. */
const ROWS = [66, 86, 124, 144, 182] as const;
const COLUMNS = 20;
const LEFT = 20;
const SPACE = 14;

/** Which space is taken first: near the entrance, with some disorder. */
function order(): number[] {
  const places = ROWS.flatMap((_, row) =>
    Array.from({ length: COLUMNS }, (_, column) => {
      const at = row * COLUMNS + column;
      const disorder = Math.abs(Math.sin(at * 12.9898) * 43758.5453) % 1;
      return {
        at,
        far: row * 2 + Math.abs(column - COLUMNS / 2) * 0.6 + disorder * 9,
      };
    }),
  );
  return places.sort((a, b) => a.far - b.far).map((p) => p.at);
}
const ORDER = order();

/**
 * A parking lot from above as a drawing: as many cars as the fill says. It
 * stands for an image where there is none, in the invented example and on the
 * start screen, and never pretends to be one.
 */
export function LotDrawing({
  fill,
  marked = false,
  className,
}: Readonly<{
  /** Percent of the spaces; null: the lot without cars. */
  fill: number | null;
  /** Each car framed like a counted one. */
  marked?: boolean;
  className?: string;
}>): React.JSX.Element {
  const cars = useMemo(
    () =>
      ORDER.slice(
        0,
        Math.round((Math.min(100, fill ?? 0) / 100) * ORDER.length),
      ),
    [fill],
  );
  return (
    <svg
      viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
      preserveAspectRatio="xMidYMid slice"
      className={cn("block bg-muted-foreground/25", className)}
      aria-hidden
      data-testid="lot-drawing"
    >
      <rect
        x={70}
        y={8}
        width={180}
        height={38}
        rx={2}
        className="fill-card stroke-border"
      />
      <rect
        x={12}
        y={56}
        width={296}
        height={138}
        rx={3}
        fill="none"
        stroke="var(--warning)"
        strokeWidth={1.5}
        opacity={marked ? 1 : 0}
      />
      {ROWS.map((y) => (
        <path
          key={y}
          d={Array.from(
            { length: COLUMNS + 1 },
            (_, i) => `M${LEFT + i * SPACE} ${y - 6}v12`,
          ).join("")}
          stroke="var(--card)"
          strokeWidth={0.8}
          opacity={0.8}
        />
      ))}
      {cars.map((at) => {
        const x = LEFT + (at % COLUMNS) * SPACE + 4;
        const y = ROWS[Math.floor(at / COLUMNS)] - 5;
        return (
          <rect
            key={at}
            x={x}
            y={y}
            width={6}
            height={10}
            rx={1.5}
            fill="var(--foreground)"
            fillOpacity={0.35 + ((at * 7) % 5) * 0.12}
            stroke={marked ? "var(--chart-1)" : "none"}
            strokeWidth={1.6}
          />
        );
      })}
    </svg>
  );
}
