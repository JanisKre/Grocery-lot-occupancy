import type { ComponentProps } from "react";
import { Loader2, type LucideIcon } from "lucide-react";
import { Button } from "@renderer/components/ui/button";

/** A button whose icon turns into a spinner while its action runs. */
export function BusyButton({
  busy,
  icon: Icon,
  disabled,
  children,
  ...props
}: Omit<ComponentProps<typeof Button>, "asChild"> & {
  busy: boolean;
  icon?: LucideIcon;
}): React.JSX.Element {
  return (
    <Button size="sm" variant="outline" disabled={disabled || busy} {...props}>
      {busy ? <Loader2 className="animate-spin" /> : Icon && <Icon />}
      {children}
    </Button>
  );
}
