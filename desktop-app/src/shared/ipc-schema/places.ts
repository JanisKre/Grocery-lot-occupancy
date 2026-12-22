/** Address search: suggestions from OpenStreetMap while typing. */
import { z } from "zod";

export const PlaceSuggestionSchema = z.object({
  label: z.string(),
  lat: z.number().min(-90).max(90),
  lon: z.number().min(-180).max(180),
  /** Name of the shop where the hit is one, e.g. "Kroger". */
  name: z.string().optional(),
  /** The parts the store form fills in. */
  address: z.string().optional(),
  state: z.string().nullable(),
  postcode: z.string().optional(),
  osm: z.string().optional(),
  /** The street was not found; the point may lie off the store. */
  approximate: z.boolean().optional(),
});
export type PlaceSuggestion = z.infer<typeof PlaceSuggestionSchema>;
