import { useEffect, useState } from "react";
import { ArrowDown, ArrowUpRight, Moon, Sun } from "lucide-react";
import type { Language } from "@shared/types";
import { AppLogo } from "@renderer/components/common/AppLogo";
import { LotDrawing } from "@renderer/components/stores/LotDrawing";
import { useTheme } from "@renderer/components/theme/ThemeProvider";
import { Button } from "@renderer/components/ui/button";
import {
  ToggleGroup,
  ToggleGroupItem,
} from "@renderer/components/ui/toggle-group";
import {
  initialLanguage,
  LANGUAGE_NAMES,
  LANGUAGES,
  storeLanguage,
} from "./language";
import { APP_NAME, LINKS, REPOSITORY } from "./links";
import { LiveDemo } from "./LiveDemo";
import { TEXTS, type Finding, type SiteTexts, type StepScene } from "./texts";

const STEPS: readonly StepScene[] = ["count", "compare", "link"];
const FINDINGS: ReadonlyArray<[Finding, string]> = [
  ["density", LINKS.density],
  ["delay", LINKS.density],
  ["radar", LINKS.radar],
  ["detector", LINKS.detector],
];
const COMMANDS = [
  `git clone ${REPOSITORY}.git`,
  "cd Grocery-lot-occupancy/desktop-app",
  "npm ci",
  "npm run rebuild",
  "npm run dev",
].join("\n");

const WIDTH = "mx-auto w-full max-w-6xl px-4 sm:px-6";
const HEADING =
  "text-2xl font-semibold tracking-tight text-balance sm:text-3xl";

function TextLink({
  href,
  children,
}: Readonly<{ href: string; children: React.ReactNode }>): React.JSX.Element {
  return (
    <a
      href={href}
      className="rounded-sm text-primary underline underline-offset-4 outline-none hover:no-underline focus-visible:ring-2 focus-visible:ring-ring"
    >
      {children}
    </a>
  );
}

function Header({
  t,
  lang,
  onLang,
}: Readonly<{
  t: SiteTexts;
  lang: Language;
  onLang: (lang: Language) => void;
}>): React.JSX.Element {
  const { resolvedTheme, setTheme } = useTheme();
  const dark = resolvedTheme === "dark";
  return (
    <header className="sticky top-0 z-10 border-b bg-background">
      <div className={`${WIDTH} flex h-14 items-center gap-2`}>
        <a
          href="#top"
          className="flex items-center gap-2 rounded-sm font-semibold outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <AppLogo />
          <span className="max-sm:sr-only">{APP_NAME}</span>
        </a>
        <nav aria-label={t.nav.label} className="ml-4 hidden gap-1 md:flex">
          {(["steps", "findings", "start"] as const).map((id) => (
            <Button key={id} variant="ghost" size="sm" asChild>
              <a href={`#${id}`}>{t.nav[id]}</a>
            </Button>
          ))}
        </nav>
        <ToggleGroup
          type="single"
          size="sm"
          variant="outline"
          className="ml-auto"
          value={lang}
          aria-label={t.language}
          onValueChange={(value) => {
            if (value) onLang(value as Language);
          }}
        >
          {LANGUAGES.map((value) => (
            <ToggleGroupItem
              key={value}
              value={value}
              aria-label={LANGUAGE_NAMES[value]}
              className="px-2.5 uppercase"
            >
              {value}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={dark ? t.toLight : t.toDark}
          title={dark ? t.toLight : t.toDark}
          onClick={() => setTheme(dark ? "light" : "dark")}
        >
          {dark ? <Sun /> : <Moon />}
        </Button>
      </div>
    </header>
  );
}

/** The question of the app as a picture: the same lot, a year apart. */
function LotComparison({
  t,
  lang,
}: Readonly<{ t: SiteTexts["drawing"]; lang: Language }>): React.JSX.Element {
  const percent = new Intl.NumberFormat(lang, { style: "percent" });
  return (
    <figure className="space-y-3">
      <div className="grid grid-cols-2 gap-3">
        {(
          [
            [t.before, 48],
            [t.now, 61],
          ] as const
        ).map(([label, fill]) => (
          <div
            key={label}
            className="overflow-hidden rounded-xl border bg-card shadow-sm"
          >
            <LotDrawing fill={fill} marked className="aspect-[8/5] w-full" />
            <p className="px-3 py-2 text-sm">
              <span className="block text-muted-foreground">{label}</span>
              <span className="tabular text-lg font-semibold">
                {percent.format(fill / 100)} {t.full}
              </span>
            </p>
          </div>
        ))}
      </div>
      <figcaption className="flex flex-wrap justify-between gap-x-4 text-sm">
        <span className="tabular font-medium text-primary">{t.change}</span>
        <span className="text-muted-foreground">{t.note}</span>
      </figcaption>
    </figure>
  );
}

function Hero({
  t,
  lang,
}: Readonly<{ t: SiteTexts; lang: Language }>): React.JSX.Element {
  return (
    <section
      id="top"
      className={`${WIDTH} grid items-center gap-10 py-14 md:py-20 lg:grid-cols-2`}
    >
      <div className="space-y-6">
        <h1 className="text-4xl font-semibold tracking-tight text-balance sm:text-5xl">
          {t.title}
        </h1>
        <p className="max-w-[60ch] text-lg text-pretty text-muted-foreground">
          {t.intro}
        </p>
        <div className="flex flex-wrap gap-3">
          <Button size="lg" asChild>
            <a href="#demo">
              {t.tryIt}
              <ArrowDown />
            </a>
          </Button>
          <Button size="lg" variant="outline" asChild>
            <a href={REPOSITORY}>
              {t.source}
              <ArrowUpRight />
            </a>
          </Button>
        </div>
        <p className="max-w-[60ch] text-sm text-pretty text-muted-foreground">
          {t.facts}
        </p>
      </div>
      <LotComparison t={t.drawing} lang={lang} />
    </section>
  );
}

function Findings({ t }: Readonly<{ t: SiteTexts }>): React.JSX.Element {
  return (
    <section id="findings" className="scroll-mt-14 border-t bg-muted/40">
      <div className={`${WIDTH} space-y-8 py-14 md:py-20`}>
        <div className="max-w-[65ch] space-y-3">
          <h2 className={HEADING}>{t.findingsTitle}</h2>
          <p className="text-pretty text-muted-foreground">
            {t.findingsText}{" "}
            <TextLink href={LINKS.specification}>{t.specification}</TextLink>
          </p>
        </div>
        <ul className="grid gap-x-12 gap-y-8 sm:grid-cols-2">
          {FINDINGS.map(([key, href]) => {
            const { figure, title, text } = t.findings[key];
            return (
              <li key={key} className="space-y-2 border-t pt-4">
                <h3>
                  <span className="tabular block text-3xl font-semibold tracking-tight text-primary">
                    {figure}
                  </span>
                  <span className="font-medium">{title}</span>
                </h3>
                <p className="text-sm text-pretty text-muted-foreground">
                  {text}{" "}
                  <TextLink href={href}>
                    {t.more}
                    <span className="sr-only">: {title}</span>
                  </TextLink>
                </p>
              </li>
            );
          })}
        </ul>
      </div>
    </section>
  );
}

function Start({ t }: Readonly<{ t: SiteTexts }>): React.JSX.Element {
  return (
    <section id="start" className="scroll-mt-14 border-t">
      <div className={`${WIDTH} grid gap-10 py-14 md:py-20 lg:grid-cols-2`}>
        <div className="min-w-0 space-y-4">
          <h2 className={HEADING}>{t.startTitle}</h2>
          <p className="max-w-[60ch] text-pretty text-muted-foreground">
            {t.startText}
          </p>
          <pre
            // Scrolls sideways on a phone, so the keyboard has to reach it.
            // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex
            tabIndex={0}
            aria-label={t.commands}
            role="region"
            className="overflow-x-auto rounded-lg border bg-muted/40 p-4 text-sm"
          >
            <code>{COMMANDS}</code>
          </pre>
        </div>
        <div className="space-y-4">
          <h3 className="text-lg font-semibold">{t.brings}</h3>
          <ul className="list-disc space-y-3 pl-5 text-pretty marker:text-primary">
            {t.bringsList.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        </div>
      </div>
    </section>
  );
}

function Footer({
  t,
}: Readonly<{ t: SiteTexts["footer"] }>): React.JSX.Element {
  return (
    <footer className="border-t">
      <div
        className={`${WIDTH} flex flex-wrap justify-between gap-x-8 gap-y-2 py-6 text-sm text-muted-foreground`}
      >
        <p>{t.advice}</p>
        <p>
          {t.stores}{" "}
          <TextLink href={LINKS.openStreetMap}>
            © OpenStreetMap contributors (ODbL)
          </TextLink>{" "}
          {t.and} <TextLink href={LINKS.allThePlaces}>All The Places</TextLink>{" "}
          (CC0)
        </p>
        <p>
          <TextLink href={LINKS.license}>{t.license}</TextLink>
        </p>
      </div>
    </footer>
  );
}

/** The project website: the question, live demos, findings, how to run it. */
export function App(): React.JSX.Element {
  const [lang, setLang] = useState(initialLanguage);
  const { resolvedTheme: theme } = useTheme();
  const t = TEXTS[lang];
  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);

  return (
    <>
      <Header
        t={t}
        lang={lang}
        onLang={(next) => {
          storeLanguage(next);
          setLang(next);
        }}
      />
      <main>
        <Hero t={t} lang={lang} />
        <section id="demo" className="scroll-mt-14 border-t bg-muted/40">
          <div className={`${WIDTH} space-y-6 py-14 md:py-20`}>
            <div className="max-w-[70ch] space-y-3">
              <h2 className={HEADING}>{t.demo.title}</h2>
              <p className="text-pretty text-muted-foreground">{t.demo.note}</p>
            </div>
            <LiveDemo
              scene="app"
              lang={lang}
              theme={theme}
              title={`${t.demo.frame}: ${APP_NAME}`}
              loading={t.demo.loading}
            />
          </div>
        </section>
        <section id="steps" className="scroll-mt-14 border-t">
          <div className={`${WIDTH} py-14 md:py-20`}>
            <h2 className={HEADING}>{t.stepsTitle}</h2>
            <ol className="mt-10 space-y-16">
              {STEPS.map((scene, index) => {
                const { title, text, hint } = t.steps[scene];
                return (
                  <li
                    key={scene}
                    className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)] lg:gap-12"
                  >
                    <div className="max-w-[60ch] space-y-3">
                      <h3 className="text-xl font-semibold tracking-tight">
                        <span className="tabular mr-3 text-primary">
                          {index + 1}
                        </span>
                        {title}
                      </h3>
                      <p className="text-pretty text-muted-foreground">
                        {text}
                      </p>
                      <p className="text-sm font-medium text-pretty">{hint}</p>
                    </div>
                    <LiveDemo
                      scene={scene}
                      lang={lang}
                      theme={theme}
                      title={`${t.demo.frame}: ${title}`}
                      loading={t.demo.loading}
                    />
                  </li>
                );
              })}
            </ol>
          </div>
        </section>
        <Findings t={t} />
        <Start t={t} />
      </main>
      <Footer t={t.footer} />
    </>
  );
}
