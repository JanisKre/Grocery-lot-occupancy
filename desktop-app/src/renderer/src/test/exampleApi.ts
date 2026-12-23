import { analyse, type AnalysisInput } from "@shared/analysis/assemble";
import { buildExample } from "@shared/analysis/example";
import { exampleOutcomes } from "@shared/analysis/outcome-example";
import { outcomeLinks } from "@shared/analysis/outcome-links";
import { storeOccupancy } from "@shared/analysis/occupancy";
import {
  HELD_OUT_FROM,
  type AnalysisQuery,
  type StudyStatus,
  type Watchlist,
} from "@shared/types";

const example = buildExample();

/** The synthetic example, or the same figures treated as measured ones. */
export function exampleInput(
  change: Partial<AnalysisInput> = {},
): AnalysisInput {
  return { ...example, ...change };
}

export function exampleWatchlist(input: AnalysisInput): Watchlist {
  return {
    id: "w1",
    name: "Example",
    createdAt: input.now,
    updatedAt: input.now,
    synthetic: input.synthetic,
    stores: [...input.stores],
  };
}

export const EXAMPLE_QUERY: AnalysisQuery = {
  watchlistId: "w1",
  window: "announcement",
  knowledge: "hindsight",
  includeHeldOut: false,
};

/** The analysis part of the preload API, answered from `input`. */
export function analysisApi(input: AnalysisInput): Partial<Window["api"]> {
  const opened = new Set(input.opened);
  // One analysis per question, however many calls ask it.
  const answers = new Map<string, ReturnType<typeof analyse>>();
  const run = (query: AnalysisQuery): ReturnType<typeof analyse> => {
    const key = JSON.stringify([query, [...opened]]);
    const answer = answers.get(key) ?? analyse({ ...input, opened }, query);
    answers.set(key, answer);
    return answer;
  };
  const status = (): StudyStatus => ({
    heldOutFrom: HELD_OUT_FROM,
    opened: [...opened],
    events: [],
    specification: input.specification,
  });
  return {
    analysisOverview: async (query) => run(query).overview(),
    analysisChain: async ({ ticker, ...query }) => run(query).chain(ticker),
    analysisQuarter: async ({ ticker, periodEnd, ...query }) =>
      run(query).quarter(ticker, periodEnd),
    storeOccupancy: async () =>
      input.stores.map((store) =>
        storeOccupancy(
          store,
          input.scenes.get(store.id) ?? [],
          input.instrument,
        ),
      ),
    outcomeStatus: async () => [],
    outcomeLinks: async ({ ticker, ...query }) =>
      outcomeLinks(
        {
          synthetic: input.synthetic,
          quarters: run({ ...query, window: "announcement" }).overview()
            .quarters,
          outcomes: exampleOutcomes(
            run({
              watchlistId: query.watchlistId,
              window: "announcement",
              knowledge: "hindsight",
              includeHeldOut: false,
            }).overview().quarters,
            input.now,
          ),
          opened,
          includeHeldOut: query.includeHeldOut,
          marketAdjusted: input.market != null,
          measure: query.measure ?? "fill",
        },
        ticker,
      ),
    studyStatus: async () => status(),
    openHeldOut: async (tickers: string[]) => {
      tickers.forEach((ticker) => opened.add(ticker));
      return status();
    },
  };
}
