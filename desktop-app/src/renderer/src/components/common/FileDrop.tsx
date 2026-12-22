import { useId, useRef, useState } from "react";
import { FileUp } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@renderer/components/ui/button";
import { cn } from "@renderer/lib/utils";

/** Takes one file, dropped or picked. */
export function FileDrop({
  accept,
  title,
  hint,
  onFile,
}: Readonly<{
  /** Extensions, e.g. ".csv,.xlsx". */
  accept: string;
  title: string;
  hint?: React.ReactNode;
  onFile: (file: File) => void;
}>): React.JSX.Element {
  const { t } = useTranslation();
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  return (
    <div
      role="group"
      aria-labelledby={id}
      className={cn(
        "flex flex-col items-center gap-2 rounded-lg border border-dashed p-6 text-center text-sm",
        over && "border-primary bg-primary/5",
      )}
      onDragOver={(event) => {
        event.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(event) => {
        event.preventDefault();
        setOver(false);
        const file = event.dataTransfer.files[0];
        if (file) onFile(file);
      }}
    >
      <FileUp className="size-6 text-muted-foreground" aria-hidden />
      <p id={id} className="font-medium">
        {title}
      </p>
      {hint && <div className="text-xs text-muted-foreground">{hint}</div>}
      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={() => input.current?.click()}
      >
        {t("common.chooseFile")}
      </Button>
      <input
        ref={input}
        type="file"
        accept={accept}
        className="hidden"
        aria-label={title}
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = "";
          if (file) onFile(file);
        }}
      />
    </div>
  );
}
