import type { Language } from "@shared/types";

/** The few words the demo adds to the app's own texts. */
export const DEMO_TEXTS: Record<
  Language,
  {
    unavailable: string;
    pages: string;
    /** Above the chart that shows the fill alone. */
    compare: string;
    compareText: string;
  }
> = {
  en: {
    unavailable: "This works in the app, not in the demo.",
    pages: "Pages",
    compare: "{{chain}}: parking lots",
    compareText: "How much fuller the same lots were than a year earlier",
  },
  de: {
    unavailable: "Das geht in der App, nicht in der Demo.",
    pages: "Seiten",
    compare: "{{chain}}: Parkplätze",
    compareText: "Wie viel voller dieselben Parkplätze waren als im Vorjahr",
  },
  fr: {
    unavailable:
      "Cela fonctionne dans l’application, pas dans la démonstration.",
    pages: "Pages",
    compare: "{{chain}} : parkings",
    compareText:
      "De combien les mêmes parkings étaient plus pleins qu’un an plus tôt",
  },
};
