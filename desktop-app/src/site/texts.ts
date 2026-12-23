import type { Language } from "@shared/types";
import type { Scene } from "./protocol";

export type StepScene = Exclude<Scene, "app">;
export type Finding = "density" | "delay" | "radar" | "detector";

export interface SiteTexts {
  nav: { label: string; steps: string; findings: string; start: string };
  language: string;
  toDark: string;
  toLight: string;
  title: string;
  intro: string;
  tryIt: string;
  source: string;
  facts: string;
  drawing: {
    before: string;
    now: string;
    full: string;
    change: string;
    note: string;
  };
  demo: { title: string; note: string; frame: string; loading: string };
  stepsTitle: string;
  steps: Record<StepScene, { title: string; text: string; hint: string }>;
  findingsTitle: string;
  findingsText: string;
  specification: string;
  findings: Record<Finding, { figure: string; title: string; text: string }>;
  more: string;
  startTitle: string;
  startText: string;
  commands: string;
  brings: string;
  bringsList: readonly string[];
  footer: { advice: string; stores: string; and: string; license: string };
}

/**
 * Every text of the website. The figures come from README.md and the notes in
 * research/ and docs/; change them there first.
 */
export const TEXTS: Record<Language, SiteTexts> = {
  en: {
    nav: {
      label: "Page",
      steps: "How it works",
      findings: "Findings",
      start: "Get started",
    },
    language: "Language",
    toDark: "Dark colors",
    toLight: "Light colors",
    title: "Fuller parking lots, rising share price?",
    intro:
      "Grocery Lot Occupancy counts the cars on US store parking lots in dated aerial and satellite images. It compares each store with itself a year earlier and sets the change against the share price around the quarterly report.",
    tryIt: "Try the demo",
    source: "View on GitHub",
    facts:
      "Free and open source. Runs on your own computer, with no account and no server. Not yet released.",
    drawing: {
      before: "A year ago",
      now: "Today",
      full: "full",
      change: "+13 percentage points",
      note: "Drawing with invented figures",
    },
    demo: {
      title: "Try the app",
      note: "This is the app’s own interface, running in your browser on its built-in example. Chains, counts and prices are invented, with a weak link built in on purpose. Nothing you do here is sent anywhere.",
      frame: "Live demo",
      loading: "Loading the demo",
    },
    stepsTitle: "From a parking lot to an answer",
    steps: {
      count: {
        title: "Count the cars",
        text: "The outline of a parking lot comes from OpenStreetMap. The app gets every dated image of it and counts the vehicles inside. Each count keeps its image source, date and resolution.",
        hint: "Step through the images with the arrows. The example has no real places, so a drawing stands in for the photo.",
      },
      compare: {
        title: "Compare with a year ago",
        text: "Each store is compared with itself four quarters earlier, so that season and store size matter less. A quarter counts only if at least 30 stores can be compared.",
        hint: "Click a quarter to see its stores and images.",
      },
      link: {
        title: "Set it against the share",
        text: "Each dot is one quarter: the change in fill, and how the share moved around the report, minus the market. The app says in words whether that points to a link, shows none, or is too little to tell.",
        hint: "Choose another chain or change the calculation.",
      },
    },
    findingsTitle: "What is known so far",
    findingsText:
      "There is no result on real share prices yet. The study writes down its hypotheses and tests before it looks at any.",
    specification: "Read the specification",
    findings: {
      density: {
        figure: "0.3",
        title: "usable images per store and year",
        text: "The free image archive is thin. For many chains the honest answer is “too few images”, and the app says so.",
      },
      delay: {
        figure: "374 days",
        title: "from capture to publication",
        text: "This is the median at 300 sampled stores. Before a report, the images of that quarter are usually not public yet.",
      },
      radar: {
        figure: "−1.3 dB",
        title: "radar echo on closing days",
        text: "Radar satellites see an empty lot: measured at 60 Costco stores (95% interval 1.0 to 1.6 dB lower). Small changes in fill are still lost in the noise.",
      },
      detector: {
        figure: "Open",
        title: "accuracy on US satellite images",
        text: "The vehicle detector was trained on aerial images from Germany at 0.1 m per pixel. How well it counts on US satellite images has not been measured.",
      },
    },
    more: "Read more",
    startTitle: "Run it yourself",
    startText:
      "There is no installer before the first release. Until then the app runs from its source, with Node.js 22 or newer.",
    commands: "Commands",
    brings: "What to expect",
    bringsList: [
      "93,461 US locations of 38 listed chains to choose from, or your own list",
      "One button finds the lots, gets the images and counts; stop and resume at any time",
      "Share prices through your own free key or from a CSV file; the app ships none",
      "English, German and French",
    ],
    footer: {
      advice: "Exploratory. Not investment advice.",
      stores: "Store data:",
      and: "and",
      license: "License: AGPL-3.0",
    },
  },
  de: {
    nav: {
      label: "Seite",
      steps: "So funktioniert es",
      findings: "Erkenntnisse",
      start: "Loslegen",
    },
    language: "Sprache",
    toDark: "Dunkle Farben",
    toLight: "Helle Farben",
    title: "Voller Parkplatz, steigender Kurs?",
    intro:
      "Grocery Lot Occupancy zählt die Autos auf Parkplätzen von US-Filialen in datierten Luft- und Satellitenbildern. Die App vergleicht jede Filiale mit sich selbst ein Jahr zuvor und stellt die Veränderung dem Aktienkurs rund um den Quartalsbericht gegenüber.",
    tryIt: "Demo ausprobieren",
    source: "Auf GitHub ansehen",
    facts:
      "Kostenlos und quelloffen. Läuft auf deinem eigenen Rechner, ohne Konto und ohne Server. Noch nicht veröffentlicht.",
    drawing: {
      before: "Vor einem Jahr",
      now: "Heute",
      full: "voll",
      change: "+13 Prozentpunkte",
      note: "Zeichnung mit erfundenen Zahlen",
    },
    demo: {
      title: "Die App ausprobieren",
      note: "Das ist die echte Oberfläche der App. Sie läuft in deinem Browser mit dem eingebauten Beispiel. Handelsketten, Zählungen und Kurse sind erfunden, mit einem absichtlich eingebauten schwachen Zusammenhang. Nichts, was du hier tust, wird übertragen.",
      frame: "Live-Demo",
      loading: "Demo wird geladen",
    },
    stepsTitle: "Vom Parkplatz zur Antwort",
    steps: {
      count: {
        title: "Autos zählen",
        text: "Der Umriss eines Parkplatzes kommt aus OpenStreetMap. Die App holt jedes datierte Bild davon und zählt die Fahrzeuge darin. Zu jeder Zählung bleiben Bildquelle, Datum und Auflösung gespeichert.",
        hint: "Blättere mit den Pfeilen durch die Bilder. Das Beispiel hat keine echten Orte, deshalb steht eine Zeichnung für das Foto.",
      },
      compare: {
        title: "Mit dem Vorjahr vergleichen",
        text: "Jede Filiale wird mit sich selbst vier Quartale zuvor verglichen. So fallen Jahreszeit und Größe weniger ins Gewicht. Ein Quartal zählt nur, wenn sich mindestens 30 Filialen vergleichen lassen.",
        hint: "Klicke auf ein Quartal, um seine Filialen und Bilder zu sehen.",
      },
      link: {
        title: "Der Aktie gegenüberstellen",
        text: "Jeder Punkt ist ein Quartal: die Veränderung der Auslastung und die Kursbewegung rund um den Bericht, abzüglich des Marktes. Die App sagt in Worten, ob das auf einen Zusammenhang hindeutet, keinen zeigt oder nicht ausreicht.",
        hint: "Wähle eine andere Handelskette oder ändere die Berechnung.",
      },
    },
    findingsTitle: "Was bisher bekannt ist",
    findingsText:
      "Ein Ergebnis zu echten Aktienkursen gibt es noch nicht. Die Studie legt ihre Hypothesen und Tests fest, bevor sie Kurse ansieht.",
    specification: "Spezifikation lesen",
    findings: {
      density: {
        figure: "0,3",
        title: "brauchbare Bilder je Filiale und Jahr",
        text: "Das freie Bildarchiv ist dünn. Für viele Handelsketten lautet die ehrliche Antwort „zu wenige Bilder“, und das sagt die App auch.",
      },
      delay: {
        figure: "374 Tage",
        title: "von der Aufnahme bis zur Veröffentlichung",
        text: "Das ist der Median bei 300 Filialen einer Stichprobe. Vor einem Bericht sind die Bilder des Quartals meist noch nicht öffentlich.",
      },
      radar: {
        figure: "−1,3 dB",
        title: "Radarecho an Schließtagen",
        text: "Radarsatelliten erkennen einen leeren Parkplatz: gemessen an 60 Costco-Filialen (95-%-Intervall 1,0 bis 1,6 dB niedriger). Kleine Änderungen der Auslastung gehen noch im Rauschen unter.",
      },
      detector: {
        figure: "Offen",
        title: "Genauigkeit auf US-Satellitenbildern",
        text: "Die Fahrzeugerkennung wurde mit Luftbildern aus Deutschland mit 0,1 m pro Pixel trainiert. Wie gut sie auf US-Satellitenbildern zählt, ist noch nicht gemessen.",
      },
    },
    more: "Mehr dazu",
    startTitle: "Selbst ausführen",
    startText:
      "Vor der ersten Veröffentlichung gibt es kein Installationsprogramm. Bis dahin läuft die App aus dem Quellcode, mit Node.js 22 oder neuer.",
    commands: "Befehle",
    brings: "Was dich erwartet",
    bringsList: [
      "93.461 US-Standorte von 38 börsennotierten Handelsketten zur Auswahl, oder deine eigene Liste",
      "Ein Knopf findet die Parkplätze, holt die Bilder und zählt; du kannst jederzeit anhalten und fortsetzen",
      "Aktienkurse über deinen eigenen kostenlosen Schlüssel oder aus einer CSV-Datei; die App liefert keine mit",
      "Deutsch, Englisch und Französisch",
    ],
    footer: {
      advice: "Explorativ. Keine Anlageberatung.",
      stores: "Filialdaten:",
      and: "und",
      license: "Lizenz: AGPL-3.0",
    },
  },
  fr: {
    nav: {
      label: "Page",
      steps: "Fonctionnement",
      findings: "Constats",
      start: "Commencer",
    },
    language: "Langue",
    toDark: "Couleurs sombres",
    toLight: "Couleurs claires",
    title: "Parking plus plein, action en hausse ?",
    intro:
      "Grocery Lot Occupancy compte les voitures sur les parkings de magasins américains, sur des images aériennes et satellites datées. L’application compare chaque magasin à lui-même un an plus tôt et met la variation en regard du cours de l’action autour du rapport trimestriel.",
    tryIt: "Essayer la démo",
    source: "Voir sur GitHub",
    facts:
      "Gratuit et open source. Fonctionne sur votre ordinateur, sans compte ni serveur. Pas encore publié.",
    drawing: {
      before: "Il y a un an",
      now: "Aujourd’hui",
      full: "plein",
      change: "+13 points de pourcentage",
      note: "Dessin avec des chiffres inventés",
    },
    demo: {
      title: "Essayer l’application",
      note: "C’est la vraie interface de l’application, qui fonctionne dans votre navigateur avec son exemple intégré. Les enseignes, les comptages et les cours sont inventés, avec un lien faible introduit volontairement. Rien de ce que vous faites ici n’est transmis.",
      frame: "Démo en direct",
      loading: "Chargement de la démo",
    },
    stepsTitle: "Du parking à la réponse",
    steps: {
      count: {
        title: "Compter les voitures",
        text: "Le contour d’un parking vient d’OpenStreetMap. L’application récupère chaque image datée et compte les véhicules à l’intérieur. Chaque comptage garde la source de l’image, sa date et sa résolution.",
        hint: "Parcourez les images avec les flèches. L’exemple n’a pas de lieux réels : un dessin remplace la photo.",
      },
      compare: {
        title: "Comparer à l’année précédente",
        text: "Chaque magasin est comparé à lui-même quatre trimestres plus tôt, pour que la saison et la taille comptent moins. Un trimestre ne compte que si au moins 30 magasins sont comparables.",
        hint: "Cliquez sur un trimestre pour voir ses magasins et ses images.",
      },
      link: {
        title: "Mettre en regard de l’action",
        text: "Chaque point est un trimestre : la variation du taux d’occupation et le mouvement de l’action autour du rapport, moins le marché. L’application dit en mots si cela suggère un lien, n’en montre aucun ou ne suffit pas.",
        hint: "Choisissez une autre enseigne ou modifiez le calcul.",
      },
    },
    findingsTitle: "Ce que l’on sait à ce jour",
    findingsText:
      "Il n’y a pas encore de résultat sur de vrais cours. L’étude fixe ses hypothèses et ses tests avant d’en regarder.",
    specification: "Lire la spécification",
    findings: {
      density: {
        figure: "0,3",
        title: "image utilisable par magasin et par an",
        text: "L’archive gratuite est mince. Pour beaucoup d’enseignes, la réponse honnête est « trop peu d’images », et l’application le dit.",
      },
      delay: {
        figure: "374 jours",
        title: "de la prise de vue à la publication",
        text: "C’est la médiane pour un échantillon de 300 magasins. Avant un rapport, les images du trimestre ne sont en général pas encore publiques.",
      },
      radar: {
        figure: "−1,3 dB",
        title: "écho radar les jours de fermeture",
        text: "Les satellites radar voient un parking vide : mesuré sur 60 magasins Costco (intervalle à 95 % : 1,0 à 1,6 dB de moins). Les petites variations se perdent encore dans le bruit.",
      },
      detector: {
        figure: "Ouvert",
        title: "précision sur les images satellites américaines",
        text: "Le détecteur de véhicules a été entraîné sur des images aériennes d’Allemagne à 0,1 m par pixel. Sa précision sur les images satellites américaines n’a pas encore été mesurée.",
      },
    },
    more: "En savoir plus",
    startTitle: "L’exécuter vous-même",
    startText:
      "Il n’y a pas d’installateur avant la première version. D’ici là, l’application se lance depuis son code source, avec Node.js 22 ou plus récent.",
    commands: "Commandes",
    brings: "À quoi vous attendre",
    bringsList: [
      "93 461 magasins américains de 38 enseignes cotées au choix, ou votre propre liste",
      "Un bouton trouve les parkings, récupère les images et compte ; arrêtez et reprenez à tout moment",
      "Cours des actions avec votre propre clé gratuite ou depuis un fichier CSV ; l’application n’en fournit pas",
      "Français, anglais et allemand",
    ],
    footer: {
      advice: "Exploratoire. Pas un conseil en investissement.",
      stores: "Données des magasins :",
      and: "et",
      license: "Licence : AGPL-3.0",
    },
  },
};
