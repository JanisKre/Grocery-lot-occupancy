# Freie Register verbessern die Studie zuerst

Den größten Nutzen bringen kostenlose öffentliche Daten. **An erster Stelle stehen das historische Händlerregister des Lebensmittelhilfe-Programms SNAP und das Archiv von All The Places.** Beide zusammen ergänzen fehlende und geschlossene Filialen und liefern Anhaltspunkte für Eröffnung und Schließung. Danach folgen Wetterdaten für den Aufnahmetag, gemeinfreie Luftbilder zum Prüfen des Detektors und die Quartalsmeldungen der Firmen bei der SEC. Für Aktienkurse passt Sharadar besser als EODHD, sobald eine Lizenzfrage beantwortet ist. Zwei Annahmen der Spezifikation halten nicht: Besuchsdaten über Dewey und das kostenlose Planet-Kontingent setzen eine Hochschule oder Forschungseinrichtung voraus. Käufliche Satellitenbilder mit 30 cm Auflösung gibt es ab 19 USD je km². Für die Mindestgröße der Studie ergäbe das nach meiner Rechnung aber voraussichtlich einen sechsstelligen Betrag, und die Lizenz ist in wichtigen Punkten offen.

*Stand: 22. Dezember 2026. Annahme: Du arbeitest allein und ohne Hochschule oder Institut. Trifft das nicht zu, ändert sich die Bewertung von Dewey und Planet. Aussagen ohne Zusatz stammen von gelesenen Seiten oder eigenen Abfragen. „Nur Suchauszug“ heißt, dass die Seite selbst nicht geöffnet wurde. „Automatisch gelesen“ heißt, dass ein Leseprogramm die Seite ausgewertet hat und der Wortlaut nicht nachgeprüft ist. Lizenzaussagen sind keine Rechtsberatung.*

## Acht Quellen lohnen sich, sechs davon sofort

| Rang | Quelle | Verbessert | Kosten und Zugang | Lizenz | Wichtigster Haken |
| --- | --- | --- | --- | --- | --- |
| **Sofort nutzbar** | | | | | |
| 1 | SNAP-Händlerregister 2005–2025 und All The Places | Filialliste, Eröffnung und Schließung (Abschnitt 3) | Kostenlos, Direktdownload | SNAP: keine Angabe auf der Seite; All The Places: CC0 | SNAP vorerst nur intern nutzen und getrennt von OSM halten |
| 2 | Wetter: GHCN-Daily und gridMET | Tagesbereinigung, Schneeregel (Abschnitt 4) | Kostenlos, ohne Schlüssel | GHCN: keine Einschränkung genannt; gridMET: CC0 | Muss vor dem Einfrieren festgelegt werden |
| 3 | Luftbilder: NAIP mit 0,3 m, dazu Indiana, Kentucky, Vermont | Detektorprüfung V1, Parkplatzumrisse | Kostenlos; NAIP auf AWS mit Abrufgebühr | Gemeinfrei oder CC0 | Zu selten für eine Quartalsreihe |
| 4 | SEC: Anlage 99.1 und XBRL-Daten | Y1 bis Y3 (Abschnitt 5) | Kostenlos | Frei nutzbar | Y1 und Y2 stehen nur im Text |
| 5 | Streikliste des BLS | V4 (Abschnitt 7) | Kostenlos | Vermutlich gemeinfrei, ungeprüft | Nennt keine einzelnen Filialen |
| 6 | Straßenzählungen der FHWA | Zusätzliche Kontrolle, Placebo | Kostenlos | Gemeinfrei | Zählstellen stehen selten an Filialen |
| **Erst klären** | | | | | |
| 7 | Sharadar | Y4 | 199 oder 299 USD im Jahr | Privatlizenz | Eine Frage zur Veröffentlichung |
| 8 | Vantor-Archiv, 30 cm | Bestätigende Bildstichprobe (Abschnitt 8) | 19 USD je km², Mindestfläche unklar | Interne Nutzung | Preis, Archivdichte und Veröffentlichung offen |

Die Reihenfolge ist mein Urteil. Sie gewichtet, ob eine Quelle eine bekannte Lücke schließt und ob du sie ohne Vertrag nutzen kannst.

## Die Filialliste hat große Lücken bei Billigketten

Das **SNAP-Register** führt alle Händler, die in den vergangenen 20 Jahren zugelassen waren ([USDA](https://fns-prod.azureedge.us/snap/retailer-locator/data)). Die Datei ist 24 MB groß und stammt vom 19. Februar 2026. Sie enthält je Eintrag Adresse, Koordinaten, Zulassungs- und Enddatum. Der landesweite Abgleich vom 22. Dezember 2026 vergleicht unsere OSM-Liste mit SNAP und mit All The Places. Als Treffer zählt eine Filiale derselben Kette im Umkreis von 500 m. Die Tabelle zeigt, wie viele Filialen von All The Places in OSM gefunden wurden.

| Kette | In OSM gefunden | Anteil |
| --- | --- | --- |
| Family Dollar | 3.514 von 7.080 | 50 % |
| Dollar General | 10.937 von 20.532 | **53 %** |
| Dollar Tree | 5.232 von 9.129 | 57 % |
| CVS | 5.402 von 7.079 | 76 % |
| Walgreens | 6.212 von 7.848 | 79 % |
| Target | 2.001 von 2.027 | 99 % |
| Walmart | 4.432 von 4.435 | 100 % |

Die Lücken hängen also stark von der Kette ab. Über alle 39 Ketten mit Koordinaten sind es 69 %. 17.775 Filialen stehen in beiden anderen Quellen, aber nicht in OSM, davon 8.763 von Dollar General. Methode, alle Ketten und Grenzen stehen in [datasets/README.md](../datasets/README.md). SNAP hilft nur bei Händlern mit Lebensmitteln: 18 der 38 Firmen sind enthalten. Baumärkte und Bekleidungsketten fehlen.

Die Datumsangaben sind Hinweise, keine Belege. Eine Filiale kann vor ihrer Zulassung geöffnet haben, und ein Enddatum beweist keine Schließung. Außerdem sind etwa 23 % der Einträge nicht verknüpfte Dubletten ([Nathan 2025](https://scholarsjunction.msstate.edu/td/6675)). Einträge müssen deshalb vor dem Zählen über Filialnummer und Adresse zusammengeführt werden.

**All The Places** deckt auch viele Händler ohne Lebensmittel ab. Das Projekt sammelt die Filialfinder der Ketten und stellt die Ergebnisse unter **CC0** ([GitHub](https://github.com/alltheplaces/alltheplaces)). Das Archiv umfasst 431 Läufe von Dezember 2017 bis 19. Dezember 2026 ([Laufliste](https://data.alltheplaces.xyz/runs/history.json)). Das erste und das letzte Auftauchen einer Filiale grenzen Eröffnung und Schließung ein. Fehlgeschlagene Läufe müssen aber vorher heraus: Im jüngsten Lauf lieferten 857 von 6.207 Sammelprogrammen nichts ([Statistik](https://alltheplaces-data.openaddresses.io/runs/2026-12-19-13-33-01/stats/_results.json)). Walmart fehlt in fast allen geprüften Läufen seit 2022; hier hilft SNAP. Wie gut die Ketten vor 2022 erfasst sind, wurde nicht gemessen.

Zur Kontrolle eignen sich die Filialzahlen je Bundesstaat in den Jahresberichten, etwa bei [Target](https://corporate.target.com/investors/annual/2025-annual-report/10-k-report/10-k-part-i/item-2-properties). Für die Frage nach dem eigenen Parkplatz sind Floridas Grundstücksdaten der beste Testfall. Ihre Nutzungscodes trennen Einzelstandorte von Einkaufszentren ([Codeliste](https://www.manateepao.gov/data/downloads/DOR%20LAND%20USE%20CODES.pdf), nur Suchauszug). Eine freie landesweite Karte von Parkplätzen mit Filialzuordnung wurde nicht gefunden.

## Wetter und US-Labels fehlen der Messung am meisten

Abschnitt 4 der Spezifikation bereinigt nach Wochentag, Feiertagen, Bildquelle und Filiale, **aber nicht nach Wetter**. Die Quartalseffekte in P1 bis P4 entfernen nur das gemeinsame Wetter eines Segments. Eine regionale Kette kann davon deutlich abweichen. [GHCN-Daily](https://www.ncei.noaa.gov/pub/data/ghcn/daily/readme.txt) liefert Regen, Schneefall, Schneehöhe und Temperatur je Station. [gridMET](https://www.climatologylab.org/gridmet.html) liefert Regen und Temperatur auf einem Raster von etwa 4 km, jedoch keinen Schnee. Wie stark das Wetter die Füllrate verändert, ist noch unbekannt, weil es keine US-Zählungen gibt.

Für V1 ist der sauberste Weg, **eigene Labels auf gemeinfreien Luftbildern** zu setzen. [NAIP](https://catalog.data.gov/dataset/national-agriculture-imagery-program-naip-imagery) ist gemeinfrei und inzwischen teils mit 0,3 m verfügbar. In einer Abfrage mit einem Punkt je Staat galt das 2023 für 21 und 2025 für 14 Staaten ([STAC-Katalog](https://planetarycomputer.microsoft.com/api/stac/v1/collections/naip)). Feiner sind die Landesbilder aus [Indiana](https://github.com/awslabs/open-data-registry/blob/main/datasets/in-imagery.yaml) (CC0), [Kentucky](https://registry.opendata.aws/kyfromabove/) und [Vermont](https://registry.opendata.aws/vt-opendata/) (gemeinfrei mit Namensnennung). Diese Bilder decken nur die Quellklasse Orthofoto ab. Für Satellitenbilder bleibt V1 offen.

Fertige Datensätze lösen das nicht. Am nächsten kommt [UGRC/AGenDA](https://arxiv.org/html/2507.20976v1) mit 37.779 Fahrzeugen in Utah bei 12,5 cm. Er enthält aber nur Mittelpunkte und nennt keine Lizenz. Er taugt nach Rückfrage bei den Autoren als zusätzlicher Zähltest.

Für V4 nennt das [BLS](https://www.bls.gov/web/wkstp/monthly-listing.htm) vier weitere große Streiks bei Firmen der Kandidatenliste: Fred Meyer (17. Dezember 2021 sowie 28. August bis 3. September 2024), CVS (18. bis 20. Oktober 2024) und Safeway in Colorado (20. Juni bis 5. Juli 2025). **Safeway 2025 ist am aussichtsreichsten**, weil der Streik rund zwei Wochen dauerte. Laut Presse streikten nur einige Filialen ([Denver Gazette](https://www.denvergazette.com/2025/06/15/safeway-workers-begin-striking-at-4-colorado-locations-8e97ff4c-a427-48a0-b1e7-81e7cb308a52), nur Suchauszug). Eine Filialliste könnte der [Labor Action Tracker](https://www.ilr.cornell.edu/faculty-and-research/labor-action-tracker) liefern, dessen Tabelle es auf Anfrage per E-Mail gibt. Konkurrenten in der Nähe sind keine reine Kontrollgruppe, weil Kunden zu ihnen ausweichen können. Ob Bilder oder Radaraufnahmen für die neuen Zeitfenster existieren, wurde nicht geprüft.

Die [Straßenzählungen der FHWA](https://data.transportation.gov/api/views/metadata/v1/katt-tac5) sind gemeinfrei und stündlich, die Metadaten nennen 2015 bis 2023. Sie zeigen den Verkehr in der Gegend, nicht die Besuche einer Filiale. Ein Abgleich der Zählstellen mit der Filialliste würde zeigen, ob sich der Aufwand lohnt.

## Kaufbilder scheitern eher am Umfang als am Stückpreis

SkyWatch nennt für Vantor-Archivbilder mit 30 cm einen Richtpreis von **19 USD je km²** bei 1 km² Mindestmenge ([Preisliste, Juni 2026](https://skywatch.com/geospatial-data-providers/vantor/)). Die Hilfeseite verlangt für Vantor zusätzlich eine Mindestbreite von 2 km ([SkyWatch-Hilfe](https://intercom.help/skywatch-ab92e82e1a0a/en/articles/9151497-aoi-size-and-cost-requirements)). Bedeutet das 2 × 2 km, kostet ein Bild etwa 76 USD. Welche Regel gilt, muss SkyWatch beantworten.

| Umfang (eigene Rechnung) | Bilder | Bei 19 USD | Bei 76 USD |
| --- | --- | --- | --- |
| Beispiel: 300 Filialen, ein Quartal in zwei Jahren | 600 | 11.400 USD | 45.600 USD |
| Mindestgröße P1: 100 Firmenquartale | ab ca. 3.400 | ca. 64.000 USD | ca. 257.000 USD |
| Mindestgröße der Studie: 300 Firmenquartale | ab ca. 10.100 | **ca. 192.000 USD** | **ca. 770.000 USD** |

Die unteren zwei Zeilen folgen aus Abschnitt 6 der Spezifikation mit 30 Filialpaaren je Firmenquartal. Sie nehmen durchgehende Reihen über acht Jahre an, in denen fast jedes Bild für zwei Vergleiche dient. Bei kürzeren Reihen steigt die Zahl der Bilder. Liegen mehrere Filialen der Stichprobe in einem Bild, sinkt sie. Der zurückgehaltene Zeitraum ist nicht enthalten. **Prüfe deshalb zuerst Budget und Archivdichte.** Die Dichte an unseren Filialen ist unbekannt, weil die Kataloge ein Konto verlangen.

Die [Vantor-Lizenz](https://cdn.sanity.io/files/ava0h2e5/production/968c5e922eefe6c454a9a0cdf3378b71112a2ccf.pdf) lässt Privatpersonen als Kunden zu und erlaubt das Zählen für interne Zwecke. Vier Punkte sind heikel:

| Regel der Lizenz | Folge für das Projekt |
| --- | --- |
| Abgeleitete Daten sind nur frei nutzbar, wenn die Produktspezifikation es erlaubt. Sie dürfen keine Bildmetadaten und keine georeferenzierten Vektordaten enthalten | Kollidiert möglicherweise mit unserer Pflicht, zu jeder Zählung Quelle und Aufnahmetag anzugeben. Werte je Firmenquartal wären eher vertretbar |
| Training von maschinellem Lernen nur, wenn die Auftragsbestätigung es zulässt | Der Detektor darf sonst nicht auf diesen Bildern nachtrainiert werden |
| Laufzeit ein Jahr, danach kostenpflichtige Verlängerung, falls nichts anderes vereinbart ist oder nicht 30 Tage vorher gekündigt wird | Kündigung gleich beim Kauf einplanen |
| Veröffentlichung gegen Entgelt oder andere Gegenleistung gilt als kommerziell, auch in Büchern und Zeitschriften | Vor einer solchen Veröffentlichung klären |

Als Ausweichquelle kommt Pléiades Neo von Airbus infrage, mit 30 cm für 22,50 USD je km² und mindestens 5 km², also 112,50 USD je Bild ([SkyWatch](https://skywatch.com/geospatial-data-providers/airbus/)). Die [Airbus-Lizenz von 2023](https://assets.planet.com/docs/Geomatics_EULA_SPOT_PLEIADES_2023.1.pdf) für SPOT und Pléiades erlaubt maschinelles Lernen und die freie Weitergabe abgeleiteter Werke. Die aktuelle Lizenz für Pléiades Neo wurde nicht gelesen.

## Besuchsdaten fallen weg, Finanzdaten sind lösbar

**V3 und der Vortest mit Besuchsdaten sind über Dewey derzeit nicht durchführbar.** Der Zugang kostet [3.600 USD im Jahr](https://www.deweydata.io/pricing). Die [Bedingungen](https://www.deweydata.io/terms-and-conditions) verlangen aktive Forschende oder Studierende an einer Hochschule oder gemeinnützigen Forschungseinrichtung. Sie untersagen außerdem, Ergebnisse von Vergleichen mit anderen Daten zu veröffentlichen. V3 ist wohl genau so ein Vergleich. Der Datenanbieter Advan schließt zusätzlich die Nutzung für Geldanlage und andere Finanzzwecke aus ([Partnerbedingungen](https://www.deweydata.io/data-partner-terms)). Ein Partner an einer Hochschule löst nur das erste Problem. Für die anderen beiden bräuchte es schriftliche Zusagen.

Einen gleichwertigen Ersatz auf Filialebene habe ich nicht gefunden. Placer.ai veröffentlicht zwar Artikel mit Zahlen je Kette, verlangt für die Wiedergabe aber eine Zustimmung ([Bedingungen](https://www.placer.ai/terms-of-service)). Die Auswahl ist zudem unregelmäßig und taugt höchstens für eine Plausibilitätsprüfung. Kostenlose Testdateien mit Kartenzahlungen von [Facteus](https://aws.amazon.com/marketplace/pp/prodview-cv4avoqxh3dka) sind eine Spur, deren Lizenz noch zu lesen ist.

Bei den Ergebnisgrößen ist die Lage besser. **Y3 lässt sich aus den XBRL-Daten der SEC berechnen** ([SEC-Schnittstellen](https://www.sec.gov/search-filings/edgar-application-programming-interfaces), automatisch gelesen). Y1 und Y2 stehen dagegen in der Regel nur im Text der Anlage 99.1. Ein Skript kann die Stellen finden, ein Mensch sollte jede Zahl bestätigen. Costcos Monatswerte müssen von der Investorenseite kommen, denn im vorhandenen EDGAR-Index sind sie nicht zu erkennen.

**Sharadar passt für Y4 am besten.** Der Dienst führt auch nicht mehr notierte Aktien und bereinigt um Dividenden ([FAQ](https://sharadar.com/faqs), automatisch gelesen). Die Kurstabelle kostet [199 USD im Jahr für zehn Jahre Historie oder 299 USD für die volle](https://www.sharadar.com/subscribe). Ich empfehle die volle, weil zehn Jahre nur knapp bis Dezember 2016 zurückreichen. Die [Bedingungen](https://www.sharadar.com/terms) behandeln Renditen und Kennzahlen als abgeleitete Werke, sofern sich die Kurse daraus nicht rekonstruieren lassen. Zugleich steht „publication“ in der Liste verbotener beruflicher Zwecke. Frage daher vor dem Kauf, ob eine öffentliche, unbezahlte Einzelstudie Ankündigungsrenditen je Firmenquartal zeigen darf. Ob alle acht nicht mehr notierten Firmen enthalten sind, ist ebenfalls ungeprüft.

**EODHD** eignet sich für private Auswertungen, aber nicht ohne Weiteres für die Veröffentlichung. Diagramme sind im Privattarif nicht erlaubt, abgeleitete Ergebnisse nicht automatisch ([EODHD-Hilfe](https://eodhd.com/help/personal-use)). Das betrifft auch Renditen, die die App exportiert.

## Diese Punkte brauchen vor dem Einfrieren eine Entscheidung

| Stelle der Spezifikation | Befund | Vorschlag |
| --- | --- | --- |
| V3, Vortest, Abschnitt 10 Nr. 4 | Dewey ist ohne Einrichtung nicht zugänglich; dazu kommen Vergleichsverbot und Finanzklausel von Advan. Das Startjahr der Daten ist mit 2017, 2018 und 2019 widersprüchlich angegeben | V3 und Vortest streichen oder an einen Partner und schriftliche Zusagen binden. Festlegen, was dann über den Bildkauf entscheidet |
| Abschnitt 8, PlanetScope | Das kostenlose Kontingent (3.000 km² im Monat, 30 Tage Verzug) verlangt eine Hochschul-E-Mail ([Planet](https://planet.com/markets/education-and-research/)) | Als nicht verfügbar kennzeichnen |
| Abschnitt 4, Tagesbereinigung | Kein Wetterterm | Regen, Temperatur und Schneehöhe jetzt festlegen, dazu eine feste Schneeregel |
| Abschnitt 5, Kurse und Marktrendite | EODHD begrenzt die Veröffentlichung. Die French-Daten dürfen nicht weitergegeben werden, auch nicht in Software ([French](https://mba.tuck.dartmouth.edu/pages/faculty/ken.french/data_library.html)) | Keine Rohkurse, Tagesrenditen oder Faktordateien ins Repository oder in die App. Nur Skript, Abrufdatum, Prüfsumme und Dreitagesrendite; bei EODHD erst nach Zustimmung |
| Preisbereinigung, falls genutzt | Für Oktober 2025 gibt es für die meisten Reihen keinen Verbraucherpreisindex, und er wird nicht nachgeholt ([BLS](https://www.bls.gov/cpi/additional-resources/2025-federal-government-shutdown-impact-cpi-faq.htm)). Der Monat liegt im zurückgehaltenen Zeitraum | Regel für die Lücke festlegen, nicht stillschweigend interpolieren. P1 bis P4 brauchen den Index nicht |
| V4, King Soopers 2022 | Die Spezifikation nennt etwa zehn Tage ab 12. Januar, das BLS den 12. bis 25. Januar | Enddatum anhand von Firmen- und Gewerkschaftsmitteilungen klären |
| Abschnitt 6, Mindestgröße | Kaufbilder kosten dafür nach meiner Rechnung voraussichtlich einen sechsstelligen Betrag | Budgetgrenze setzen, bevor die Bildquelle bestimmt wird |
| Abschnitt 1, bisher Gesehenes | Bei der Recherche tauchten Zahlen von Stichprobenfirmen auf, siehe unten | Entscheiden, ob das protokolliert wird |

**Zum letzten Punkt:** Die ursprüngliche Notizdatei `visits_transactions.md` enthielt Besuchs- und Kartenzahlen einzelner Ketten, überwiegend aus 2026. In der veröffentlichten Fassung sind sie entfernt. Suchauszüge zeigten den Recherchierenden außerdem wenige Zahlen zu Costco, Walgreens und Grocery Outlet. Ein Teil davon liegt im zurückgehaltenen Zeitraum ab 2025. Dieser Bericht gibt keine dieser Zahlen wieder. Wer später Parkplatzumrisse festlegt, sollte die ursprüngliche Fassung vorsichtshalber nicht lesen.

## Was du zurückstellen oder weglassen kannst

| Quelle | Einordnung | Grund |
| --- | --- | --- |
| Auszahlungstage der SNAP-Hilfe | Erst klären | Guter Kandidat für die Tagesbereinigung bei Lebensmitteln; die USDA-Seite war nicht lesbar, alte Kalender fehlen |
| [EAGLE-I](https://api.figshare.com/v2/articles/24237376), Stromausfälle je Landkreis | Erst klären | Brauchbar für Sturmereignisse in V4, aber ohne Lizenzangabe |
| Luftbilder aus Massachusetts | Erst klären | 15 cm alle zwei Jahre ([MassGIS](https://www.mass.gov/info-details/massgis-data-2025-aerial-imagery), nur Suchauszug); Lizenz nicht gefunden |
| [Finnhub](https://finnhub.io/pricing-stock-estimates), Analystenschätzungen | Erst klären | Ab 75 USD im Monat; nicht belegt, dass alte Schätzungen unverändert gespeichert sind |
| Nearmap | Nicht geeignet | Der [Vertrag](https://a-us.storyblok.com/f/1018982/x/232ed0fe76/nearmap-msa-feb-2026.pdf) verbietet maschinelles Lernen und Computer Vision |
| Kommerzielles Radar | Nicht geeignet | Beispiel Umbra, 25 cm: 190 USD je km², mindestens 25 km² ([SkyWatch](https://skywatch.com/geospatial-data-providers/umbra/)); Fahrzeugerkennung in der [einzigen gefundenen Studie](https://pmc.ncbi.nlm.nih.gov/articles/PMC12749477) unzuverlässig |
| Google-Stoßzeiten | Nicht geeignet | Nur relativ zum eigenen Spitzenwert ([Google](https://support.google.com/business/answer/6263531)); Massenabruf untersagt |
| NielsenIQ über Kilts | Nicht geeignet | Nur für Hochschulforschende ([Kilts](https://www.chicagobooth.edu/research/kilts/research-data/nielseniq/policies)) |
| xView, VEDAI, DOTA, CARPK | Nicht für ein offenes Modell | Nur nicht kommerziell oder akademisch nutzbar; bei xView stammt die Lizenzangabe aus zweiter Hand |
| Eigenes Auslesen von Filialfindern | Nicht geeignet | Zum Beispiel bei [Target](https://www.target.com/c/terms-conditions/-/N-4sr7l) untersagt; besser All The Places nutzen |
| Nationale Einzelhandels- und Preisreihen | Kein Nutzen für P1 bis P4 | Die Quartalseffekte nehmen sie bereits heraus |

## Fazit

Der Engpass liegt weniger bei weiteren Datenquellen als bei Nutzungsrechten und beim Umfang der Bilder. Die freien Register und Wetterdaten machen die Studie sauberer, liefern aber keine zusätzliche Zählung. Mit dem Wegfall von Dewey fehlt zudem die Prüfung, die einen teuren Bildkauf rechtfertigen sollte. Sentinel-1 bleibt damit die einzige geprüfte Bildquelle mit dichter Zeitreihe ohne Kaufpreis. Ob das Radar Änderungen von wenigen Prozentpunkten auflöst, ist aber nicht gezeigt.

Der Abgleich von SNAP und All The Places mit der Filialliste ist erledigt. Seit dem 23. Dezember 2026 füllen 24.529 Filialen aus All The Places die Lücken. Als Nächstes würde ich die Wetterregel festschreiben. Parallel können drei Anfragen hinausgehen: an SkyWatch zu Mindestfläche und Archivdichte, an Vantor zur Veröffentlichung von Zählungen mit Aufnahmetag und an Sharadar zu den Renditen. Erst mit diesen Antworten lässt sich entscheiden, ob die bestätigende Studie in der geplanten Größe machbar ist.
