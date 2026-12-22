/**
 * Rows of the settings table that hold encrypted keys, by the start of
 * their name. They belong to this computer: a backup leaves them out, and a
 * restored one takes them over from the database it replaces.
 */
export const LLM_KEY_PREFIX = "llm.apikey.";
export const PRICE_KEY_PREFIX = "prices.apikey.";

/** SQL condition on `key` for these rows. */
export const IS_SECRET = [LLM_KEY_PREFIX, PRICE_KEY_PREFIX]
  .map((prefix) => `substr(key, 1, ${prefix.length}) = '${prefix}'`)
  .join(" OR ");
