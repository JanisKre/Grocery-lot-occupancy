import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@renderer/components/ui/select";
import { cn } from "@renderer/lib/utils";

export interface Option<T extends string> {
  value: T;
  label: string;
}

/** A select of plain options with its name for screen readers. */
export function SelectField<T extends string>({
  id,
  label,
  value,
  options,
  onChange,
  placeholder,
  disabled,
  size = "sm",
  className,
}: Readonly<{
  id?: string;
  /** Names the select; leave it out only when a <Label htmlFor> does. */
  label?: string;
  value: T | undefined;
  options: ReadonlyArray<Option<T>>;
  onChange: (value: T) => void;
  placeholder?: string;
  disabled?: boolean;
  size?: "sm" | "default";
  className?: string;
}>): React.JSX.Element {
  return (
    <Select
      value={value}
      disabled={disabled}
      onValueChange={(next) => onChange(next as T)}
    >
      <SelectTrigger
        id={id}
        aria-label={label}
        className={cn(size === "sm" && "h-8", "w-auto min-w-36", className)}
      >
        <SelectValue placeholder={placeholder} />
      </SelectTrigger>
      <SelectContent>
        {options.map((option) => (
          <SelectItem key={option.value} value={option.value}>
            {option.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
