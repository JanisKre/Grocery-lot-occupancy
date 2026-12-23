import { useEffect, useRef, useState } from "react";
import type { Language } from "@shared/types";
import { cn } from "@renderer/lib/utils";
import { demoUrl, readDemoMessage, type Scene } from "./protocol";

/** Height until a scene says its own, so that little moves when it does. */
const FIRST_HEIGHT: Record<Scene, number> = {
  app: 900,
  count: 600,
  compare: 420,
  link: 780,
};

/** If a scene never reports, it is shown after this long all the same. */
const PATIENCE_MS = 5_000;

/**
 * A part of the app in a frame of its own: its dialogs, styles and address
 * stay inside, and the page can load without it. Scenes further down load
 * when they come near.
 */
export function LiveDemo({
  scene,
  lang,
  theme,
  title,
  loading,
}: Readonly<{
  scene: Scene;
  lang: Language;
  theme: "light" | "dark";
  /** Names the frame for screen readers. */
  title: string;
  loading: string;
}>): React.JSX.Element {
  const src = demoUrl(scene, lang, theme);
  const frame = useRef<HTMLIFrameElement>(null);
  const [ready, setReady] = useState<string | null>(null);
  const [height, setHeight] = useState(FIRST_HEIGHT[scene]);
  const shown = ready === src;

  useEffect(() => {
    const onMessage = (event: MessageEvent): void => {
      if (
        event.origin !== window.location.origin ||
        event.source !== frame.current?.contentWindow
      )
        return;
      const message = readDemoMessage(event.data);
      if (message?.type === "glo-demo-ready") setReady(src);
      if (message?.type === "glo-demo-size") setHeight(message.height);
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [src]);

  return (
    <div
      className="relative overflow-hidden rounded-xl border bg-card shadow-sm"
      // The border is part of the box.
      style={{ height: height + 2 }}
    >
      {!shown && (
        <p
          className="absolute inset-0 flex items-center justify-center text-sm text-muted-foreground"
          role="status"
        >
          {loading}
        </p>
      )}
      <iframe
        key={src}
        ref={frame}
        src={src}
        title={title}
        loading="lazy"
        onLoad={() => window.setTimeout(() => setReady(src), PATIENCE_MS)}
        className={cn(
          "absolute inset-0 size-full transition-opacity duration-300",
          !shown && "opacity-0",
        )}
      />
    </div>
  );
}
