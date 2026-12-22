import { useTranslation } from "react-i18next";
import { useSearchParams } from "react-router-dom";
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "@renderer/components/ui/tabs";
import { useSettingsStore } from "@renderer/store/settingsStore";
import { AiSettings } from "./AiSettings";
import { DataSettings } from "./DataSettings";
import { GeneralSettings } from "./GeneralSettings";
import { ImagerySettings } from "./ImagerySettings";
import { PriceSettings } from "./PriceSettings";

const SECTIONS = ["general", "images", "prices", "ai", "data"] as const;
type Section = (typeof SECTIONS)[number];

/** The settings, one tab per subject; `?section=` opens one of them. */
export function SettingsPage(): React.JSX.Element | null {
  const { t } = useTranslation();
  const settings = useSettingsStore((s) => s.settings);
  const [params, setParams] = useSearchParams();
  const wanted = params.get("section");
  const section: Section =
    SECTIONS.find((name) => name === wanted) ?? "general";
  if (!settings) return null;

  return (
    <div className="mx-auto w-full max-w-4xl space-y-4 p-6">
      <h1 className="text-xl font-semibold">{t("nav.settings")}</h1>
      <Tabs
        value={section}
        onValueChange={(next) =>
          setParams({ section: next }, { replace: true })
        }
      >
        <TabsList>
          {SECTIONS.map((name) => (
            <TabsTrigger key={name} value={name}>
              {t(`settings.tab.${name}`)}
            </TabsTrigger>
          ))}
        </TabsList>
        <TabsContent value="general" className="space-y-4 pt-2">
          <GeneralSettings settings={settings} />
        </TabsContent>
        <TabsContent value="images" className="space-y-4 pt-2">
          <ImagerySettings settings={settings} />
        </TabsContent>
        <TabsContent value="prices" className="space-y-4 pt-2">
          <PriceSettings />
        </TabsContent>
        <TabsContent value="ai" className="space-y-4 pt-2">
          <AiSettings settings={settings} />
        </TabsContent>
        <TabsContent value="data" className="space-y-4 pt-2">
          <DataSettings />
        </TabsContent>
      </Tabs>
    </div>
  );
}
