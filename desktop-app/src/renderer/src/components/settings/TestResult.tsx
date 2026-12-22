import { CheckCircle2, XCircle } from "lucide-react";
import { cn } from "@renderer/lib/utils";

/** The outcome of a "Test connection" beside its button. */
export function TestResult({
  ok,
  text,
  detail,
}: Readonly<{
  ok: boolean;
  text: string;
  detail?: string;
}>): React.JSX.Element {
  const Icon = ok ? CheckCircle2 : XCircle;
  return (
    <div
      role="status"
      className={cn(
        "flex min-w-0 items-start gap-1.5 text-xs",
        ok ? "text-success" : "text-destructive",
      )}
    >
      <Icon className="mt-0.5 size-3.5 shrink-0" />
      <div className="min-w-0 break-words">
        {text}
        {!ok && detail && <p className="text-muted-foreground">{detail}</p>}
      </div>
    </div>
  );
}
