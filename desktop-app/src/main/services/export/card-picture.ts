import type { WebContents } from "electron";
import { z } from "zod";
import { PICTURE_ATTRIBUTE } from "@shared/constants";

/**
 * A picture of one card of the page, whole and alone. The page marks the
 * card; for the shot everything else is hidden and the viewport is made as
 * tall as the card (DevTools protocol), whatever the size of the window.
 */

const CARD = `[${PICTURE_ATTRIBUTE}]`;
/** Pixels per CSS pixel, so that small print stays legible. */
export const PICTURE_SCALE = 2;
/** Tallest card, CSS pixels: a graphics card's limit at this scale. */
const MAX_HEIGHT = 8_000;
/** Time for the charts to follow a new size. */
const SETTLE_MS = 250;

/**
 * The card leaves its scroll containers and lies at the top left. Ancestors
 * must neither clip nor move it; all that is not around it or in it (menus,
 * dialogs, messages) is hidden.
 */
const pictureCss = (width: number): string => `
  :has(${CARD}) {
    transform: none !important; translate: none !important;
    scale: none !important; rotate: none !important;
    filter: none !important; backdrop-filter: none !important;
    perspective: none !important; contain: none !important;
    container-type: normal !important; will-change: auto !important;
    overflow: visible !important; opacity: 1 !important;
    animation: none !important; transition: none !important;
  }
  body *:not(:has(${CARD}), ${CARD}, ${CARD} *) { visibility: hidden !important; }
  ${CARD} {
    position: fixed !important; inset: 0 auto auto 0 !important;
    box-sizing: border-box !important;
    width: ${width}px !important; max-height: none !important;
    margin: 0 !important; z-index: 2147483647 !important;
  }`;

const DocumentSchema = z.object({ root: z.object({ nodeId: z.number() }) });
const NodesSchema = z.object({ nodeIds: z.array(z.number()) });
/** The border box: x and y of its four corners. */
const BoxSchema = z.object({
  model: z.object({ border: z.array(z.number()).length(8) }),
});
const PictureSchema = z.object({ data: z.string().min(1) });

/** Null: the page marked no card, or more than one. */
export async function cardPicture(
  contents: WebContents,
): Promise<Buffer | null> {
  const { debugger: devtools } = contents;
  devtools.attach("1.3");
  let css: string | null = null;
  try {
    const { root } = DocumentSchema.parse(
      await devtools.sendCommand("DOM.getDocument", { depth: 0 }),
    );
    const { nodeIds } = NodesSchema.parse(
      await devtools.sendCommand("DOM.querySelectorAll", {
        nodeId: root.nodeId,
        selector: CARD,
      }),
    );
    if (nodeIds.length !== 1) return null;
    const measure = async (): Promise<{ width: number; height: number }> => {
      const { model } = BoxSchema.parse(
        await devtools.sendCommand("DOM.getBoxModel", { nodeId: nodeIds[0] }),
      );
      const [left, top, , , right, bottom] = model.border;
      return {
        width: Math.ceil(right - left),
        height: Math.min(MAX_HEIGHT, Math.ceil(bottom - top)),
      };
    };
    const settle = (): Promise<void> =>
      new Promise((resolve) => setTimeout(resolve, SETTLE_MS));

    const { width } = await measure();
    css = await contents.insertCSS(pictureCss(width));
    let { height } = await measure();
    // A card with a height in parts of the window's grows with it once.
    for (let round = 0; round < 2; round++) {
      await devtools.sendCommand("Emulation.setDeviceMetricsOverride", {
        width,
        height,
        deviceScaleFactor: PICTURE_SCALE,
        mobile: false,
      });
      await settle();
      const now = await measure();
      if (now.height === height) break;
      height = now.height;
    }
    const { data } = PictureSchema.parse(
      await devtools.sendCommand("Page.captureScreenshot", {
        format: "png",
        clip: { x: 0, y: 0, width, height, scale: 1 },
      }),
    );
    return Buffer.from(data, "base64");
  } finally {
    // The window may have been closed meanwhile.
    if (!contents.isDestroyed()) {
      if (css) await contents.removeInsertedCSS(css).catch(() => undefined);
      if (devtools.isAttached()) {
        await devtools
          .sendCommand("Emulation.clearDeviceMetricsOverride")
          .catch(() => undefined);
        devtools.detach();
      }
    }
  }
}
