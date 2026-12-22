import { Info } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@renderer/components/ui/button";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@renderer/components/ui/popover";

/**
 * The ⓘ beside a title or label: what a figure is, how it is made and where
 * it ends. Clicked, not hovered, so it works by keyboard and stays open.
 */
export function InfoButton({
  label,
  align = "start",
  children,
}: Readonly<{
  /** What it explains; names the button. */
  label: string;
  align?: "start" | "center" | "end";
  children: React.ReactNode;
}>): React.JSX.Element {
  const { t } = useTranslation();
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="icon-xs"
          // Keeps a title row as high as its text.
          className="-my-1.5 rounded-full text-muted-foreground"
          aria-label={t("common.about", { label })}
          onClick={(event) => event.stopPropagation()}
        >
          <Info />
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align={align}
        collisionPadding={8}
        className="w-80 space-y-2 p-3 text-xs leading-relaxed font-normal"
      >
        {children}
      </PopoverContent>
    </Popover>
  );
}
