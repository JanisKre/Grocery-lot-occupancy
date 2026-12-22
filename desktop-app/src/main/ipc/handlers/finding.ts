import { IPC } from "@shared/ipc-channels";
import { parseStoreCsv } from "../../services/io/store-import";
import { parseStoreXlsx } from "../../services/io/xlsx-import.service";
import {
  readCatalogue,
  sampleCatalogue,
} from "../../services/reference/catalogue";
import { geocode } from "../../services/search/geocoding.service";
import { placesAutocomplete } from "../../services/search/places.service";
import { handle } from "../handle";

/** Finding stores: the bundled list, a file, an address. */
export function registerFindingHandlers(): void {
  handle(IPC.catalogue, () => readCatalogue());
  handle(IPC.sampleCatalogue, (request) => sampleCatalogue(request));
  handle(IPC.parseCsv, ({ content, overrides }) =>
    parseStoreCsv(content, overrides),
  );
  // Read in a separate process: a crafted workbook cannot hang the app.
  handle(IPC.parseXlsx, ({ base64, overrides }) =>
    parseStoreXlsx(base64, overrides),
  );
  handle(IPC.geocode, ({ query }) => geocode(query));
  handle(IPC.placesAutocomplete, ({ query, near }) =>
    placesAutocomplete(query, near),
  );
}
