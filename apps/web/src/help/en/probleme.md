# Problems and answers

If something does not go as expected, here are the most common reasons.

## There is no recommendation {#keine-empfehlung}

The app gives a recommendation only when everything fits:

- The **outdoor temperature** is recorded, not older than 12 hours, and below 12 °C.
- **Settling** after the last change is over (three days).
- **Every room** of the circuit has feedback after settling, with open thermostats.

The text at the recommendation says what is missing, e.g. "Feedback missing for: bathroom, kitchen".

## Too warm for balancing {#zu-warm}

From 12 °C outdoors the app blocks lowering: sun and wind skew the result. Between 5 and 11 °C it works only with confirmation. It is best to wait for a few days steady at 4 °C or colder. Balancing then simply carries on.

## A room stays cold {#bleibt-kalt}

If a room stays too cold although its valve is fully open and the other rooms are already throttled, the **radiator is probably too small** or the **pipe diameter too narrow**. The app says so and lets you choose:

- raise the circuit's supply temperature slightly and throttle the other rooms further, or
- **mark the room for replacement**. The mark appears in the summary and in the 3D view.

Before going that far: check that the thermostat head is really open, that the radiator has been bled and that furniture or curtains do not cover it.

## Volume or area is missing {#volumen-fehlt}

If the building envelope shows no volume for a room although you drew it, the floor's **scale** is usually missing. That also happens after you replace the plan. The building envelope page shows at the top which floors are affected and takes you to the plan. See [Set the scale](/hilfe/plaene#massstab).

Without an outline you can also enter the volume by hand under the room data.

## A value cannot be changed {#gesperrt}

While balancing is in progress, slope, parallel shift, presets, flow and the assignment of rooms to circuits are locked on the house page. Change them in the balancing process with **Apply** or **Change value manually**. That keeps the log complete and every change can be rolled back.

On the house page, the plan page and the building envelope you also need to tap the **pencil** first.

## Deleting does not work {#loeschen}

Circuits, rooms and emitters that already have change log entries or feedback cannot be deleted. The history would otherwise lose its references. Rename them instead.

## Entries are not sent {#nicht-gesendet}

If entries say "not sent", the connection is missing. The app sends them automatically as soon as the server answers again. If your session has expired, sign in again. More in [Offline in the cellar](/hilfe/offline).

## I changed something by mistake {#falsch}

In the change log, **Roll back** returns any change to its old value. If the value has been changed again since then, roll back the newer change first.
