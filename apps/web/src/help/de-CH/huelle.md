# Gebäudehülle und Heizlast

Optional: Erfasse Wände, Fenster, Böden und Decken je Raum. Daraus schätzt die App, wie viel Wärme jeder Raum und das ganze Haus an einem kalten Tag brauchen.

## Was die Schätzung kann {#grenzen}

Die App rechnet eine **Abschätzung**, keine Heizlastberechnung nach Norm (SIA 384/2 oder EN 12831). Sie lässt Sonne und innere Wärmequellen weg und schlägt Wärmebrücken pauschal auf. Für einen Ersatz der Heizung ist sie ein guter Anhaltspunkt und eine Grundlage für das Gespräch mit der Fachperson, ersetzt deren Berechnung aber nicht.

Für den Abgleich brauchst du die Gebäudehülle nicht.

## Temperaturen und Annahmen {#annahmen}

- **Auslegungs-Aussentemperatur θe**: die tiefste Temperatur, für die die Heizung ausgelegt wird. Sie hängt vom Standort ab: Nimm den Wert der nächsten Klimastation aus dem SIA-Merkblatt 2028 oder frag deinen Heizungsinstallateur. Ohne θe zeigt die App nur den Wärmeverlust H in W/K, keine Heizlast in Watt.
- **Luftwechsel**: wie oft die Raumluft pro Stunde ersetzt wird. 0.5 ist üblich für ein Haus ohne Lüftungsanlage. Pro Raum kannst du einen eigenen Wert setzen.
- **Wärmebrückenzuschlag**: pauschal auf alle Flächen gegen aussen und Erdreich, 0.10 W/m²K für Altbauten, 0.05 bei sorgfältig gedämmten Häusern.
- **Temperaturen hinter Flächen**, die nicht an die Aussenluft grenzen: unbeheizter Raum, Keller und Erdreich je 10 °C, kalter Dachraum wie θe. Du kannst sie anpassen.

## Flächen erfassen {#flaechen}

Am einfachsten geht es über den **Umriss** des Raums auf der [Planseite](/hilfe/plaene#einzeichnen). Mit **Wände aus Umriss erzeugen** legt die App für jede Kante eine Wand an, dazu Boden und Decke, alle mit der richtigen Fläche. Neue Flächen grenzen zuerst an einen beheizten Raum.

Danach tippst du im Umriss auf eine Kante oder auf eine Zeile in der Liste. Es öffnet sich **eine Fläche** zum Bearbeiten:

- **Grenzt an**: Aussenluft, beheizter Raum, unbeheizter Raum, Keller, kalter Dachraum oder Erdreich.
- **Konstruktion** aus dem Katalog, z. B. «Vollziegel 30 cm + 12 cm Dämmung», oder ein eigener U-Wert.
- **Fenster und Türen** gehören zu einer Wand. Die Wand zählt dann mit ihrer Nettofläche.

![Raum mit Umriss und seinen Flächen](shot:envelope-room)

![Geöffnete Wand mit Angrenzung, Konstruktion und Fenster](shot:envelope-wall)

Räume ohne Umriss erfasst du von Hand: **Fläche hinzufügen**, Art, Fläche in m², Angrenzung und Konstruktion. Das Volumen trägst du unter den Raumdaten ein.

> Flächen gegen einen Raum mit derselben Temperatur verlieren keine Wärme. Sie brauchen weder Fläche noch U-Wert.

## U-Werte {#u-werte}

Der U-Wert sagt, wie viel Wärme pro Quadratmeter und Grad Temperaturunterschied durch ein Bauteil geht. Je kleiner, desto besser gedämmt. Zu jedem Katalogeintrag zeigt die App, wie der Wert entsteht und woher er kommt, bei Wänden aus den Schichten nach EN ISO 6946.

Hast du einen Energieausweis oder den Energienachweis des Architekten, nimm die Werte von dort. Sie sind genauer als der Katalog.

## Unvollständig und prüfen {#unvollstaendig}

- **unvollständig**: Bei einem Bauteil fehlt die Fläche in m² oder der U-Wert, oder das Volumen des Raums ist unbekannt. Die Heizlast dieses Raums ist dann zu tief.
- **prüfen**: Eine Wand gehörte zu einer Kante, die es im Umriss nicht mehr gibt. Sie bleibt erhalten, bis du sie anpasst oder löschst.

Steht bei einem Raum «Umriss vorhanden, aber für … fehlt der Massstab», ist der Umriss gezeichnet, der Plan dieses Geschosses aber nicht kalibriert. [Setz den Massstab](/hilfe/plaene#massstab), dann zählen Fläche, Volumen und Wände.

## Ergebnis {#ergebnis}

Die Karte **Ergebnis** zeigt die geschätzte Heizlast des Hauses mit W/m², den Wärmeverlust H und die Verluste an Nebenzonen wie Keller oder unbeheizte Räume. Die Heizlast jedes Raums steht in seiner Zeile unter **Räume**.

![Ergebnis mit Heizlast, Wärmeverlust und Vergleich mit dem Verbrauch](shot:envelope-result)

## Verbrauch als Gegenprobe {#verbrauch}

Optional trägst du den Energieträger und den Jahresverbrauch der letzten Jahre ein, z. B. Liter Heizöl. Daraus rechnet die App eine zweite Heizlast: Verbrauch × Heizwert × Nutzungsgrad, ohne den Anteil fürs Warmwasser, geteilt durch die Volllaststunden (normal 2000 h).

![Verbrauch mit Energieträger und Jahresverbrauch](shot:envelope-consumption)

Liegen die beiden Werte mehr als 30 % auseinander, prüf U-Werte, Flächen, Luftwechsel und die Verbrauchsangaben. Im Altbau ist der Wert aus dem Verbrauch für das ganze Haus meist der verlässlichere; die Hülle zeigt dafür, wie sich die Wärme auf die Räume verteilt.
