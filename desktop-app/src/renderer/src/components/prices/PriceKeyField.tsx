import { ExternalLink } from "lucide-react";
import { useTranslation } from "react-i18next";
import { appError } from "@shared/errors";
import type { PriceProvider } from "@shared/types";
import { SecretField } from "@renderer/components/settings/SecretField";
import { Button } from "@renderer/components/ui/button";
import { PRICE_PROVIDERS } from "@renderer/lib/loadPrices";

/**
 * The key of a price provider and the way to get one. It is tried out before
 * anything else happens; one the provider refuses is not kept.
 */
export function PriceKeyField({
  provider,
  stored,
  onStored,
  onRemoved,
}: Readonly<{
  provider: PriceProvider;
  stored: boolean;
  onStored: () => void;
  onRemoved: () => void;
}>): React.JSX.Element {
  const { t } = useTranslation();
  const { name, keyUrl } = PRICE_PROVIDERS[provider];
  return (
    <div className="space-y-3">
      {!stored && (
        <Button asChild variant="outline" size="sm">
          <a href={keyUrl} target="_blank" rel="noreferrer">
            <ExternalLink />
            {t("prices.getKey", { provider: name })}
          </a>
        </Button>
      )}
      <SecretField
        label={t("prices.key", { provider: name })}
        stored={stored}
        onSave={async (apiKey) => {
          await window.api.setPriceApiKey({ provider, apiKey });
          const test = await window.api.testPriceApiKey();
          if (test?.code === "rejected") {
            await window.api.deletePriceApiKey();
            onRemoved();
            throw appError("PRICE_KEY_REJECTED", name);
          }
          onStored();
        }}
        onRemove={async () => {
          await window.api.deletePriceApiKey();
          onRemoved();
        }}
      />
    </div>
  );
}
