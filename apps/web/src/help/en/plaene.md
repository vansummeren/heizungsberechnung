# Plans and pipe network

Optional: upload floor plans, mark the heat generator, manifolds and rooms, and trace the pipes. From that the app estimates how long the pipe to each room is and draws the house in 3D.

## What for {#wozu}

Heating water takes the path of least resistance. Rooms on short pipes get more water at the same valve preset than rooms at the end of a long pipe. Knowing the lengths tells you where to start when [throttling](/hilfe/abgleich#ventile). The balancing itself needs no plans.

Outlines with a scale are also used by the [building envelope](/hilfe/huelle): they give the rooms' area, volume and walls.

## Floors {#geschosse}

Every floor has a name (e.g. basement, ground floor, first floor) and a **storey number** as on Swiss plans: ground floor 0, above 1, 2 and so on, below −1, −2 and so on. The storey number sets the order and the height in the 3D view.

**Room height** and **floor level** are optional. Without a floor level the app works it out from the storey number and the room heights (otherwise 2.5 m) plus 0.3 m per ceiling slab. That gives the vertical pipe sections between floors.

![Floors with storey number, floor level and room height](shot:plan-floors)

## Upload a plan {#hochladen}

Tap the pencil, choose the floor and upload an image (PNG, JPEG, WebP) or a PDF. For a PDF you choose the page with the floor plan. The app prepares the file in the browser: photos are scaled down and stored **without metadata** such as the location, and of a PDF only the chosen page is stored, as an image.

> A new plan resets the scale. Anything already drawn stays at the same spot in the image and can be moved.

## Set the scale {#massstab}

Without a scale the app knows no lengths: pipes then have only their estimated length, and outlines give no area, volume or walls.

To set the scale:

1. Choose the **Scale** tool.
2. Tap the start and end of a distance whose length you know, e.g. a door width or a dimensioned wall. The longer the distance, the more accurate the scale.
3. Enter the length in metres and tap **Apply scale**.

Then the plan shows "Scale: 1 m = … pixels". The scale is set **per floor**. If one is missing, the building envelope page points it out and takes you straight to that floor.

## Drawing {#einzeichnen}

With the tools above the plan you place:

- **Heat generator**: tap its spot.
- **Manifold**: choose the manifold (created below first) and tap its spot.
- **Mark room**: the spot where the pipe reaches the room, e.g. at the radiator.
- **Outline room**: tap the room's corners one after the other and finish. The outline gives area and walls for the building envelope and the shape in the 3D view.
- **Draw pipe**: choose the pipe run, tap its bends and finish. If its start or end is on this plan, the app connects the line to it.

**Zoom** enlarges the plan for more accurate tapping.

![Floor plan with outlines, manifold, heat generator and pipes](shot:plan-editor)

## Pipes {#leitungen}

A pipe runs from the heat generator or a manifold to a manifold or a room and belongs to one circuit. You add it at the bottom of the plan page with its diameter (optional) and, as long as it is not drawn, an **estimated length** (horizontal).

The app works out the vertical part (rise or drop) from the floor heights; you can also enter it yourself. Once the path is drawn on a plan with a scale, the drawn length counts.

## Pipe lengths per room {#laengen}

For each room the app adds up the pipes from the heat generator to the room (one way) and ranks the rooms per circuit:

- **short: throttle first**: these rooms get the most water at the same preset.
- **medium**.
- **long: keep the valve more open**: these rooms need the more open valves.

![Pipe lengths per room with short, medium and long](shot:plan-lengths)

Rooms whose emitters all have **AFC valves** are not ranked: the valve controls the flow itself there. If such a room stays too cold, the pipe diameter is the more likely cause.

"Incomplete" means the pipes do not reach the heat generator yet, or a length is missing.

## 3D view {#dreid}

The 3D view shows floors, rooms, manifolds and pipes in space. Dragging rotates the view, two fingers or the mouse wheel zoom. You can hide floors, pull them apart and show the plans.

- Pipes are coloured by supply temperature, their thickness follows the diameter.
- Rooms are coloured by their last feedback (too cold, perfect, too warm).
- Rooms without an outline appear as placeholders from their volume.
- Without a scale the app assumes the plan is 12 m wide and says so.

The 3D view needs a connection and is loaded only when opened.
