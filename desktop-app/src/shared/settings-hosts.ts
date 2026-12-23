import { isBuiltInEgressUrl } from "./egress-hosts";
import { isLoopbackUrl } from "./llm-config";

/**
 * The servers a settings object names: the AI endpoint, the own tile
 * servers (dated or not) and the own Overpass server. Saving one of these
 * addresses lets the main process send requests there and lets the window
 * load images from it, so a new one is confirmed by the user in the main
 * process before it is saved (ipc/handlers/settings.ts).
 */

interface AddressSettings {
  llm?: { baseUrl?: string | null } | null;
  customTileUrl?: string | null;
  datedImagery?: readonly { url?: string | null }[] | null;
  overpassUrl?: string | null;
}

function hostOf(address: string | null | undefined): string | null {
  if (!address) return null;
  try {
    const url = new URL(address.trim());
    if (url.protocol !== "https:" && url.protocol !== "http:") return null;
    // This computer and the services built into the app are no new way out.
    if (isLoopbackUrl(url.href) || isBuiltInEgressUrl(url.href)) return null;
    return url.host.toLowerCase();
  } catch {
    return null;
  }
}

/** Hosts (with a port, if any) beyond this computer and the built-in services. */
export function settingsHosts(settings: AddressSettings): string[] {
  const hosts = [
    settings.llm?.baseUrl,
    settings.customTileUrl,
    ...(settings.datedImagery ?? []).map((entry) => entry.url),
    settings.overpassUrl,
  ].flatMap((address) => hostOf(address) ?? []);
  return [...new Set(hosts)].sort();
}

/** The hosts `update` would add to those `current` already names. */
export function newSettingsHosts(
  current: AddressSettings,
  update: AddressSettings,
): string[] {
  const known = new Set(settingsHosts(current));
  return settingsHosts(update).filter((host) => !known.has(host));
}
