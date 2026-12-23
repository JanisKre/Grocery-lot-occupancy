import { useState } from "react";
import {
  Check,
  ChevronsUpDown,
  CirclePlay,
  FileDown,
  FolderOpen,
  ListPlus,
  Pencil,
  Search,
  Trash2,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import { ConfirmDialog } from "@renderer/components/common/ConfirmDialog";
import { NameDialog } from "@renderer/components/common/NameDialog";
import { Badge } from "@renderer/components/ui/badge";
import { Button } from "@renderer/components/ui/button";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@renderer/components/ui/command";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@renderer/components/ui/popover";
import { uiLanguage } from "@renderer/i18n";
import { num } from "@renderer/lib/format";
import { notify } from "@renderer/lib/notify";
import { cn } from "@renderer/lib/utils";
import { useViewStore } from "@renderer/store/viewStore";
import {
  useWatchlistStore,
  watchlistName,
} from "@renderer/store/watchlistStore";

const IS_MAC =
  typeof navigator !== "undefined" && /Mac/i.test(navigator.platform);

/** The open watchlist in the header, with every other one a click away. */
export function WatchlistSwitcher(): React.JSX.Element | null {
  const { t } = useTranslation();
  const setView = useViewStore((s) => s.set);
  const list = useWatchlistStore((s) => s.list) ?? [];
  const active = useWatchlistStore((s) => s.active);
  const {
    open: load,
    openExample,
    create,
    rename,
    remove,
    importFile,
  } = useWatchlistStore.getState();
  const [open, setOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const [deleting, setDeleting] = useState(false);

  function run(action: () => Promise<unknown>): void {
    setOpen(false);
    void action().catch((error: unknown) => notify.failed(error));
  }

  async function exportFile(watchlistId: string): Promise<void> {
    const { path } = await window.api.exportWatchlistFile({
      watchlistId,
      locale: uiLanguage(),
    });
    if (path) notify.exported("watchlist.exported", path);
  }

  return (
    <>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <Button
            variant="outline"
            size="sm"
            className="max-w-72 min-w-0 justify-start"
          >
            <span className="truncate font-medium">
              {active ? watchlistName(t, active) : t("watchlist.none")}
            </span>
            {active && (
              <span className="shrink-0 text-xs font-normal text-muted-foreground">
                {t("watchlist.stores", {
                  count: active.stores.length,
                  formatted: num(active.stores.length),
                })}
              </span>
            )}
            <span className="sr-only">, {t("watchlist.switch")}</span>
            <ChevronsUpDown className="text-muted-foreground" />
          </Button>
        </PopoverTrigger>
        <PopoverContent align="start" className="w-96 p-0">
          <Command>
            <CommandInput placeholder={t("watchlist.search")} />
            <CommandList className="max-h-96">
              <CommandEmpty>{t("common.noResults")}</CommandEmpty>
              {list.length > 0 && (
                <CommandGroup heading={t("watchlist.heading")}>
                  {list.map((watchlist) => (
                    <CommandItem
                      key={watchlist.id}
                      value={`${watchlistName(t, watchlist)} ${watchlist.id}`}
                      onSelect={() => run(() => load(watchlist.id))}
                    >
                      <Check
                        className={cn(
                          watchlist.id !== active?.id && "opacity-0",
                        )}
                      />
                      <span className="min-w-0 flex-1 truncate">
                        {watchlistName(t, watchlist)}
                      </span>
                      {watchlist.synthetic && (
                        <Badge variant="warning">{t("example.badge")}</Badge>
                      )}
                      <span className="text-xs text-muted-foreground">
                        {num(watchlist.stores)}
                      </span>
                    </CommandItem>
                  ))}
                </CommandGroup>
              )}
              {active && (
                <CommandGroup
                  heading={watchlistName(t, active)}
                  className="border-t"
                >
                  {!active.synthetic && (
                    <CommandItem
                      onSelect={() => {
                        setOpen(false);
                        setRenaming(true);
                      }}
                    >
                      <Pencil />
                      {t("common.rename")}
                    </CommandItem>
                  )}
                  {/* The example holds no real place, so there is no file of it. */}
                  {!active.synthetic && (
                    <CommandItem
                      onSelect={() => run(() => exportFile(active.id))}
                    >
                      <FileDown />
                      {t("watchlist.export")}
                    </CommandItem>
                  )}
                  <CommandItem
                    onSelect={() => {
                      setOpen(false);
                      setDeleting(true);
                    }}
                  >
                    <Trash2 />
                    {t("common.delete")}
                  </CommandItem>
                </CommandGroup>
              )}
              <CommandGroup className="border-t">
                {active && (
                  <CommandItem
                    onSelect={() => {
                      setOpen(false);
                      setView({ paletteOpen: true });
                    }}
                  >
                    <Search />
                    <span className="flex-1">{t("command.title")}</span>
                    <kbd className="text-xs text-muted-foreground">
                      {IS_MAC ? "⌘K" : t("shell.ctrlK")}
                    </kbd>
                  </CommandItem>
                )}
                <CommandItem
                  onSelect={() => {
                    setOpen(false);
                    setCreating(true);
                  }}
                >
                  <ListPlus />
                  {t("watchlist.new")}
                </CommandItem>
                <CommandItem onSelect={() => run(importFile)}>
                  <FolderOpen />
                  {t("start.openFile")}
                </CommandItem>
                <CommandItem onSelect={() => run(openExample)}>
                  <CirclePlay />
                  {t("start.example")}
                </CommandItem>
              </CommandGroup>
            </CommandList>
          </Command>
        </PopoverContent>
      </Popover>

      {creating && (
        <NameDialog
          title={t("watchlist.new")}
          initial={t("watchlist.defaultName")}
          action={t("watchlist.create")}
          onSubmit={async (name) => {
            await create(name);
            // An empty list has only one next step.
            setView({ addStores: "chains" });
          }}
          onClose={() => setCreating(false)}
        />
      )}
      {renaming && active && (
        <NameDialog
          title={t("watchlist.renameTitle")}
          initial={active.name}
          action={t("common.rename")}
          onSubmit={(name) => rename(active.id, name)}
          onClose={() => setRenaming(false)}
        />
      )}
      {deleting && active && (
        <ConfirmDialog
          open
          onOpenChange={() => setDeleting(false)}
          title={t("watchlist.deleteTitle", {
            name: watchlistName(t, active),
          })}
          description={t("watchlist.deleteText")}
          action={t("watchlist.delete")}
          onConfirm={() => remove(active.id)}
        />
      )}
    </>
  );
}
