import { cn } from "@renderer/lib/utils";

/**
 * The app's logo: three parking bays from above whose cars rise like bars.
 * The same drawing as resources/icon.svg, the source of the Dock and
 * installer icons.
 */
export function AppLogo({
  className,
}: Readonly<{ className?: string }>): React.JSX.Element {
  return (
    <svg
      aria-hidden
      viewBox="0 0 64 64"
      className={cn("size-8 shrink-0", className)}
    >
      <rect width="64" height="64" rx="14.375" fill="#171e21" />
      <rect
        x="0.5"
        y="0.5"
        width="63"
        height="63"
        rx="13.875"
        fill="none"
        stroke="#ffffff"
        strokeOpacity="0.12"
      />
      <g fill="#ffffff">
        <rect x="7.3" y="11" width="2.4" height="42" rx="1.2" />
        <rect x="22.6" y="11" width="2.4" height="42" rx="1.2" />
        <rect x="37.9" y="11" width="2.4" height="42" rx="1.2" />
        <rect x="53.2" y="11" width="2.4" height="42" rx="1.2" />
      </g>
      <g fill="#37c2bb">
        <rect x="11.6" y="37" width="9.1" height="16" rx="3" />
        <rect x="26.9" y="26" width="9.1" height="27" rx="3" />
        <rect x="42.2" y="13" width="9.1" height="40" rx="3" />
      </g>
      <g fill="#171e21" fillOpacity="0.7">
        <rect x="13" y="40.6" width="6.3" height="3.6" rx="1" />
        <rect x="28.3" y="30" width="6.3" height="4" rx="1" />
        <rect x="43.6" y="17.4" width="6.3" height="4.4" rx="1" />
      </g>
    </svg>
  );
}
