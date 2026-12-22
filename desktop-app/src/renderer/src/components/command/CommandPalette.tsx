import { useMemo, useState } from "react";
import {
  CirclePlay,
  Download,
  FolderOpen,
  Languages,
  LineChart,
  MapPin,
  MessageSquare,
  Moon,
  Plus,
  Sun,
  type LucideIcon,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";
import { UI_LANGUAGES } from "@renderer/i18n";
import {
  NAV_ITEMS,
  SETTINGS_ITEM,
} from "@renderer/components/layout/navigation";
import { useTheme } from "@renderer/components/theme/ThemeProvider";
import {
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@renderer/components/ui/command";
import { notify } from "@renderer/lib/notify";
import { useSettingsStore } from "@renderer/store/settingsStore";
import { useViewStore } from "@renderer/store/viewStore";
import { useWatchlistStore } from "@renderer/store/watchlistStore";

/** Stores offered for one search; a watchlist can hold thousands. */
const MAX_STORES = 20;

interface Entry {
  label: string;
  icon: LucideIcon;
  run: () => unknown;
}

/** ⌘K: pages, actions, chains and stores by name. */
export function CommandPalette(): React.JSX.Element {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { setTheme } = useTheme();
  const { set, showStore } = useViewStore();
  const watchlist = useWatchlistStore((s) => s.active);
  const { openExample, importFile } = useWatchlistStore.getState();
  const update = useSettingsStore((s) => s.update);
  const [search, setSearch] = useState("");

  const chains = useMemo(
    () =>
      [
        ...new Map(
          (watchlist?.stores ?? []).flatMap((s) =>
            s.ticker ? [[s.ticker, s.chain] as const] : [],
          ),
        ),
      ].sort((a, b) => a[1].localeCompare(b[1])),
    [watchlist],
  );
  const stores = useMemo(() => {
    const words = search.toLowerCase().split(/\s+/).filter(Boolean);
    if (words.length === 0) return [];
    return (watchlist?.stores ?? [])
      .filter((s) => {
        const text = `${s.name} ${s.address ?? ""}`.toLowerCase();
        return words.every((word) => text.includes(word));
      })
      .slice(0, MAX_STORES);
  }, [watchlist, search]);

  function run(action: () => unknown): void {
    set({ paletteOpen: false });
    void Promise.resolve()
      .then(action)
      .catch((error: unknown) => notify.failed(error));
  }

  const groups: Array<{ heading: string; entries: Entry[] }> = [
    {
      heading: t("command.pages"),
      entries: [...NAV_ITEMS, SETTINGS_ITEM].map((item) => ({
        label: t(item.labelKey),
        icon: item.icon,
        run: () => navigate(item.to),
      })),
    },
    {
      heading: t("command.actions"),
      entries: [
        {
          label: t("start.addStores"),
          icon: Plus,
          run: () => set({ addStores: "chains" }),
        },
        { label: t("start.example"), icon: CirclePlay, run: openExample },
        { label: t("start.openFile"), icon: FolderOpen, run: importFile },
        ...(watchlist
          ? [
              {
                label: t("export.title"),
                icon: Download,
                run: () => set({ exportOpen: true }),
              },
            ]
          : []),
        {
          label: t("shell.assistant"),
          icon: MessageSquare,
          run: () => set({ chatOpen: true }),
        },
        { label: t("theme.light"), icon: Sun, run: () => setTheme("light") },
        { label: t("theme.dark"), icon: Moon, run: () => setTheme("dark") },
        ...UI_LANGUAGES.map(({ value, label }) => ({
          label,
          icon: Languages,
          run: () => update({ language: value }),
        })),
      ],
    },
    {
      heading: t("command.chains"),
      entries: chains.map(([ticker, chain]) => ({
        label: `${chain} (${ticker})`,
        icon: LineChart,
        run: () => {
          set({ ticker });
          return navigate("/");
        },
      })),
    },
  ];

  return (
    <CommandDialog
      open
      onOpenChange={(open) => !open && set({ paletteOpen: false })}
      title={t("command.title")}
      description={t("command.placeholder")}
    >
      <CommandInput
        value={search}
        onValueChange={setSearch}
        placeholder={t("command.placeholder")}
      />
      <CommandList>
        <CommandEmpty>{t("common.noResults")}</CommandEmpty>
        {groups
          .filter((group) => group.entries.length > 0)
          .map((group) => (
            <CommandGroup key={group.heading} heading={group.heading}>
              {group.entries.map((entry) => (
                <CommandItem key={entry.label} onSelect={() => run(entry.run)}>
                  <entry.icon />
                  {entry.label}
                </CommandItem>
              ))}
            </CommandGroup>
          ))}
        {stores.length > 0 && (
          <CommandGroup heading={t("command.stores")}>
            {stores.map((store) => (
              <CommandItem
                key={store.id}
                value={`${store.name} ${store.address ?? ""} ${store.id}`}
                onSelect={() =>
                  run(() => {
                    showStore(store.id);
                    return navigate("/stores");
                  })
                }
              >
                <MapPin />
                <span className="truncate">{store.name}</span>
                <span className="ml-auto truncate text-xs text-muted-foreground">
                  {store.chain}
                </span>
              </CommandItem>
            ))}
          </CommandGroup>
        )}
      </CommandList>
    </CommandDialog>
  );
}
