import type { Language } from "@shared/types";
import { LANGUAGES } from "./language";

/** What the page and the demo in its frames say to each other. */

export const SCENES = ["app", "count", "compare", "link"] as const;
export type Scene = (typeof SCENES)[number];

export type DemoMessage =
  /** The scene shows its data. */
  | { type: "glo-demo-ready" }
  /** The height it needs, in pixels. */
  | { type: "glo-demo-size"; height: number };

/** A frame is never higher than this, whatever it asks for. */
export const MAX_HEIGHT = 1_600;

export function readDemoMessage(data: unknown): DemoMessage | null {
  const message = data as Partial<Record<"type" | "height", unknown>> | null;
  if (message?.type === "glo-demo-ready") return { type: "glo-demo-ready" };
  if (message?.type === "glo-demo-size" && typeof message.height === "number")
    return {
      type: "glo-demo-size",
      height: Math.min(Math.max(Math.ceil(message.height), 200), MAX_HEIGHT),
    };
  return null;
}

export function demoUrl(scene: Scene, lang: Language, theme: string): string {
  return `./demo/?${new URLSearchParams({ scene, lang, theme })}`;
}

/** The scene and language of a demo address; unknown ones get the default. */
export function readDemoQuery(search: string): {
  scene: Scene;
  lang: Language;
  dark: boolean;
} {
  const query = new URLSearchParams(search);
  return {
    scene: SCENES.find((s) => s === query.get("scene")) ?? "app",
    lang: LANGUAGES.find((l) => l === query.get("lang")) ?? "en",
    dark: query.get("theme") === "dark",
  };
}
