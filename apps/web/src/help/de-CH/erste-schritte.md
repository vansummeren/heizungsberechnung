# Erste Schritte

Für den Start brauchst du nur drei Dinge: den Wärmeerzeuger, die Heizkreise und die Räume mit ihren Heizflächen. Alles Weitere (Pläne, Leitungen, Gebäudehülle) ist freiwillig und lässt sich später ergänzen.

## Was die App macht {#ueberblick}

Eine Heizung, die nie abgeglichen wurde, läuft meist mit zu hoher Vorlauftemperatur: Einzelne Räume werden zu warm, andere bleiben trotzdem kühl, und man dreht die Heizkurve hoch, bis es überall reicht. Das kostet Energie, bei einer Wärmepumpe besonders viel.

Die App führt dich durch den **thermischen Abgleich**: Du senkst die Heizkurve Schritt für Schritt ab, beobachtest die Räume und drosselst die Ventile der Räume ein, die zu viel Wärme bekommen. Jede Änderung wird mit altem und neuem Wert protokolliert, sodass du jederzeit zurück kannst.

Die App steuert nichts selbst. Du stellst die Werte am Regler deiner Heizung und an den Ventilen ein; die App sagt dir, was als Nächstes sinnvoll ist, und merkt sich, was du getan hast.

## Haus anlegen {#haus}

Auf der Startseite gibst du deinem Haus einen Namen und wählst den Dämmstandard (unsaniert, teilsaniert, saniert oder Neubau). Der Dämmstandard bestimmt die empfohlenen Startwerte der Heizkurve.

Die Hausseite öffnet sich **nur zum Lesen**, damit ein falscher Tipp im Heizungsraum nichts verstellt. Zum Erfassen tippst du auf den **Stift** oben rechts; mit dem **Haken** schliesst du ab. Jedes Formular speichert mit seinem eigenen Knopf. Was du nicht gespeichert hast, geht beim Abschliessen verloren.

![Hausseite mit den Bereichen Zusammenfassung, Pläne, Gebäudehülle und 3D-Ansicht](shot:house-areas)

Über die Kacheln erreichst du die optionalen Bereiche: Zusammenfassung und Export, Pläne und Leitungsnetz, Gebäudehülle und Heizlast sowie die 3D-Ansicht.

## Wärmeerzeuger {#waermeerzeuger}

Wähle die Art (Öl, Gas, Wärmepumpe oder anderer) und trag Hersteller und Modell ein. Im Feld **Notizen zur Bedienungsanleitung** hältst du fest, wo du die Heizkurve im Menü deines Reglers findest und wie er die Werte nennt. Das spart beim nächsten Mal das Suchen.

![Wärmeerzeuger im Bearbeitungsmodus](shot:house-generator)

> **Tipp:** Halte die Bedienungsanleitung deines Wärmeerzeugers bereit. Regler nennen die Steigung auch Neigung oder Steilheit und die Parallelverschiebung Niveau oder Höhe. Mehr dazu im Kapitel [Heizkurve verstehen](/hilfe/heizkurve#regler).

## Heizkreise {#heizkreise}

Ein Heizkreis (auch Strang) ist alles, was an einer eigenen Heizkurve hängt. Häuser mit Bodenheizung und Heizkörpern haben oft zwei: einen mit niedriger Vorlauftemperatur für den Boden und einen mit höherer für die Heizkörper. Hat dein Regler nur eine Heizkurve, legst du einen Heizkreis an.

Pro Heizkreis erfasst du:

- **Bezeichnung**, z. B. «Bodenheizung» oder «Heizkörper».
- **Vorlauftemperatur**: niedrig (Bodenheizung), mittel oder hoch (Heizkörper).
- **Steigung** und **Parallelverschiebung**, wie sie jetzt am Regler stehen. Fehlt die Steigung, schlägt die App einen Startwert vor: für Bodenheizung 0.3 bis 0.8, für Heizkörper 1.0 bis 1.6, je nach Dämmstandard.
- **Schrittweite beim Absenken**: um wie viel die Parallelverschiebung pro Runde sinken soll (normal 3).
- Optional die **Bezeichnungen im Regler**, damit die App die Werte so nennt wie deine Heizung, und die **minimale Vorlauftemperatur**, falls dein Regler sie anzeigt.

![Zwei Heizkreise mit Steigung und Parallelverschiebung](shot:house-circuits)

## Räume und Heizflächen {#raeume}

Erfasse jeden beheizten Raum mit Namen, Geschoss, Heizkreis und **Zieltemperatur**, also der Temperatur, die der Raum erreichen soll (z. B. 21 °C im Wohnzimmer, 22 °C im Bad, 18 °C im Schlafzimmer).

Zu jedem Raum gehören eine oder mehrere **Heizflächen**:

- **Heizkörper** mit dem Ventiltyp und der **Voreinstellung**. Die Voreinstellung siehst du am Ventil, wenn du den Thermostatkopf abschraubst: eine Skala mit Zahlen (oft 1 bis 6 oder bis 9) und einer Kerbe. Trag auch ein, bis wohin die Skala geht («Skala bis»).
- **Bodenheizkreise** mit dem Durchfluss in l/min, abzulesen am Durchflussmesser des Verteilers.
- **AFC-Ventile** regeln den Durchfluss selbst. Bei ihnen spielt die Leitungslänge kaum eine Rolle, wichtig ist ein ausreichender Rohrquerschnitt.

![Räume mit ihren Heizflächen, gruppiert nach Heizkreis](shot:house-rooms)

> Stehen alle Ventile auf dem Maximalwert, wurde wohl nie ein hydraulischer Abgleich gemacht. Das ist der Normalfall, und genau dabei hilft die App.

Während ein Abgleich läuft, sind Heizkurve, Voreinstellungen und die Zuordnung der Räume zu Heizkreisen gesperrt. Du änderst sie dann über den Abgleich, damit das Protokoll vollständig bleibt.

## Startseite und Anstehendes {#anstehend}

Die Startseite zeigt über deinen Häusern, was gerade ansteht: Thermostate öffnen, Aussentemperatur erfassen, Rückmeldungen geben, eine Empfehlung umsetzen oder den Abgleich abschliessen. Ein Tipp auf den Eintrag führt direkt an die richtige Stelle.

![Anstehende Aufgabe auf der Startseite](shot:start-due)

## Was optional ist {#optional}

Für den Abgleich selbst brauchst du keine Pläne, keine Leitungen und keine Gebäudehülle. Diese Bereiche helfen dir, wenn du mehr wissen willst:

- [Pläne und Leitungsnetz](/hilfe/plaene): Leitungslängen je Raum, damit du weisst, welche Räume du zuerst eindrosselst.
- [Gebäudehülle und Heizlast](/hilfe/huelle): eine Schätzung der Heizlast pro Raum und fürs Haus, z. B. vor dem Ersatz der Heizung.
- [Zusammenfassung und Export](/hilfe/export): alles auf einen Blick, zum Drucken oder als Datei.

## Sprache und Darstellung {#einstellungen}

Über das **Zahnrad** oben rechts wählst du die Sprache (Deutsch oder English) und die Darstellung: wie im System, hell, dunkel oder **Weihnachten** mit Tannengrün und leisem Schneefall. Beides gilt für das Gerät, auf dem du es einstellst; ein anderes Gerät behält seine eigene Wahl. Beim ersten Besuch richtet sich die Sprache nach deinem Browser.

> Wenn dein Gerät auf «Bewegung reduzieren» steht, fällt kein Schnee. Die Farben bleiben.
