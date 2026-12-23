import {
  EXAMPLE_ATTRIBUTION,
  EXAMPLE_DETECTOR,
  EXAMPLE_IMAGE_LABEL,
  EXAMPLE_PRICE_SOURCE,
} from "@shared/analysis/example";
import type {
  ExportTableRequest,
  FillBasis,
  Language,
  Limitation,
  ReturnWindow,
} from "@shared/types";

/** Wording of the files and pictures that leave the app. */

type Text = Record<Language, string>;
type RowKind = ExportTableRequest["rows"];

/** Put on every row and picture with a count from Esri's images. */
export const PILOT_ONLY_NOTICE =
  "Esri Wayback: pilot only, not for publication";

/**
 * In the words of the interface (its `limitation` texts; a test compares). The
 * example is named in full: a file is read without the app around it.
 */
export const LIMITATION_TEXT: Record<Limitation, Text> = {
  "synthetic-example": {
    en: "Synthetic example: invented chains, counts and prices",
    de: "Synthetisches Beispiel: erfundene Ketten, Zählungen und Kurse",
    fr: "Exemple synthétique : enseignes, comptages et cours inventés",
  },
  "detector-not-validated-us-satellite": {
    en: "Detector not validated on US satellite images",
    de: "Erkennung nicht auf US-Satellitenbildern validiert",
    fr: "Détecteur non validé sur des images satellite américaines",
  },
  "custom-detector": {
    en: "Own detector, not the released one",
    de: "Eigene Erkennung, nicht die veröffentlichte",
    fr: "Détecteur propre, non publié",
  },
  "no-weekday-adjustment": {
    en: "Not adjusted for weekday and holidays",
    de: "Nicht um Wochentag und Feiertage bereinigt",
    fr: "Non corrigé du jour de la semaine et des jours fériés",
  },
  "day-effects-in-hindsight": {
    en: "Weekday and holiday effects also use images published later",
    de: "Wochentags- und Feiertagseffekte nutzen auch später veröffentlichte Bilder",
    fr: "Les effets du jour et des jours fériés utilisent aussi des images publiées plus tard",
  },
  "esri-pilot-only": {
    en: PILOT_ONLY_NOTICE,
    de: "Esri Wayback: nur Pilot, nicht zur Veröffentlichung",
    fr: "Esri Wayback : pilote seulement, pas pour publication",
  },
  "own-lot-unconfirmed": {
    en: "Own lot not confirmed for some stores",
    de: "Eigener Parkplatz teils nicht bestätigt",
    fr: "Parking propre non confirmé pour certains magasins",
  },
  "outline-unconfirmed": {
    en: "Some outlines not confirmed",
    de: "Umrisse teils nicht bestätigt",
    fr: "Certains contours non confirmés",
  },
  "no-market-series": {
    en: "Share moves not market-adjusted",
    de: "Kursbewegungen nicht marktbereinigt",
    fr: "Variations du cours non ajustées du marché",
  },
  "dividends-not-included": {
    en: "Share moves without dividends",
    de: "Kursbewegungen ohne Dividenden",
    fr: "Variations du cours hors dividendes",
  },
  "specification-not-frozen": {
    en: "Study rules not final yet",
    de: "Regeln der Studie nicht endgültig",
    fr: "Règles de l’étude non définitives",
  },
  "held-out-opened": {
    en: "Held-out period was opened",
    de: "Prüfzeitraum wurde geöffnet",
    fr: "La période réservée a été ouverte",
  },
  "capture-hour-unknown": {
    en: "Capture dates to the day, hour unknown",
    de: "Aufnahmedatum nur auf den Tag genau",
    fr: "Dates au jour près, heure inconnue",
  },
};

export const FILE_TEXT = {
  data: { en: "Data", de: "Daten", fr: "Données" },
  about: { en: "About", de: "Hinweise", fr: "Notes" },
  withheld: {
    en: "Rows withheld because they rest on pilot-only images",
    de: "Zurückgehaltene Zeilen, die auf reinen Pilotbildern beruhen",
    fr: "Lignes retenues car fondées sur des images pilotes",
  },
  noForecast: {
    en: "A link between fill rate and share move is no forecast and no investment advice.",
    de: "Ein Zusammenhang von Auslastung und Kursbewegung ist keine Prognose und keine Anlageberatung.",
    fr: "Un lien entre occupation et variation du cours n’est ni une prévision ni un conseil en placement.",
  },
  sources: { en: "Images", de: "Bilder", fr: "Images" },
  detector: { en: "Detector", de: "Erkennung", fr: "Détecteur" },
  prices: { en: "Prices", de: "Kurse", fr: "Cours" },
  market: { en: "Market series", de: "Marktreihe", fr: "Série du marché" },
  allChains: {
    en: "All chains",
    de: "Alle Handelsketten",
    fr: "Toutes les enseignes",
  },
  measure: {
    en: "Fill of the quarters",
    de: "Auslastung der Quartale",
    fr: "Occupation des trimestres",
  },
  returns: {
    en: "Share move",
    de: "Kursbewegung",
    fr: "Variation du cours",
  },
  notUsed: { en: "not used", de: "nicht verwendet", fr: "non utilisées" },
  hindsight: {
    en: "All images, in hindsight: includes images published after the report",
    de: "Alle Bilder, in Rückschau: enthält Bilder, die erst nach dem Bericht erschienen",
    fr: "Toutes les images, rétrospectif : inclut des images publiées après le rapport",
  },
  known: {
    en: "Known before: only images published before the window begins",
    de: "Vorher bekannt: nur Bilder, die vor Beginn des Fensters veröffentlicht waren",
    fr: "Connues avant : seulement les images publiées avant le début de la fenêtre",
  },
  captured: { en: "captured", de: "aufgenommen", fr: "prises" },
  none: { en: "none", de: "keine", fr: "aucune" },
  specification: {
    en: "Specification",
    de: "Spezifikation",
    fr: "Spécification",
  },
  notFrozen: {
    en: "not frozen",
    de: "nicht eingefroren",
    fr: "non figée",
  },
  computed: { en: "Computed", de: "Berechnet", fr: "Calculé" },
} satisfies Record<string, Text>;

export const WINDOW_TEXT: Record<ReturnWindow, Text> = {
  announcement: {
    en: "around the report (trading days −1 to +1)",
    de: "rund um den Bericht (Handelstage −1 bis +1)",
    fr: "autour du rapport (jours de bourse −1 à +1)",
  },
  runup: {
    en: "before the report (exploratory)",
    de: "vor dem Bericht (explorativ)",
    fr: "avant le rapport (exploratoire)",
  },
  drift: {
    en: "after the report (trading days +2 to +60, exploratory)",
    de: "nach dem Bericht (Handelstage +2 bis +60, explorativ)",
    fr: "après le rapport (jours de bourse +2 à +60, exploratoire)",
  },
  quarter: {
    en: "fiscal quarter (overlaps the images, descriptive)",
    de: "Geschäftsquartal (überlappt die Bilder, beschreibend)",
    fr: "trimestre fiscal (chevauche les images, descriptif)",
  },
};

/** The measure of fill a table or picture was asked for. */
export const MEASURE_TEXT: Record<FillBasis, Text> = {
  fill: { en: "as counted", de: "wie gezählt", fr: "telle que comptée" },
  "day-adjusted": {
    en: "adjusted for weekday and holidays",
    de: "um Wochentag und Feiertage bereinigt",
    fr: "corrigée du jour de la semaine et des jours fériés",
  },
  "scene-adjusted": {
    en: "less the lots of other chains in the same image",
    de: "abzüglich der Parkplätze anderer Ketten im selben Bild",
    fr: "moins les parkings d’autres enseignes dans la même image",
  },
};

export const ROWS_TEXT: Record<RowKind, Text> = {
  quarters: {
    en: "chain-quarters",
    de: "Ketten-Quartale",
    fr: "enseignes-trimestres",
  },
  stores: { en: "stores", de: "Filialen", fr: "magasins" },
  images: { en: "images", de: "Bilder", fr: "images" },
};

/** Column headers: English, German, French. */
export const HEADER_TEXT = {
  ticker: ["Ticker", "Ticker", "Symbole"],
  chain: ["Chain", "Kette", "Enseigne"],
  store: ["Store", "Filiale", "Magasin"],
  storeId: ["Store ID", "Filial-ID", "ID magasin"],
  address: ["Address", "Adresse", "Adresse"],
  state: ["State", "Bundesstaat", "État"],
  postcode: ["ZIP code", "ZIP-Code", "Code ZIP"],
  lat: ["Latitude", "Breite", "Latitude"],
  lon: ["Longitude", "Länge", "Longitude"],
  osm: ["OpenStreetMap object", "OpenStreetMap-Objekt", "Objet OpenStreetMap"],
  lotArea: ["Lot area (m²)", "Parkplatzfläche (m²)", "Surface du parking (m²)"],
  lotSource: ["Lot outline from", "Umriss aus", "Origine du contour"],
  lotDate: ["Lot outline date", "Datum des Umrisses", "Date du contour"],
  lotChecked: ["Outline confirmed", "Umriss bestätigt", "Contour confirmé"],
  ownLot: ["Own lot", "Eigener Parkplatz", "Parking propre"],
  capacity: [
    "Spaces (estimate)",
    "Stellplätze (Schätzung)",
    "Places (estimation)",
  ],
  imagesFound: ["Images found", "Gefundene Bilder", "Images trouvées"],
  imagesUsed: ["Images used", "Verwendete Bilder", "Images utilisées"],
  typicalFill: [
    "Median fill (%)",
    "Median der Auslastung (%)",
    "Occupation médiane (%)",
  ],
  latestDate: ["Latest image", "Neuestes Bild", "Dernière image"],
  latestCount: [
    "Vehicles, latest image",
    "Fahrzeuge, neuestes Bild",
    "Véhicules, dernière image",
  ],
  latestFill: [
    "Fill, latest image (%)",
    "Auslastung, neuestes Bild (%)",
    "Occupation, dernière image (%)",
  ],
  captureDate: ["Capture date", "Aufnahmedatum", "Date de prise de vue"],
  published: ["Published", "Veröffentlicht", "Publiée"],
  count: ["Vehicles", "Fahrzeuge", "Véhicules"],
  countLow: [
    "Vehicles, low (outline edge)",
    "Fahrzeuge, untere Grenze (Umrissrand)",
    "Véhicules, borne basse (contour)",
  ],
  countHigh: [
    "Vehicles, high (outline edge)",
    "Fahrzeuge, obere Grenze (Umrissrand)",
    "Véhicules, borne haute (contour)",
  ],
  handCount: ["Hand count", "Handzählung", "Comptage manuel"],
  fill: ["Fill (%)", "Auslastung (%)", "Occupation (%)"],
  excluded: ["Left out because", "Ausgeschlossen wegen", "Écartée car"],
  tileCoverage: ["Tiles loaded (%)", "Geladene Kacheln (%)", "Tuiles (%)"],
  roofMask: ["Roof mask", "Dachmaske", "Masque des toits"],
  periodEnd: ["Quarter end", "Quartalsende", "Fin du trimestre"],
  previousEnd: ["Previous quarter end", "Ende Vorquartal", "Fin précédente"],
  calendarQuarter: ["Calendar quarter", "Kalenderquartal", "Trimestre civil"],
  heldOut: ["Held out", "Im Prüfzeitraum", "Réservé"],
  level: ["Fill (%)", "Auslastung (%)", "Occupation (%)"],
  levelAgainst: [
    "Fill less the neighbors’ (points)",
    "Auslastung abzüglich der Nachbarn (Punkte)",
    "Occupation moins celle des voisins (points)",
  ],
  measure: ["Fill measured", "Auslastung gemessen", "Occupation mesurée"],
  levelSe: [
    "Fill, standard error",
    "Auslastung, Standardfehler",
    "Occupation, erreur type",
  ],
  levelStores: ["Stores", "Filialen", "Magasins"],
  change: [
    "Change in fill on a year earlier (points)",
    "Veränderung der Auslastung zum Vorjahr (Punkte)",
    "Variation de l’occupation sur un an (points)",
  ],
  changeSe: [
    "Change, standard error",
    "Veränderung, Standardfehler",
    "Variation, erreur type",
  ],
  pairs: ["Same-store pairs", "Filialpaare", "Paires de magasins"],
  changeStatus: ["Status of the change", "Status", "Statut"],
  segmentGap: [
    "Change less segment mean (points)",
    "Veränderung minus Segmentmittel (Punkte)",
    "Variation moins moyenne du segment (points)",
  ],
  reported: ["Report accepted (UTC)", "Bericht (UTC)", "Publication (UTC)"],
  dayZero: ["Day 0", "Tag 0", "Jour 0"],
  window: ["Return window", "Renditefenster", "Fenêtre de rendement"],
  windowFrom: ["Window from", "Fenster von", "Fenêtre du"],
  windowTo: ["Window to", "Fenster bis", "Fenêtre au"],
  returned: ["Return (%)", "Rendite (%)", "Rendement (%)"],
  returnOwn: [
    "Share's own return (%)",
    "Eigene Rendite der Aktie (%)",
    "Rendement propre (%)",
  ],
  marketAdjusted: ["Market-adjusted", "Marktbereinigt", "Corrigé du marché"],
  dividends: [
    "Dividends included",
    "Dividenden enthalten",
    "Dividendes inclus",
  ],
  returnMissing: [
    "No return because",
    "Keine Rendite wegen",
    "Pas de rendement car",
  ],
  inEstimate: [
    "In the chain's estimate",
    "In der Schätzung der Kette",
    "Dans l’estimation de l’enseigne",
  ],
  inPooled: [
    "In the estimate over all chains",
    "In der Schätzung über alle Ketten",
    "Dans l’estimation sur toutes les enseignes",
  ],
  leftOut: [
    "Not in it because",
    "Dort nicht enthalten wegen",
    "Absent de celle-ci car",
  ],
  knowledge: ["Images considered", "Berücksichtigte Bilder", "Images prises"],
  priceSource: ["Price source", "Kursquelle", "Source des cours"],
  priceDate: ["Prices retrieved", "Kurse abgerufen", "Cours obtenus le"],
  marketSource: ["Market series", "Marktreihe", "Série de marché"],
  notes: ["Notes", "Notizen", "Notes"],
  imageSource: ["Image source", "Bildquelle", "Source des images"],
  capturedFrom: ["Captured from", "Aufgenommen von", "Prises du"],
  capturedTo: ["Captured to", "Aufgenommen bis", "Prises au"],
  resolution: ["Resolution (m)", "Auflösung (m)", "Résolution (m)"],
  detector: ["Detector", "Detektor", "Détecteur"],
  threshold: ["Threshold", "Schwelle", "Seuil"],
  specification: ["Specification", "Spezifikation", "Spécification"],
  synthetic: ["Synthetic", "Synthetisch", "Synthétique"],
  computedAt: ["Computed at", "Berechnet am", "Calculé le"],
  limitations: ["Limitations", "Einschränkungen", "Limites"],
  withheld: [
    "Rows of this file withheld (pilot-only images)",
    "Zurückgehaltene Zeilen dieser Datei (reine Pilotbilder)",
    "Lignes retenues dans ce fichier (images pilotes)",
  ],
  notice: ["Notice", "Hinweis", "Avertissement"],
} as const satisfies Record<string, readonly [string, string, string]>;

export type Column = keyof typeof HEADER_TEXT;

const INDEX: Record<Language, 0 | 1 | 2> = { en: 0, de: 1, fr: 2 };

export function headerText(column: Column, locale: Language): string {
  return HEADER_TEXT[column][INDEX[locale]];
}

/** For figures without returns: what only concerns those is left out. */
export function limitsOfCounts(
  limitations: readonly Limitation[],
): Limitation[] {
  return limitations.filter(
    (code) =>
      code !== "no-market-series" &&
      code !== "dividends-not-included" &&
      code !== "held-out-opened",
  );
}

export function limitationsText(
  limitations: readonly Limitation[],
  locale: Language,
): string {
  return limitations.map((code) => LIMITATION_TEXT[code][locale]).join(" | ");
}

/** Names the example gives its sources; every other one is a proper name. */
const EXAMPLE_NAMES: Record<string, Text> = {
  [EXAMPLE_IMAGE_LABEL]: {
    en: "Synthetic image",
    de: "Synthetisches Bild",
    fr: "Image synthétique",
  },
  [EXAMPLE_PRICE_SOURCE]: {
    en: "Synthetic example",
    de: "Synthetisches Beispiel",
    fr: "Exemple synthétique",
  },
  [EXAMPLE_ATTRIBUTION]: {
    en: "Synthetic example, no real place",
    de: "Synthetisches Beispiel, kein echter Ort",
    fr: "Exemple synthétique, aucun lieu réel",
  },
  [EXAMPLE_DETECTOR]: {
    en: "synthetic",
    de: "synthetisch",
    fr: "synthétique",
  },
};

/** The name of an image source, price source or detector. */
export function sourceName(name: string, locale: Language): string {
  return EXAMPLE_NAMES[name]?.[locale] ?? name;
}
