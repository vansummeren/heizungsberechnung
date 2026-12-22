# Offline im Keller

Im Heizungsraum gibt es oft kein Netz. Die App funktioniert dort trotzdem: Sie zeigt den letzten Stand und merkt sich deine Eingaben, bis die Verbindung zurück ist.

## Was offline geht {#was-geht}

Wenn du die App einmal mit Verbindung geöffnet hast, startet sie auch ohne. Du siehst die Startseite, deine Häuser und den laufenden Abgleich so, wie sie beim letzten Laden waren. Ein Hinweis oben sagt, von wann dieser Stand ist.

Auch diese Hilfe funktioniert offline. Die Bilder darin siehst du offline nur, wenn du sie vorher einmal mit Verbindung angeschaut hast.

Pläne, die 3D-Ansicht und die Gebäudehülle brauchen eine Verbindung.

## Einträge ohne Verbindung {#eintraege}

Aussentemperatur, Rückmeldungen, Änderungen und das Zurücksetzen von Änderungen kannst du auch offline erfassen. Sie erscheinen sofort im Abgleich, markiert mit **nicht gesendet**, und die Empfehlung rechnet schon mit ihnen.

Sobald die Verbindung zurück ist, sendet die App die Einträge in der richtigen Reihenfolge und mit dem Zeitpunkt, zu dem du sie gemacht hast.

## Nicht übernommene Einträge {#abgelehnt}

Manchmal lehnt der Server einen Eintrag ab, z. B. weil jemand anders den Wert inzwischen geändert hat oder weil die Witterung die Änderung nicht zuliess. Solche Einträge erscheinen in der Karte **Nicht übernommene Einträge** mit dem Grund. Du kannst sie verwerfen oder, wo es sinnvoll ist, trotzdem übernehmen.

## Wenn die App offline bleibt {#keine-verbindung}

Der Hinweis oben nennt den Grund, z. B. dass die App auf dem Server nicht antwortet (**HTTP 502** oder **530**: Meist ist sie gestoppt) oder keine Antwort innert 10 Sekunden. Die App versucht es alle 30 Sekunden von selbst wieder; mit **Erneut versuchen** geht es sofort.

Zur Fehlersuche kannst du den **Offline-Modus** über das **Zahnrad** oben rechts ausschalten. Die App zeigt dann keine gespeicherten Daten mehr und fragt immer den Server. Ist er nicht erreichbar, siehst du die Fehlermeldung des Browsers oder des Proxys, und die App startet nicht. Einschalten kannst du den Modus erst wieder, wenn die Seite lädt. Einträge, die noch warten, bleiben erhalten und werden gesendet, sobald der Server antwortet. Die Einstellung gilt nur für dieses Gerät.

## Abmelden {#abmelden}

Abmelden geht nur mit Verbindung, weil der Server die Sitzung beendet. Beim Abmelden wird der gespeicherte Stand auf dem Gerät gelöscht, auch noch nicht gesendete Einträge. Die App warnt dich, wenn noch etwas wartet. Ist deine Anmeldung abgelaufen, meldest du dich einfach wieder an: Die wartenden Einträge bleiben erhalten und werden danach gesendet.
