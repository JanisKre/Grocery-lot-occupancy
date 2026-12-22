import { useState } from "react";

/**
 * One marked point of a chart, moved by pointer or keyboard. The plot is a
 * slider over its points: arrow keys step, Home and End jump, Enter or a
 * click opens the point, and its `aria-valuetext` reads the point out.
 */
export function usePointCursor({
  count,
  label,
  valueText,
  onOpen,
}: {
  count: number;
  label: string;
  valueText: (index: number) => string;
  onOpen?: (index: number) => void;
}): {
  active: number | null;
  setActive: (index: number | null) => void;
  props: React.HTMLAttributes<HTMLElement> & { role: "slider" };
} {
  const [index, setIndex] = useState<number | null>(null);
  const active = index != null && index < count ? index : null;
  const current = active ?? count - 1;

  function onKeyDown(event: React.KeyboardEvent): void {
    if (count === 0) return;
    const next = {
      ArrowLeft: Math.max(0, current - 1),
      ArrowDown: Math.max(0, current - 1),
      ArrowRight: Math.min(count - 1, current + 1),
      ArrowUp: Math.min(count - 1, current + 1),
      Home: 0,
      End: count - 1,
    }[event.key];
    // The first arrow key marks the newest point instead of stepping past it.
    const starting = active == null && event.key.startsWith("Arrow");
    if (next != null) setIndex(starting ? current : next);
    else if (event.key === "Enter" && active != null) onOpen?.(active);
    else if (event.key === "Escape" && active != null) setIndex(null);
    else return;
    event.preventDefault();
    event.stopPropagation();
  }

  return {
    active,
    setActive: setIndex,
    props: {
      role: "slider",
      tabIndex: 0,
      "aria-label": label,
      "aria-valuemin": 1,
      "aria-valuemax": Math.max(1, count),
      "aria-valuenow": Math.max(1, current + 1),
      "aria-valuetext": count > 0 ? valueText(Math.max(0, current)) : undefined,
      onKeyDown,
      onClick: () => active != null && onOpen?.(active),
      onBlur: () => setIndex(null),
    },
  };
}
