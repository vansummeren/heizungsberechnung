# Zusammenfassung und Export

Die Zusammenfassung zeigt alles Wichtige über dein Haus auf einer Seite, z. B. für die Fachperson, die später die Heizung ersetzt. Du kannst sie drucken oder als Datei herunterladen.

## Zusammenfassung {#zusammenfassung}

Du findest sie auf der Hausseite unter **Zusammenfassung und Export**. Sie enthält:

- den Wärmeerzeuger,
- jeden Heizkreis mit Steigung, Parallelverschiebung und der **geschätzten Vorlauftemperatur** bei −10, −5, 0, 5 und 10 °C,
- die Räume mit Zieltemperatur, Heizflächen, Voreinstellungen, Leitungslänge und letzter Rückmeldung,
- die Leitungen, falls erfasst,
- den Verlauf jedes Abgleichs mit Aussentemperaturen, Änderungen und Rückmeldungen.

![Heizkreise mit geschätzten Vorlauftemperaturen](shot:summary-curves)

Die Vorlauftemperaturen sind geschätzt. Liest du am Regler eine minimale Vorlauftemperatur ab, trag sie beim Heizkreis ein, sie erscheint dann ebenfalls.

## Heizlast {#heizlast}

Hast du die [Gebäudehülle](/hilfe/huelle) erfasst, zeigt die Zusammenfassung die geschätzte Heizlast des Hauses, die Grundlage (θe, Luftwechsel, Wärmebrückenzuschlag), unvollständig erfasste Räume und den Vergleich mit dem Verbrauch. In der Raumtabelle steht pro Raum die Heizlast mit Fläche und W/m².

![Gebäudehülle und Heizlast in der Zusammenfassung](shot:summary-heatload)

## Drucken, CSV und JSON {#formate}

- **Drucken / PDF**: öffnet den Druckdialog des Browsers. Dort kannst du auch als PDF speichern.
- **CSV herunterladen**: die Räume und Heizflächen als Tabelle, eine Zeile pro Heizfläche, mit Heizkurve, Leitungslänge und Heizlast. Die Datei öffnet sich direkt in Excel oder Numbers.
- **JSON herunterladen**: alles, was zum Haus erfasst ist, in einer Datei. Gedacht für die Weiterverarbeitung; importieren lässt sich diese Datei nicht.

Wer nur Zugriff auf einen Abgleich hat, bekommt nur dessen Verlauf.

## In eine andere Installation umziehen {#umzug}

Unter **Daten umziehen** ganz unten auf der Startseite nimmst du ganze Häuser mit in eine andere Installation der App.

1. Wähl in der bisherigen Installation die Häuser und tippe auf **Umzugsdatei herunterladen**.
2. Melde dich in der neuen Installation an, öffne dort ebenfalls **Daten umziehen** und wähl die Datei.
3. Prüf die Übersicht und tippe auf **Importieren**.

Mit kommt alles, was zum Haus erfasst ist: Wärmeerzeuger, Heizkreise, Räume und Heizflächen, Geschosse mit den **Planbildern**, Leitungen, Gebäudehülle, Verbrauch und jeder Abgleich mit Messwerten, Rückmeldungen und Änderungen. Ein laufender Abgleich läuft am neuen Ort weiter.

Nicht mit kommen die Personen und ihre Zugriffe, denn Konten gehören zu einer Installation. Am neuen Ort gehört das Haus dir; lad die anderen dort [neu ein](/hilfe/teilen). Deine Einträge bleiben deine, bei Änderungen von anderen steht weiterhin deren Name.

> Der Import legt immer neue Häuser an und überschreibt nichts. Importierst du dieselbe Datei zweimal, hast du das Haus doppelt. Das alte Haus bleibt bestehen, bis du es dort löschst; trag neue Werte ab dem Umzug nur noch am neuen Ort ein.

Exportieren kann nur, wem das Haus gehört. Die Datei darf höchstens 90 MB gross sein; bei vielen grossen Plänen exportierst du die Häuser einzeln. Sie ist nicht verschlüsselt: Bewahr sie so auf wie die Pläne selbst.
