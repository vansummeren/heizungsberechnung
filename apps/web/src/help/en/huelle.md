# Building envelope and heat load

Optional: record walls, windows, floors and ceilings per room. From that the app estimates how much heat each room and the whole house need on a cold day.

## What the estimate can do {#grenzen}

The app calculates an **estimate**, not a heat load calculation to a standard (SIA 384/2 or EN 12831). It leaves out sun and internal heat gains and adds thermal bridges as a flat allowance. When replacing the heating it is a good reference and a basis for talking to the installer, but it does not replace their calculation.

The balancing does not need the building envelope.

## Temperatures and assumptions {#annahmen}

- **Design outdoor temperature θe**: the lowest temperature the heating is designed for. It depends on the location: take the value of the nearest climate station in SIA leaflet 2028 or ask your heating installer. Without θe the app shows only the heat loss H in W/K, no heat load in watts.
- **Air change rate**: how often the room air is replaced per hour. 0.5 is usual for a house without a ventilation system. Each room can have its own value.
- **Thermal bridge allowance**: added to all surfaces facing outside air or the ground, 0.10 W/m²K for older buildings, 0.05 for carefully insulated houses.
- **Temperatures behind surfaces** that do not border outside air: unheated room, cellar and ground 10 °C each, cold attic the same as θe. You can change them.

## Record surfaces {#flaechen}

The easiest way is the room's **outline** on the [plan page](/hilfe/plaene#einzeichnen). **Create walls from outline** adds a wall for every edge, plus floor and ceiling, all with the right area. New surfaces are first set to border a heated room.

Then tap an edge in the outline or a line in the list. **One surface** opens for editing:

- **Adjacent to**: outside air, heated room, unheated room, cellar, cold attic or ground.
- **Construction** from the catalogue, e.g. "Solid brick 30 cm + 12 cm insulation", or a U-value of your own.
- **Windows and doors** belong to a wall. The wall then counts with its net area.

![Room with its outline and surfaces](shot:envelope-room)

![Opened wall with adjacency, construction and window](shot:envelope-wall)

Rooms without an outline are entered by hand: **Add surface**, type, area in m², adjacency and construction. The volume goes under the room data.

> Surfaces towards a room at the same temperature lose no heat. They need neither area nor U-value.

## U-values {#u-werte}

The U-value says how much heat goes through a building element per square metre and degree of temperature difference. The smaller, the better insulated. For each catalogue entry the app shows how the value comes about and where it comes from, for walls from the layers according to EN ISO 6946.

If you have an energy certificate or the architect's energy calculation, take the values from there. They are more accurate than the catalogue.

## Incomplete and check {#unvollstaendig}

- **Incomplete**: a building element lacks its area in m² or its U-value, or the room's volume is unknown. The heat load of that room is then too low.
- **Check**: a wall belonged to an edge that no longer exists in the outline. It stays until you adjust or delete it.

If a room says "The outline is there, but … has no scale", the outline is drawn but the plan of that floor is not calibrated. [Set the scale](/hilfe/plaene#massstab), then area, volume and walls count.

## Result {#ergebnis}

The **Result** card shows the estimated heat load of the house with W/m², the heat loss H and the losses to adjacent zones such as the cellar or unheated rooms. Each room's heat load is in its line under **Rooms**.

![Result with heat load, heat loss and the comparison with consumption](shot:envelope-result)

## Consumption as a cross-check {#verbrauch}

Optionally enter the energy carrier and the yearly consumption of recent years, e.g. litres of heating oil. From that the app calculates a second heat load: consumption × heating value × efficiency, without the share for hot water, divided by the full-load hours (normally 2000 h).

![Consumption with energy carrier and yearly consumption](shot:envelope-consumption)

If the two values differ by more than 30 %, check U-values, areas, air change rate and the consumption data. In older buildings the value from consumption is usually the more reliable one for the whole house; the envelope shows how the heat is spread over the rooms.
