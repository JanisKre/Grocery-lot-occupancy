import { useTranslation } from "react-i18next";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@renderer/components/ui/dialog";
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "@renderer/components/ui/tabs";
import { useViewStore, type AddStoresTab } from "@renderer/store/viewStore";
import { AddByAddress } from "./AddByAddress";
import { AddChains } from "./AddChains";
import { AddFromFile } from "./AddFromFile";

/** The three ways to real stores: whole chains, an own file, one address. */
export function AddStoresDialog({
  tab,
}: Readonly<{ tab: AddStoresTab }>): React.JSX.Element {
  const { t } = useTranslation();
  const setView = useViewStore((s) => s.set);
  const pane = "mt-0 flex min-h-0 flex-1 flex-col data-[state=inactive]:hidden";
  return (
    <Dialog open onOpenChange={(open) => !open && setView({ addStores: null })}>
      <DialogContent className="flex h-[min(44rem,88vh)] max-w-3xl flex-col">
        <DialogHeader>
          <DialogTitle>{t("start.addStores")}</DialogTitle>
          <DialogDescription>{t("add.text")}</DialogDescription>
        </DialogHeader>
        <Tabs
          value={tab}
          onValueChange={(value) =>
            setView({ addStores: value as AddStoresTab })
          }
          className="flex min-h-0 flex-1 flex-col gap-3"
        >
          <TabsList className="self-start">
            <TabsTrigger value="chains">{t("add.tab.chains")}</TabsTrigger>
            <TabsTrigger value="file">{t("add.tab.file")}</TabsTrigger>
            <TabsTrigger value="address">{t("add.tab.address")}</TabsTrigger>
          </TabsList>
          <TabsContent value="chains" className={pane}>
            <AddChains />
          </TabsContent>
          <TabsContent value="file" className={pane}>
            <AddFromFile />
          </TabsContent>
          <TabsContent value="address" className={pane}>
            <AddByAddress />
          </TabsContent>
        </Tabs>
      </DialogContent>
    </Dialog>
  );
}
