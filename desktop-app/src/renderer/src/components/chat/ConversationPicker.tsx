import { useState } from "react";
import { ChevronsUpDown, History, Pencil, Trash2 } from "lucide-react";
import { useTranslation } from "react-i18next";
import { ConfirmDialog } from "@renderer/components/common/ConfirmDialog";
import { EmptyState } from "@renderer/components/common/EmptyState";
import { NameDialog } from "@renderer/components/common/NameDialog";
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
import { formatDateTime } from "@renderer/lib/format";
import { notify } from "@renderer/lib/notify";
import { useConversationStore } from "@renderer/store/conversationStore";

/** The open conversation, with the earlier ones a click away. */
export function ConversationPicker(): React.JSX.Element {
  const { t } = useTranslation();
  const { list, activeId, activeName, select, rename, remove } =
    useConversationStore();
  const [open, setOpen] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const title = activeName || t("chat.new");

  return (
    <>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <Button
            variant="ghost"
            size="sm"
            className="min-w-0 flex-1 justify-start px-1.5"
          >
            <span className="min-w-0 truncate font-semibold">{title}</span>
            <span className="sr-only">, {t("chat.switch")}</span>
            <ChevronsUpDown className="text-muted-foreground" />
          </Button>
        </PopoverTrigger>
        <PopoverContent align="end" collisionPadding={8} className="w-80 p-0">
          <Command>
            <CommandInput placeholder={t("chat.searchHistory")} />
            <CommandList className="max-h-80">
              {list.length === 0 ? (
                <EmptyState
                  compact
                  icon={History}
                  title={t("chat.noHistory")}
                />
              ) : (
                <>
                  <CommandEmpty>{t("common.noResults")}</CommandEmpty>
                  <CommandGroup heading={t("chat.history")}>
                    {list.map((conversation) => (
                      <CommandItem
                        key={conversation.id}
                        value={`${conversation.name} ${conversation.id}`}
                        aria-current={conversation.id === activeId || undefined}
                        onSelect={() => {
                          setOpen(false);
                          void select(conversation.id).catch(notify.failed);
                        }}
                      >
                        <span className="min-w-0">
                          <span className="block truncate font-medium">
                            {conversation.name}
                          </span>
                          <span className="block text-xs text-muted-foreground">
                            {formatDateTime(conversation.updatedAt)}
                          </span>
                        </span>
                      </CommandItem>
                    ))}
                  </CommandGroup>
                  {activeId && activeName && (
                    <CommandGroup heading={activeName} className="border-t">
                      <CommandItem
                        onSelect={() => {
                          setOpen(false);
                          setRenaming(true);
                        }}
                      >
                        <Pencil />
                        {t("common.rename")}
                      </CommandItem>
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
                </>
              )}
            </CommandList>
          </Command>
        </PopoverContent>
      </Popover>
      {renaming && (
        <NameDialog
          title={t("chat.renameTitle")}
          initial={activeName}
          action={t("common.rename")}
          onSubmit={(name) => rename(name)}
          onClose={() => setRenaming(false)}
        />
      )}
      {deleting && activeId && (
        <ConfirmDialog
          open
          onOpenChange={() => setDeleting(false)}
          title={t("chat.deleteTitle", { name: activeName })}
          description={t("chat.deleteText")}
          action={t("chat.delete")}
          onConfirm={() => remove(activeId)}
        />
      )}
    </>
  );
}
