# Pläne und Leitungsnetz

Optional: Lade Grundrisse hoch, zeichne Wärmeerzeuger, Verteiler und Räume ein und zieh die Leitungen nach. Daraus schätzt die App, wie lang die Leitung zu jedem Raum ist, und zeichnet das Haus in 3D.

## Wozu {#wozu}

Heizwasser nimmt den Weg des geringsten Widerstands. Räume an kurzen Leitungen bekommen bei gleicher Ventilvoreinstellung mehr Wasser als Räume am Ende einer langen Leitung. Kennst du die Längen, weisst du beim [Eindrosseln](/hilfe/abgleich#ventile), wo du anfängst. Für den Abgleich selbst brauchst du keine Pläne.

Umrisse mit Massstab braucht auch die [Gebäudehülle](/hilfe/huelle): Daraus entstehen Fläche, Volumen und Wände der Räume.

## Geschosse {#geschosse}

Jedes Geschoss hat eine Bezeichnung (z. B. UG, EG, OG) und ein **Stockwerk** wie auf Schweizer Plänen: Erdgeschoss 0, darüber 1, 2 usw., darunter −1, −2 usw. Das Stockwerk bestimmt die Reihenfolge und die Höhe in der 3D-Ansicht.

**Raumhöhe** und **Boden auf** sind freiwillig. Ohne «Boden auf» rechnet die App die Höhe aus dem Stockwerk und den Raumhöhen (ohne Angabe 2.5 m), plus 0.3 m je Decke. Daraus ergeben sich die senkrechten Leitungsstücke zwischen den Geschossen.

![Geschosse mit Stockwerk, Boden auf und Raumhöhe](shot:plan-floors)

## Plan hochladen {#hochladen}

Tipp auf den Stift, wähl das Geschoss und lade ein Bild (PNG, JPEG, WebP) oder ein PDF hoch. Bei einem PDF wählst du die Seite mit dem Grundriss. Die App bereitet die Datei im Browser vor: Fotos werden verkleinert und **ohne Metadaten** wie den Aufnahmeort gespeichert, vom PDF wird nur die gewählte Seite als Bild gespeichert.

> Ein neuer Plan setzt den Massstab zurück. Eingezeichnetes bleibt an derselben Stelle im Bild und lässt sich verschieben.

## Massstab setzen {#massstab}

Ohne Massstab kennt die App keine Längen: Leitungen haben dann nur die geschätzte Länge, und aus Umrissen entstehen weder Fläche noch Volumen noch Wände.

So setzt du den Massstab:

1. Wähl das Werkzeug **Massstab**.
2. Tipp auf Anfang und Ende einer Strecke, deren Länge du kennst, z. B. eine Türbreite oder eine bemasste Wand. Je länger die Strecke, desto genauer der Massstab.
3. Gib die Länge in Metern ein und tippe auf **Massstab übernehmen**.

Danach steht über dem Plan «Massstab: 1 m = … Bildpunkte». Den Massstab setzt du **pro Geschoss**. Fehlt er irgendwo, weist dich die Seite Gebäudehülle darauf hin und führt dich direkt zum richtigen Geschoss.

## Einzeichnen {#einzeichnen}

Mit den Werkzeugen über dem Plan setzt du:

- **Wärmeerzeuger**: tipp auf seine Stelle.
- **Verteiler**: wähl den Verteiler (vorher unten angelegt) und tipp auf seine Stelle.
- **Raum markieren**: die Stelle, an der die Leitung den Raum erreicht, z. B. beim Heizkörper.
- **Raum umranden**: tipp nacheinander auf die Ecken des Raums und schliess ab. Der Umriss ergibt Fläche und Wände für die Gebäudehülle und die Form in der 3D-Ansicht.
- **Leitung zeichnen**: wähl die Leitung, tipp die Knickpunkte an und schliess ab. Liegen Anfang oder Ziel auf diesem Plan, verbindet die App die Linie selbst damit.

Mit **Zoom** vergrösserst du den Plan, um genauer zu tippen.

![Grundriss mit Umrissen, Verteiler, Wärmeerzeuger und Leitungen](shot:plan-editor)

## Leitungen {#leitungen}

Eine Leitung führt vom Wärmeerzeuger oder einem Verteiler zu einem Verteiler oder einem Raum und gehört zu einem Heizkreis. Du erfasst sie unten auf der Planseite mit Rohrdurchmesser (optional) und, solange sie nicht gezeichnet ist, einer **geschätzten Länge** (waagrecht).

Das senkrechte Stück (Steigen oder Fallen) rechnet die App aus den Geschosshöhen; du kannst es auch selbst eintragen. Sobald der Verlauf auf einem Plan mit Massstab gezeichnet ist, gilt die gezeichnete Länge.

## Leitungslängen je Raum {#laengen}

Die App zählt pro Raum die Leitungen vom Wärmeerzeuger bis zum Raum zusammen (einfacher Weg) und ordnet die Räume pro Heizkreis:

- **kurz: zuerst eindrosseln**: Diese Räume bekommen bei gleicher Voreinstellung am meisten Wasser.
- **mittel**.
- **lang: Ventil offener lassen**: Diese Räume brauchen die offeneren Ventile.

![Leitungslängen je Raum mit kurz, mittel und lang](shot:plan-lengths)

Räume, deren Heizflächen alle **AFC-Ventile** haben, sind nicht eingeordnet: Dort regelt das Ventil den Durchfluss selbst. Bleibt ein solcher Raum zu kalt, liegt es eher am Rohrquerschnitt.

«unvollständig» heisst: Die Leitungen reichen noch nicht bis zum Wärmeerzeuger, oder eine Länge fehlt.

## 3D-Ansicht {#dreid}

Die 3D-Ansicht zeigt Geschosse, Räume, Verteiler und Leitungen räumlich. Ziehen dreht die Ansicht, mit zwei Fingern oder dem Mausrad zoomst du. Du kannst Geschosse ausblenden, auseinanderziehen und die Pläne einblenden.

- Leitungen sind nach Vorlauftemperatur gefärbt, ihre Dicke folgt dem Rohrdurchmesser.
- Räume sind nach ihrer letzten Rückmeldung gefärbt (zu kalt, perfekt, zu warm).
- Räume ohne Umriss erscheinen als Platzhalter aus ihrem Volumen.
- Ohne Massstab nimmt die App an, der Plan sei 12 m breit, und sagt das auch.

Die 3D-Ansicht braucht eine Verbindung und wird erst beim Öffnen geladen.
