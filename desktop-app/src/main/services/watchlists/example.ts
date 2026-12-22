import type { AnalysisInput } from "@shared/analysis/assemble";
import { buildExample } from "@shared/analysis/example";

let built: AnalysisInput | null = null;

/** The synthetic example, built once: the same in every installation. */
export function example(): AnalysisInput {
  built ??= buildExample();
  return built;
}
