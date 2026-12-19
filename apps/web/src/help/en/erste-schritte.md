# Getting started

To start you need only three things: the heat generator, the heating circuits and the rooms with their emitters. Everything else (plans, pipes, building envelope) is optional and can be added later.

## What the app does {#ueberblick}

A heating system that was never balanced usually runs with too high a supply temperature: some rooms get too warm, others stay cool anyway, and the heating curve gets turned up until it is enough everywhere. That costs energy, especially with a heat pump.

The app guides you through **thermal balancing**: you lower the heating curve step by step, observe the rooms and throttle the valves of rooms that get too much heat. Every change is logged with its old and new value, so you can always go back.

The app controls nothing itself. You set the values on your heating controller and on the valves; the app tells you what makes sense next and remembers what you did.

## Set up the house {#haus}

On the start page you give your house a name and choose its insulation grade (unrenovated, partly renovated, renovated or new build). The grade sets the suggested starting values of the heating curve.

The house page opens **read-only**, so a stray tap in the boiler room changes nothing. To make entries, tap the **pencil** at the top right, and the **check mark** when you are done. Every form saves with its own button. Anything not saved is dropped when you finish.

![House page with the areas summary, plans, building envelope and 3D view](shot:house-areas)

The tiles lead to the optional areas: summary and export, plans and pipe network, building envelope and heat load, and the 3D view.

## Heat generator {#waermeerzeuger}

Choose the type (oil, gas, heat pump or other) and enter manufacturer and model. In **Notes on the manual** you write down where the heating curve is in your controller's menu and what it calls the values. That saves searching next time.

![Heat generator in edit mode](shot:house-generator)

> **Tip:** Keep the manual of your heat generator at hand. Controllers also call the slope gradient or steepness, and the parallel shift level or offset. More in [Understanding the heating curve](/hilfe/heizkurve#regler).

## Heating circuits {#heizkreise}

A heating circuit is everything on one heating curve of its own. Houses with underfloor heating and radiators often have two: one with a low supply temperature for the floor and one with a higher one for the radiators. If your controller has only one heating curve, create one circuit.

For each circuit you enter:

- **Name**, e.g. "Underfloor" or "Radiators".
- **Supply temperature**: low (underfloor), medium or high (radiators).
- **Slope** and **parallel shift** as they are set on the controller now. Without a slope the app suggests a starting value: 0.3 to 0.8 for underfloor heating, 1.0 to 1.6 for radiators, depending on the insulation grade.
- **Step size when lowering**: how much the parallel shift goes down per round (normally 3).
- Optionally the **names on the controller**, so the app calls the values what your heating calls them, and the **minimum supply temperature** if your controller shows it.

![Two heating circuits with slope and parallel shift](shot:house-circuits)

## Rooms and emitters {#raeume}

Enter every heated room with its name, floor, circuit and **target temperature**, the temperature it should reach (e.g. 21 °C in the living room, 22 °C in the bathroom, 18 °C in the bedroom).

Each room has one or more **emitters**:

- **Radiators** with the valve type and the **preset**. You see the preset on the valve once the thermostat head is off: a scale with numbers (often 1 to 6 or up to 9) and a notch. Also enter where the scale ends (**Scale up to**).
- **Underfloor loops** with the flow in l/min, read on the flow meter of the manifold.
- **AFC valves** control the flow themselves. With them the pipe length hardly matters; what counts is a large enough pipe diameter.

![Rooms with their emitters, grouped by circuit](shot:house-rooms)

> If all valves are at their maximum, hydraulic balancing was probably never done. That is the normal case, and exactly what the app helps with.

While balancing is in progress, the heating curve, the presets and the assignment of rooms to circuits are locked. Change them in the balancing process instead, so the log stays complete.

## Start page and what is due {#anstehend}

Above your houses the start page shows what is due: open the thermostats, record the outdoor temperature, give feedback, apply a recommendation or complete balancing. A tap on an entry takes you to the right place.

![Due task on the start page](shot:start-due)

## What is optional {#optional}

The balancing itself needs no plans, no pipes and no building envelope. These areas help if you want to know more:

- [Plans and pipe network](/hilfe/plaene): pipe lengths per room, so you know which rooms to throttle first.
- [Building envelope and heat load](/hilfe/huelle): an estimate of the heat load per room and for the house, e.g. before replacing the heating.
- [Summary and export](/hilfe/export): everything at a glance, to print or as a file.

## Language and appearance {#einstellungen}

The **gear** at the top right sets the language (Deutsch or English) and the appearance: as the system, light, dark or **Christmas**, with fir green and gentle snowfall. Both apply to the device you set them on; another device keeps its own choice. On your first visit the language follows your browser.

> If your device is set to reduce motion, no snow falls. The colours stay.
