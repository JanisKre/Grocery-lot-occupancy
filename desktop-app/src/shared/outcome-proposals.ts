import { z } from "zod";
import { IsoDaySchema } from "./types/geometry";
import { TickerSchema } from "./types/store";

/**
 * Figures an AI model proposes from the text of an earnings release the user
 * brought (docs/outcomes.md, "Proposals from a release"). A proposal is not
 * a figure of the app: it is shown with the sentence it was read from, the
 * user checks it against the release and copies the rows into their own
 * file, which is imported as before.
 *
 * A proposal is kept only if its quote stands word for word in the release
 * and names the number. The sign is the model's reading ("decreased 1.2 %")
 * and is what the user must check.
 */

/** What a release states; the revenue surprise is computed, never read. */
export const PROPOSAL_MEASURES = ["transactions", "comparable_sales"] as const;
export type ProposalMeasure = (typeof PROPOSAL_MEASURES)[number];

export const RELEASE_MAX_CHARS = 400_000;
const QUOTE_MIN_CHARS = 10;
const QUOTE_MAX_CHARS = 400;
/** As in the outcome file: no growth rate lies outside this. */
const RANGE = [-100, 500] as const;

export const OutcomeProposalRequestSchema = z.object({
  ticker: TickerSchema,
  periodEnd: IsoDaySchema,
  /** The filing the text is from, e.g. 0000104169-24-000105. */
  accession: z.string().regex(/^\d{10}-\d{2}-\d{6}$/),
  text: z.string().min(1).max(RELEASE_MAX_CHARS),
});
export type OutcomeProposalRequest = z.infer<
  typeof OutcomeProposalRequestSchema
>;

export const OutcomeProposalSchema = z.object({
  measure: z.enum(PROPOSAL_MEASURES),
  /** Percent. */
  value: z.number().min(RANGE[0]).max(RANGE[1]),
  /** The words of the release it was read from. */
  quote: z.string().max(QUOTE_MAX_CHARS),
  /** The row for the outcome file. */
  row: z.string().max(200),
});
export type OutcomeProposal = z.infer<typeof OutcomeProposalSchema>;

export const OutcomeProposalsSchema = z.object({
  proposals: z.array(OutcomeProposalSchema).max(PROPOSAL_MEASURES.length),
  /** The header line of the outcome file. */
  header: z.string(),
  /** Characters of the release the model was given, of all it has. */
  readChars: z.number().int().nonnegative(),
  totalChars: z.number().int().nonnegative(),
  model: z.string().max(200),
});
export type OutcomeProposals = z.infer<typeof OutcomeProposalsSchema>;

/** How the model is told to answer; `parseProposals` reads exactly this. */
export const PROPOSAL_GRAMMAR = `transactions | <percent> | <the sentence of the release, word for word>
comparable_sales | <percent> | <the sentence of the release, word for word>
NONE`;

/** Spaces, line breaks and typographic marks made the same on both sides. */
function plain(text: string): string {
  return text
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201c\u201d]/g, '"')
    .replace(/[\u2012-\u2015\u2212]/g, "-")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

/** Whether the quote names the number, whatever its sign or trailing zeros. */
function names(quote: string, value: number): boolean {
  const size = Math.abs(value);
  return [...quote.matchAll(/\d+(?:\.\d+)?/g)].some(
    ([number]) => Number(number) === size,
  );
}

/**
 * The proposals in a model's answer that the release bears out: at most one
 * per measure, the first that holds.
 */
export function parseProposals(
  answer: string,
  release: string,
): Array<Omit<OutcomeProposal, "row">> {
  const source = plain(release);
  const found = new Map<ProposalMeasure, Omit<OutcomeProposal, "row">>();
  for (const line of answer.split(/\r?\n/)) {
    const [name, number, ...rest] = line.split("|").map((part) => part.trim());
    const measure = PROPOSAL_MEASURES.find((m) => m === name?.toLowerCase());
    if (!measure || found.has(measure) || rest.length === 0) continue;
    if (!/^[+-]?\d+(\.\d+)?\s*%?$/.test(number ?? "")) continue;
    const value = Number(number.replace(/\s*%$/, ""));
    if (value < RANGE[0] || value > RANGE[1]) continue;
    const quote = rest
      .join("|")
      .replace(/^["'\u201c]+|["'\u201d]+$/g, "")
      .replace(/\s+/g, " ")
      .trim();
    if (quote.length < QUOTE_MIN_CHARS || quote.length > QUOTE_MAX_CHARS)
      continue;
    if (!source.includes(plain(quote)) || !names(quote, value)) continue;
    found.set(measure, { measure, value, quote });
  }
  return PROPOSAL_MEASURES.flatMap((measure) => found.get(measure) ?? []);
}
