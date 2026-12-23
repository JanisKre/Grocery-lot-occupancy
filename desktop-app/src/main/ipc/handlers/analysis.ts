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
import { handle } from "../handle";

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
  handle(IPC.openHeldOut, ({ tickers }) => openHeldOut(tickers));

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
