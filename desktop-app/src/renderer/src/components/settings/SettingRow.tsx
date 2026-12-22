import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@renderer/components/ui/card";
import { cn } from "@renderer/lib/utils";

/** One subject of a settings tab: a card with its rows. */
export function SettingsSection({
  title,
  description,
  action,
  children,
}: Readonly<{
  title: string;
  description?: React.ReactNode;
  /** Right of the title: a state badge or a button. */
  action?: React.ReactNode;
  children: React.ReactNode;
}>): React.JSX.Element {
  return (
    <Card className="gap-0 py-0">
      <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3 border-b py-4 [.border-b]:pb-4">
        <div className="min-w-0 space-y-1">
          <CardTitle>
            <h2>{title}</h2>
          </CardTitle>
          {description != null && (
            <CardDescription className="max-w-prose">
              {description}
            </CardDescription>
          )}
        </div>
        {action}
      </CardHeader>
      <CardContent className="divide-y py-0 text-sm">{children}</CardContent>
    </Card>
  );
}

/** One setting: its name and one line of help left, the control right. */
export function SettingRow({
  label,
  hint,
  labelId,
  htmlFor,
  stacked = false,
  className,
  children,
}: Readonly<{
  label: React.ReactNode;
  hint?: React.ReactNode;
  /** Lets a control without its own text name itself by the label. */
  labelId?: string;
  /** Makes the label a <label> for this control. */
  htmlFor?: string;
  /** Puts the control below, for lists and forms. */
  stacked?: boolean;
  className?: string;
  children?: React.ReactNode;
}>): React.JSX.Element {
  const Label = htmlFor ? "label" : "p";
  return (
    <div
      className={cn(
        "grid gap-3 py-4",
        !stacked && "sm:grid-cols-[1fr_auto] sm:items-center",
        className,
      )}
    >
      <div className="min-w-0">
        <Label
          className="text-sm font-medium"
          id={labelId}
          {...(htmlFor ? { htmlFor } : {})}
        >
          {label}
        </Label>
        {hint != null && hint !== "" && (
          <div className="max-w-prose text-xs text-muted-foreground">
            {hint}
          </div>
        )}
      </div>
      {children}
    </div>
  );
}
