# Der Abgleich Schritt für Schritt

Der Abgleich dauert Tage bis Wochen: Du änderst immer nur einen Wert, wartest, bis sich die Räume darauf eingestellt haben, und gibst dann Rückmeldung. Die App sagt dir nach jeder Runde, was als Nächstes kommt.

## Das Prinzip {#prinzip}

1. **Thermostate öffnen**, damit kein Thermostatkopf die Heizleistung begrenzt.
2. **Heizkurve absenken**: Die Parallelverschiebung wird schrittweise gesenkt, bis es in den Räumen spürbar zu kühl wird. Dann ist das untere Limit gefunden, und du gehst wieder einen Schritt zurück.
3. **Steigung prüfen** (optional) an einem sehr kalten Tag um −10 °C.
4. **Ventile abgleichen**: Räume, die zu viel Wärme bekommen, werden eingedrosselt, damit die anderen genug erhalten.
5. **Abschliessen** und die Thermostatköpfe wieder montieren.

Wichtig ist, **nie zwei Dinge gleichzeitig** zu ändern. Sonst weisst du nicht, welche Änderung was bewirkt hat.

## Abgleich starten und Thermostate öffnen {#thermostate}

Auf der Hausseite startest du einen neuen Abgleich, sobald mindestens ein Heizkreis mit Räumen erfasst ist. Pro Haus läuft immer nur ein Abgleich.

Als Erstes drehst du **alle Thermostatköpfe voll auf** (Stufe 5) oder schraubst sie ab. Ein halb geschlossener Thermostat würde jede Rückmeldung verfälschen: Der Raum wäre dann nicht zu kalt, weil die Heizkurve zu tief ist, sondern weil das Ventil drosselt.

![Vorbereitung: alle Thermostate öffnen](shot:process-checklist)

Erst wenn du bestätigst, dass alle Thermostate offen sind, beginnt der Abgleich.

## Aussentemperatur und Witterung {#witterung}

Die App fragt nach der aktuellen **Aussentemperatur**. Davon hängt ab, ob ein Schritt sinnvoll ist:

- **12 °C und wärmer**: gesperrt. Sonne und Wind verfälschen das Ergebnis zu stark.
- **5 bis 11 °C**: Grenzbereich. Änderungen sind möglich, aber nur mit ausdrücklicher Bestätigung, und das wird protokolliert.
- **4 °C und kälter**: freigegeben, gute Bedingungen zum Absenken der Parallelverschiebung.
- **−5 °C und kälter**: sehr kalt, jetzt lässt sich auch die Steigung beurteilen.

Die Temperatur sollte über einen Tag **stabil** sein: Die App braucht zwei Werte im Abstand von mindestens 24 Stunden, die höchstens 3 Grad auseinanderliegen. Ein Wert gilt 12 Stunden; danach fragt die App erneut.

![Aussentemperatur, freigegeben](shot:process-weather)

## Einschwingen {#einschwingen}

Nach jeder Änderung braucht das Haus Zeit, bis sich die Räume auf die neue Einstellung eingestellt haben, besonders mit Bodenheizung. Die App wartet deshalb **drei Tage**, bevor Rückmeldungen für diesen Heizkreis zählen. Auch nach dem Öffnen der Thermostate läuft diese Zeit.

Rückmeldungen, die du während des Einschwingens gibst, werden gespeichert, aber erst danach gezählt. Die App zeigt an, wann das Einschwingen endet.

## Rückmeldung geben {#rueckmeldung}

Geh durch die Räume und gib für jeden an, wie er sich anfühlt: **zu kalt**, **perfekt** oder **zu warm**, gemessen an seiner Zieltemperatur. Wenn du ein Thermometer hast, kannst du den gemessenen Wert dazuschreiben; nötig ist es nicht.

Das Häkchen **Thermostate voll offen** sollte gesetzt sein. Rückmeldungen mit geschlossenen Thermostaten zählen nicht.

![Raumrückmeldung mit zu kalt, perfekt und zu warm](shot:process-rooms)

Eine Empfehlung gibt es erst, wenn für jeden Raum des Heizkreises eine gültige Rückmeldung vorliegt, also eine nach dem Einschwingen.

## Die Empfehlung {#empfehlung}

Pro Heizkreis zeigt die App die aktuelle Einstellung, eine geschätzte Vorlauftemperatur und die **Empfehlung** mit dem neuen Wert. Mit **Übernehmen** trägst du die Änderung ins Protokoll ein. Stell den Wert danach am Regler ein, falls du es nicht schon getan hast.

![Empfehlung für den Heizkreis Heizkörper](shot:process-circuit)

So liest die App die Rückmeldungen eines Heizkreises:

- **Kein Raum zu kalt**: Die Heizkurve ist noch zu hoch. Senk die Parallelverschiebung um einen Schritt ab, und zwar bewusst zu weit: Erst wenn es spürbar zu kühl wird, ist das untere Limit gefunden.
- **Nach einer Absenkung insgesamt zu kalt**: Das Limit ist gefunden. Die App empfiehlt den Wert vor der letzten Absenkung, wenn er stabil war, sonst die Mitte zwischen altem und neuem Wert. Den anderen Wert zeigt sie als Alternative.
- **Schon vor dem ersten Absenken insgesamt zu kalt**: Heb die Parallelverschiebung um einen Schritt an.
- **Bei sehr kaltem Wetter (−5 °C und kälter) zu warm**: Die Heizkurve ist zu steil, die Steigung sinkt um 0.2. **Zu kalt**: Sie ist zu flach, die Steigung steigt um 0.1. Danach kann eine kleine Korrektur der Parallelverschiebung nötig sein.
- **Gemischtes Bild**, z. B. ein Raum zu kalt, andere perfekt oder zu warm: Jetzt sind die Ventile dran (siehe unten).

Unter **Wert manuell ändern** kannst du jederzeit selbst einen Wert eintragen, z. B. wenn du am Regler schon etwas verstellt hast. Auch das landet im Protokoll.

## Ventile eindrosseln {#ventile}

Bei einem gemischten Bild bekommen einzelne Räume zu viel Heizwasser und andere zu wenig. Das Wasser nimmt immer den Weg des geringsten Widerstands: Räume an kurzen Leitungen, nahe beim Verteiler, bekommen bei gleicher Voreinstellung mehr.

- Jeder Raum, der **zu warm** ist, wird um eine Stufe eingedrosselt (bei Bodenheizkreisen der Durchfluss um 15 %).
- Ist kein Raum zu warm, aber einer zu kalt, wird pro Runde **ein** perfekter Raum eingedrosselt, und zwar der mit dem offensten Ventil.
- Ist das Ventil des kalten Raums selbst nicht ganz offen, wird es zuerst geöffnet.

Kennst du die Leitungslängen aus den [Plänen](/hilfe/plaene#laengen), drosselt die App bei Gleichstand den Raum an der kürzeren Leitung zuerst.

> Immer nur einen Schritt pro Runde und die Wirkung abwarten. Ein Raum, der trotz offenem Ventil zu kalt bleibt, hat vermutlich einen zu kleinen Heizkörper. Siehe [Ein Raum bleibt kalt](/hilfe/probleme#bleibt-kalt).

## Änderungsprotokoll und Zurücksetzen {#protokoll}

Jede Änderung steht im **Änderungsprotokoll** mit altem und neuem Wert, Zeitpunkt, Aussentemperatur und Grund. Mit **Zurücksetzen** stellst du den alten Wert wieder her; das ist ein neuer Eintrag, gelöscht wird nichts.

![Änderungsprotokoll mit einer Absenkung](shot:process-log)

Mit **Als stabil markieren** hältst du fest, dass ein Zustand gut funktioniert hat. Die App markiert einen Zustand auch selbst als stabil, wenn nach dem Einschwingen Rückmeldungen kamen und keine davon «zu kalt» war. Stabile Zustände nutzt sie, wenn das untere Limit gefunden ist.

## Abschluss {#abschluss}

Abschliessen kannst du, wenn alle Räume bei voll offenen Ventilen **perfekt** sind und für jeden Heizkreis das untere Limit gefunden ist. Sind alle Räume schon perfekt, bevor du überhaupt abgesenkt hast, ist die Heizkurve vermutlich noch zu hoch: Senk weiter ab.

Nach dem Abschluss **montierst du die Thermostatköpfe wieder** und stellst den gewünschten Sollwert ein. Die Thermostate regeln ab jetzt nur noch Fremdwärme ab, z. B. von der Sonne oder vom Backofen. Schwankungen von 1 bis 2 Grad sind dabei normal.
