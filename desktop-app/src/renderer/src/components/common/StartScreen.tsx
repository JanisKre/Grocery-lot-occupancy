import { useState } from "react";
import {
  ArrowRight,
  CirclePlay,
  Loader2,
  Search,
  Store,
  type LucideIcon,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import { STUDY_SEED } from "@shared/types";
import { LotDrawing } from "@renderer/components/stores/LotDrawing";
import { useAddStores } from "@renderer/components/stores/useAddStores";
import { Button } from "@renderer/components/ui/button";
import { countingTime, DENSEST_CHAIN } from "@renderer/lib/imageryDensity";
import { num } from "@renderer/lib/format";
import { notify } from "@renderer/lib/notify";
import { useViewStore } from "@renderer/store/viewStore";
import {
  useWatchlistStore,
  type NewStore,
} from "@renderer/store/watchlistStore";

/** Stores of the trial: enough to see how it works, done in about an hour. */
const TRIAL_STORES = 30;

/** A bar of last year's fill beside this year's. */
function YearBars(): React.JSX.Element {
  const { t } = useTranslation();
  const bars = [
    { label: t("start.lastYear"), height: 44, opacity: 0.45 },
    { label: t("start.thisYear"), height: 62, opacity: 1 },
  ];
  return (
    <svg viewBox="0 0 160 100" className="h-full w-full" aria-hidden>
      {bars.map(({ label, height, opacity }, index) => (
        <g key={label}>
          <rect
            x={34 + index * 54}
            y={78 - height}
            width={38}
            height={height}
            rx={2}
            fill="var(--chart-1)"
            opacity={opacity}
          />
          <text
            x={53 + index * 54}
            y={93}
            textAnchor="middle"
            fontSize={11}
            className="fill-muted-foreground"
          >
            {label}
          </text>
        </g>
      ))}
    </svg>
  );
}

/** A share price with the day of the report. */
function ShareLine(): React.JSX.Element {
  const { t } = useTranslation();
  return (
    <svg viewBox="0 0 160 100" className="h-full w-full" aria-hidden>
      <path
        d="M10 60L24 55L38 62L52 57L66 61L80 56L92 58L98 38L112 35L126 39L148 30"
        fill="none"
        stroke="var(--chart-2)"
        strokeWidth={2.5}
        strokeLinejoin="round"
      />
      <path d="M95 14v64" stroke="var(--chart-2)" strokeDasharray="3 3" />
      <text
        x={95}
        y={93}
        textAnchor="middle"
        fontSize={11}
        className="fill-muted-foreground"
      >
        {t("start.report")}
      </text>
    </svg>
  );
}

/** One of the ways in: what it is, what it takes, one button. */
function Choice({
  icon: Icon,
  title,
  text,
  action,
  primary = false,
  busy,
  onClick,
}: Readonly<{
  icon: LucideIcon;
  title: string;
  text: string;
  action: string;
  primary?: boolean;
  /** Something is starting; `this`: it is this one. */
  busy: false | "this" | "other";
  onClick: () => void;
}>): React.JSX.Element {
  return (
    <li className="flex flex-col gap-2 rounded-lg border bg-card p-4">
      <h3 className="flex items-center gap-2 text-sm font-semibold">
        <Icon className="size-4 text-primary" aria-hidden />
        {title}
      </h3>
      <p className="flex-1 text-sm text-muted-foreground">{text}</p>
      <Button
        variant={primary ? "default" : "outline"}
        disabled={busy !== false}
        onClick={onClick}
      >
        {busy === "this" && <Loader2 className="animate-spin" />}
        {action}
      </Button>
    </li>
  );
}

/**
 * What the app shows without stores: the question, how it is answered in
 * four small pictures, and three ways in.
 */
export function StartScreen(): React.JSX.Element {
  const { t } = useTranslation();
  const openExample = useWatchlistStore((s) => s.openExample);
  const setView = useViewStore((s) => s.set);
  const { add } = useAddStores();
  const [busy, setBusy] = useState<"example" | "trial" | null>(null);

  async function run(
    what: "example" | "trial",
    action: () => Promise<unknown>,
  ): Promise<void> {
    setBusy(what);
    try {
      await action();
    } catch (error) {
      notify.failed(error);
    } finally {
      setBusy(null);
    }
  }

  async function trial(): Promise<void> {
    const { stores } = await window.api.sampleCatalogue({
      tickers: [DENSEST_CHAIN],
      perChain: TRIAL_STORES,
      states: null,
      seed: STUDY_SEED,
      room: TRIAL_STORES,
    });
    await add(stores as NewStore[], t("start.trialName"));
  }

  const { from, to } = countingTime(TRIAL_STORES);
  const steps: Array<{ key: string; picture: React.JSX.Element }> = [
    {
      key: "images",
      picture: <LotDrawing fill={48} className="h-full w-full" />,
    },
    {
      key: "cars",
      picture: <LotDrawing fill={48} marked className="h-full w-full" />,
    },
    { key: "change", picture: <YearBars /> },
    { key: "share", picture: <ShareLine /> },
  ];
  const stateOf = (
    what: "example" | "trial" | "own",
  ): false | "this" | "other" =>
    busy != null && (busy === what ? "this" : "other");

  return (
    <div className="mx-auto flex min-h-full max-w-5xl flex-col justify-center gap-7 p-6">
      <div className="space-y-1.5">
        <h2 className="text-2xl leading-snug font-semibold text-balance">
          {t("start.question")}
        </h2>
        <p className="text-sm text-muted-foreground">{t("start.how")}</p>
      </div>
      <ol className="grid grid-cols-4 gap-6" aria-label={t("tile.label")}>
        {steps.map(({ key, picture }, index) => (
          <li key={key} className="relative space-y-2">
            <div className="h-28 overflow-hidden rounded-lg border bg-card">
              {picture}
            </div>
            <p className="text-sm">
              <span className="font-semibold">{num(index + 1)}.</span>{" "}
              {t(`start.step.${key}`)}
            </p>
            {index < steps.length - 1 && (
              <ArrowRight
                className="absolute top-12 -right-5 size-4 text-muted-foreground"
                aria-hidden
              />
            )}
          </li>
        ))}
      </ol>
      <ul className="grid grid-cols-3 gap-4">
        <Choice
          icon={CirclePlay}
          title={t("start.example")}
          text={t("start.exampleText")}
          action={t("start.exampleAction")}
          primary
          busy={stateOf("example")}
          onClick={() => void run("example", openExample)}
        />
        <Choice
          icon={Store}
          title={t("start.trial")}
          text={t("start.trialText", {
            stores: num(TRIAL_STORES),
            from: num(from),
            to: num(to),
          })}
          action={t("start.trialAction")}
          busy={stateOf("trial")}
          onClick={() => void run("trial", trial)}
        />
        <Choice
          icon={Search}
          title={t("start.own")}
          text={t("start.ownText")}
          action={t("start.ownAction")}
          busy={stateOf("own")}
          onClick={() => setView({ addStores: "chains" })}
        />
      </ul>
      <p className="text-xs text-muted-foreground">
        {t("exploratory.title")} {t("start.note")}
      </p>
    </div>
  );
}
