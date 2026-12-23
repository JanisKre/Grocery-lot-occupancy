import { IPC } from "@shared/ipc-channels";
import {
  importOutcomes,
  outcomeLinksOf,
  outcomeStatus,
  previewOutcomes,
  removeOutcomes,
} from "../../services/outcomes/outcomes.service";
import { proposeOutcomes } from "../../services/outcomes/propose.service";
import { handle } from "../handle";

/** What the chains reported, and fill against each of it. */
export function registerOutcomeHandlers(): void {
  handle(IPC.outcomeStatus, () => outcomeStatus());
  handle(IPC.previewOutcomeFile, ({ content }) => previewOutcomes(content));
  handle(IPC.importOutcomeFile, (request) => importOutcomes(request));
  handle(IPC.removeOutcomes, ({ ticker }) => removeOutcomes(ticker));
  handle(IPC.proposeOutcomes, (request) => proposeOutcomes(request));
  handle(IPC.outcomeLinks, (request) => outcomeLinksOf(request));
}
