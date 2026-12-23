import { IPC } from "@shared/ipc-channels";
import {
  analysisChain,
  analysisOverview,
  analysisQuarter,
  occupancyOfStores,
  openHeldOut,
  pickAnnouncement,
  studyStatus,
} from "../../services/analysis/analysis.service";
import {
  deletePriceApiKey,
  setPriceApiKey,
} from "../../services/core/settings.service";
import {
  confirmPriceJump,
  fetchPrices,
  importPrices,
  previewPrices,
  priceStatus,
  removePrices,
  testPriceKey,
} from "../../services/prices/prices.service";
import {
  confirmLanguage,
  confirmNatively,
  listed,
  type ConfirmTexts,
} from "../../native-confirm";
import { handle, mainWindow } from "../handle";

/** Fill per store, fill against share prices, the study, the prices. */
export function registerAnalysisHandlers(): void {
  handle(IPC.storeOccupancy, ({ watchlistId }) =>
    occupancyOfStores(watchlistId),
  );
  handle(IPC.analysisOverview, (query) => analysisOverview(query));
  handle(IPC.analysisChain, ({ ticker, ...query }) =>
    analysisChain(query, ticker),
  );
  handle(IPC.analysisQuarter, ({ ticker, periodEnd, ...query }) =>
    analysisQuarter(query, ticker, periodEnd),
  );
  handle(IPC.pickAnnouncement, ({ ticker, periodEnd, accession }) =>
    pickAnnouncement(ticker, periodEnd, accession),
  );
  handle(IPC.studyStatus, () => studyStatus());
  handle(IPC.openHeldOut, async ({ tickers }) => {
    // Opening is recorded for good and decides what the study may still
    // claim: the main process asks itself, the window's own question does
    // not count. Declined, nothing is opened or recorded.
    const text = openHeldOutText(listed(tickers))[confirmLanguage()];
    if (!(await confirmNatively(mainWindow(), text))) return studyStatus();
    return openHeldOut(tickers);
  });

  handle(IPC.priceStatus, () => priceStatus());
  handle(IPC.previewPriceFile, (request) => previewPrices(request));
  handle(IPC.importPriceFile, (request) => importPrices(request));
  handle(IPC.fetchPrices, ({ symbol, role }) => fetchPrices(symbol, role));
  handle(IPC.confirmPriceJump, (request) => confirmPriceJump(request));
  handle(IPC.removePrices, ({ symbol, role }) => removePrices(symbol, role));
  // Keys go in, never out.
  handle(IPC.setPriceApiKey, ({ provider, apiKey }) =>
    setPriceApiKey(provider, apiKey),
  );
  handle(IPC.deletePriceApiKey, () => deletePriceApiKey());
  handle(IPC.testPriceApiKey, () => testPriceKey());
}

const openHeldOutText = (tickers: string): ConfirmTexts => ({
  en: {
    message: "Open the held-out period?",
    detail: `${tickers}\n\nThe app records for good that the returns of the held-out period were shown for these shares. The record cannot be changed, only removed together with all data.`,
    buttons: ["Cancel", "Open and record"],
  },
  de: {
    message: "Prüfzeitraum öffnen?",
    detail: `${tickers}\n\nDie App hält dauerhaft fest, dass die Renditen des Prüfzeitraums für diese Aktien gezeigt wurden. Der Eintrag lässt sich nicht ändern, nur zusammen mit allen Daten löschen.`,
    buttons: ["Abbrechen", "Öffnen und festhalten"],
  },
  fr: {
    message: "Ouvrir la période réservée ?",
    detail: `${tickers}\n\nL’application consigne définitivement que les rendements de la période réservée ont été affichés pour ces actions. Cette trace ne peut pas être modifiée, seulement supprimée avec toutes les données.`,
    buttons: ["Annuler", "Ouvrir et consigner"],
  },
});
