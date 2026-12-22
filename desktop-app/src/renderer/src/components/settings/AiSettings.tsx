import { useId, useState } from "react";
import { PlugZap, RefreshCw } from "lucide-react";
import { useTranslation } from "react-i18next";
import type { LlmConnectionTest } from "@shared/ipc-schema";
import {
  DEFAULT_LOCAL_BASE_URL,
  isLlmConfigured,
  LOCAL_RUNTIMES,
  OFFICIAL_LLM_BASE_URLS,
  type LocalRuntime,
} from "@shared/llm-config";
import type { LlmProvider, LlmSettings, Settings } from "@shared/types";
import { BusyButton } from "@renderer/components/common/BusyButton";
import { Badge } from "@renderer/components/ui/badge";
import { Button } from "@renderer/components/ui/button";
import { Input } from "@renderer/components/ui/input";
import { Label } from "@renderer/components/ui/label";
import {
  RadioGroup,
  RadioGroupItem,
} from "@renderer/components/ui/radio-group";
import { errorReason, notify } from "@renderer/lib/notify";
import { num } from "@renderer/lib/format";
import { useBusy } from "@renderer/lib/useBusy";
import { useQuery } from "@renderer/lib/useQuery";
import { useSettingsStore } from "@renderer/store/settingsStore";
import { AiRecordBook } from "./AiRecordBook";
import { HuggingFaceModelBrowser } from "./HuggingFaceModelBrowser";
import { validateLlmBaseUrl } from "./llmBaseUrl";
import { AiPolicyNotice } from "./ManagedPolicy";
import { SecretField } from "./SecretField";
import { SettingRow, SettingsSection } from "./SettingRow";
import { TestResult } from "./TestResult";

const PROVIDERS: LlmProvider[] = ["claude", "openai", "local", "custom"];
const DEFAULT_URL: Record<LlmProvider, string> = {
  openai: OFFICIAL_LLM_BASE_URLS.openai,
  claude: OFFICIAL_LLM_BASE_URLS.claude,
  local: DEFAULT_LOCAL_BASE_URL,
  custom: "https://…/v1",
};

/** Whether enough is set to ask the server for its models. */
function reachable(llm: LlmSettings | undefined): boolean {
  if (!llm) return false;
  if (llm.provider === "local") return true;
  return Boolean(llm.baseUrl?.trim()) || Boolean(llm.hasApiKey);
}

/** The assistant's provider in three steps, and the record of its use. */
export function AiSettings({
  settings,
}: Readonly<{ settings: Settings }>): React.JSX.Element {
  const { t } = useTranslation();
  const { update, load } = useSettingsStore();
  const [test, setTest] = useState<LlmConnectionTest | null>(null);
  const { busy, run } = useBusy<"save" | "test">();
  const llm = settings.llm;
  const ready = isLlmConfigured(llm);
  const runtimes = useQuery(llm?.provider === "local" ? "local" : null, () =>
    window.api.detectLocalRuntimes(),
  );
  const models = useQuery(
    reachable(llm)
      ? JSON.stringify([llm?.provider, llm?.baseUrl, llm?.hasApiKey])
      : null,
    () => window.api.listLlmModels(),
    { keep: false },
  );

  function save(partial: Partial<LlmSettings>): Promise<void> {
    setTest(null);
    const { hasApiKey: _flag, ...current } = {
      provider: "claude" as LlmProvider,
      model: "",
      ...llm,
      ...partial,
    };
    return run("save", () => update({ llm: current }));
  }

  const options = models.data?.models ?? [];
  const runtimeUrl = llm?.baseUrl?.trim() || DEFAULT_LOCAL_BASE_URL;

  return (
    <>
      <AiPolicyNotice />
      <SettingsSection
        title={t("ai.title")}
        description={t("ai.text")}
        action={
          <Badge variant={ready ? "secondary" : "outline"}>
            {t(ready ? "ai.ready" : "ai.notReady")}
          </Badge>
        }
      >
        <SettingRow stacked label={t("ai.provider")}>
          <RadioGroup
            aria-label={t("ai.provider")}
            value={llm?.provider ?? ""}
            disabled={busy != null}
            className="gap-2 sm:grid-cols-2"
            // Address and model belong to the provider before.
            onValueChange={(provider) =>
              void save({
                provider: provider as LlmProvider,
                baseUrl: undefined,
                model: "",
              })
            }
          >
            {PROVIDERS.map((provider) => (
              <label
                key={provider}
                className="flex cursor-pointer items-start gap-3 rounded-lg border p-3 hover:bg-muted/50 has-[[data-state=checked]]:border-primary has-[[data-state=checked]]:bg-primary/5"
              >
                <RadioGroupItem value={provider} className="mt-0.5" />
                <span className="min-w-0">
                  <span className="block font-medium">
                    {t(`ai.providerOf.${provider}.title`)}
                  </span>
                  <span className="block text-xs text-muted-foreground">
                    {t(`ai.providerOf.${provider}.text`)}
                  </span>
                </span>
              </label>
            ))}
          </RadioGroup>
        </SettingRow>
        {llm && (
          <SettingRow stacked label={t("ai.access")}>
            {llm.provider === "local" ? (
              <div className="flex flex-wrap items-center gap-2">
                {(Object.keys(LOCAL_RUNTIMES) as LocalRuntime[]).map((id) => {
                  const found = runtimes.data?.find((r) => r.runtime === id);
                  return (
                    <Button
                      key={id}
                      size="sm"
                      variant={
                        runtimeUrl === LOCAL_RUNTIMES[id].baseUrl
                          ? "secondary"
                          : "outline"
                      }
                      aria-pressed={runtimeUrl === LOCAL_RUNTIMES[id].baseUrl}
                      onClick={() =>
                        void save({
                          baseUrl: LOCAL_RUNTIMES[id].baseUrl,
                          model: "",
                        })
                      }
                    >
                      {LOCAL_RUNTIMES[id].label}
                      {found && (
                        <span className="text-xs font-normal text-muted-foreground">
                          {t(found.reachable ? "ai.running" : "ai.notRunning")}
                        </span>
                      )}
                    </Button>
                  );
                })}
                <BusyButton
                  variant="ghost"
                  icon={RefreshCw}
                  busy={runtimes.loading}
                  onClick={() => {
                    runtimes.reload();
                    models.reload();
                  }}
                >
                  {t("ai.searchAgain")}
                </BusyButton>
              </div>
            ) : (
              <SecretField
                key={llm.provider}
                label={t(
                  llm.provider === "custom" ? "ai.keyOptional" : "ai.key",
                )}
                stored={llm.hasApiKey ?? false}
                onSave={async (apiKey) => {
                  await window.api.setLlmApiKey({
                    provider: llm.provider,
                    apiKey,
                  });
                  setTest(null);
                  await load();
                  models.reload();
                }}
                onRemove={async () => {
                  await window.api.deleteLlmApiKey({ provider: llm.provider });
                  setTest(null);
                  await load();
                }}
              />
            )}
            <BaseUrlField
              key={`${llm.provider} ${llm.baseUrl ?? ""}`}
              provider={llm.provider}
              saved={llm.baseUrl ?? ""}
              onSave={(baseUrl) => save({ baseUrl: baseUrl || undefined })}
            />
          </SettingRow>
        )}
        {llm && reachable(llm) && (
          <SettingRow
            stacked
            label={t("ai.model")}
            hint={
              models.error != null
                ? errorReason(models.error) || t("ai.noModels")
                : models.loading
                  ? t("common.loading")
                  : t("ai.modelsFound", { count: options.length })
            }
          >
            <ModelField
              key={llm.model}
              saved={llm.model}
              options={options}
              onSave={(model) => save({ model })}
            />
            <div className="flex flex-wrap items-center gap-3">
              <BusyButton
                icon={PlugZap}
                busy={busy === "test"}
                disabled={!ready || busy != null}
                onClick={() =>
                  void run("test", async () => {
                    setTest(await window.api.testLlmConnection());
                    await load();
                  })
                }
              >
                {t("common.test")}
              </BusyButton>
              {test && (
                <TestResult
                  ok={test.ok}
                  text={t(`ai.test.${test.code}`)}
                  detail={test.detail}
                />
              )}
              {test?.ok && test.capabilities && (
                <span className="text-xs text-muted-foreground">
                  {t(`ai.context.${test.capabilities.contextSource}`, {
                    tokens: num(test.capabilities.contextTokens),
                  })}
                </span>
              )}
            </div>
            {llm.provider === "local" && (
              <HuggingFaceModelBrowser
                canInstall={runtimeUrl === LOCAL_RUNTIMES.ollama.baseUrl}
                onInstalled={(model) => {
                  notify.success(t("hf.installed", { model }));
                  models.reload();
                  void save({ model });
                }}
              />
            )}
          </SettingRow>
        )}
      </SettingsSection>
      <AiRecordBook settings={settings} />
    </>
  );
}

function ModelField({
  saved,
  options,
  onSave,
}: Readonly<{
  saved: string;
  options: ReadonlyArray<{ id: string; label?: string }>;
  onSave: (model: string) => Promise<void>;
}>): React.JSX.Element {
  const { t } = useTranslation();
  const id = useId();
  const [draft, setDraft] = useState(saved);
  return (
    <form
      className="flex gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        void onSave(draft.trim());
      }}
    >
      {/* The list only suggests: any model name the server knows works. */}
      <Input
        list={id}
        aria-label={t("ai.model")}
        placeholder={t("ai.modelPlaceholder")}
        className="min-w-0 flex-1"
        value={draft}
        maxLength={200}
        spellCheck={false}
        onChange={(event) => setDraft(event.target.value)}
      />
      <datalist id={id}>
        {options.map((option) => (
          <option key={option.id} value={option.id}>
            {option.label}
          </option>
        ))}
      </datalist>
      <Button type="submit" disabled={!draft.trim() || draft.trim() === saved}>
        {t("common.save")}
      </Button>
    </form>
  );
}

function BaseUrlField({
  provider,
  saved,
  onSave,
}: Readonly<{
  provider: LlmProvider;
  saved: string;
  onSave: (url: string) => Promise<void>;
}>): React.JSX.Element {
  const { t } = useTranslation();
  const id = useId();
  const [draft, setDraft] = useState(saved);
  const check = validateLlmBaseUrl(draft, provider);
  return (
    <form
      className="space-y-1.5"
      onSubmit={(event) => {
        event.preventDefault();
        if (check.ok) void onSave(check.url);
      }}
    >
      <Label htmlFor={id}>
        {t(provider === "custom" ? "ai.address" : "ai.addressOptional")}
      </Label>
      <div className="flex gap-2">
        <Input
          id={id}
          value={draft}
          maxLength={2_000}
          spellCheck={false}
          placeholder={DEFAULT_URL[provider]}
          className="min-w-0 flex-1"
          aria-invalid={!check.ok}
          onChange={(event) => setDraft(event.target.value)}
        />
        <Button
          type="submit"
          variant="outline"
          disabled={!check.ok || draft.trim() === saved}
        >
          {t("common.save")}
        </Button>
      </div>
      {!check.ok && (
        <p className="text-xs text-destructive">
          {t(`ai.addressProblem.${check.problem}`)}
        </p>
      )}
    </form>
  );
}
