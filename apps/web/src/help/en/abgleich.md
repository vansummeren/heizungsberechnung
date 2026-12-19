# Balancing step by step

Balancing takes days to weeks: you change one value at a time, wait until the rooms have settled, and then give feedback. After each round the app tells you what comes next.

## The idea {#prinzip}

1. **Open the thermostats**, so no thermostat head limits the heat output.
2. **Lower the heating curve**: the parallel shift goes down step by step until the rooms get noticeably too cool. Then the lower limit is found and you go back one step.
3. **Check the slope** (optional) on a very cold day around −10 °C.
4. **Balance the valves**: rooms that get too much heat are throttled, so the others get enough.
5. **Complete** and put the thermostat heads back on.

The key is never to change **two things at once**. Otherwise you cannot tell which change did what.

## Start and open the thermostats {#thermostate}

On the house page you start a new balancing process once at least one circuit with rooms exists. Only one process runs per house at a time.

First turn **all thermostat heads fully open** (level 5) or take them off. A half-closed thermostat would skew all feedback: the room would then be cold not because the curve is too low but because the valve throttles.

![Preparation: open all thermostats](shot:process-checklist)

Balancing starts once you confirm that all thermostats are open.

## Outdoor temperature and weather {#witterung}

The app asks for the current **outdoor temperature**. This decides whether a step makes sense:

- **12 °C and warmer**: blocked. Sun and wind skew the result too much.
- **5 to 11 °C**: borderline. Changes are possible, but only with explicit confirmation, which is logged.
- **4 °C and colder**: released, good conditions for lowering the parallel shift.
- **−5 °C and colder**: very cold, now the slope can be judged as well.

The temperature should be **steady** for a day: the app wants two readings at least 24 hours apart that differ by no more than 3 degrees. A reading counts for 12 hours; after that the app asks again.

![Outdoor temperature, released](shot:process-weather)

## Settling {#einschwingen}

After every change the house needs time until the rooms have adjusted, with underfloor heating especially. The app therefore waits **three days** before feedback for that circuit counts. This period also runs after the thermostats are opened.

Feedback given while settling is stored but only counted afterwards. The app shows when settling ends.

## Give feedback {#rueckmeldung}

Walk through the rooms and say for each how it feels: **too cold**, **perfect** or **too warm**, compared with its target temperature. If you have a thermometer you can add the measured value; it is not required.

The **Thermostats fully open** box should be ticked. Feedback with closed thermostats does not count.

![Room feedback with too cold, perfect and too warm](shot:process-rooms)

A recommendation comes only once every room of the circuit has valid feedback, that is feedback after settling.

## The recommendation {#empfehlung}

For each circuit the app shows the current setting, an estimated supply temperature and the **recommendation** with the new value. **Apply** enters the change into the log. Then set the value on the controller, if you have not done so already.

![Recommendation for the radiator circuit](shot:process-circuit)

This is how the app reads the feedback of a circuit:

- **No room too cold**: the heating curve is still too high. Lower the parallel shift by one step, deliberately going too far: the lower limit is only found once it gets noticeably too cool.
- **Too cold overall after a lowering**: the limit is found. The app recommends the value before the last lowering if that state was stable, otherwise the midpoint between old and new value. It offers the other value as an alternative.
- **Too cold overall before any lowering**: raise the parallel shift by one step.
- **Too warm in very cold weather (−5 °C and colder)**: the curve is too steep, the slope goes down by 0.2. **Too cold**: it is too flat, the slope goes up by 0.1. A small correction of the parallel shift may be needed afterwards.
- **Mixed picture**, e.g. one room too cold, others perfect or too warm: now the valves are next (see below).

Under **Change value manually** you can enter a value yourself at any time, e.g. if you already changed something on the controller. That goes into the log as well.

## Throttle valves {#ventile}

With a mixed picture some rooms get too much heating water and others too little. Water always takes the path of least resistance: rooms on short pipes, close to the manifold, get more at the same preset.

- Every room that is **too warm** is throttled by one step (underfloor loops: flow −15 %).
- If no room is too warm but one is too cold, **one** perfect room is throttled per round, the one with the most open valve.
- If the cold room's own valve is not fully open, it is opened first.

If you know the pipe lengths from the [plans](/hilfe/plaene#laengen), the app throttles the room on the shorter pipe first when there is a tie.

> One step per round, then wait and see. A room that stays too cold with its valve fully open probably has a radiator that is too small. See [A room stays cold](/hilfe/probleme#bleibt-kalt).

## Change log and rolling back {#protokoll}

Every change is in the **change log** with its old and new value, time, outdoor temperature and reason. **Roll back** restores the old value; that is a new entry, nothing is deleted.

![Change log with one lowering](shot:process-log)

**Mark as stable** records that a state worked well. The app also marks a state stable by itself when feedback came in after settling and none of it was "too cold". It uses stable states when the lower limit is found.

## Completing {#abschluss}

You can complete once all rooms are **perfect** with fully open valves and the lower limit has been found for every circuit. If all rooms are perfect before you lowered anything, the curve is probably still too high: keep lowering.

After completing, **put the thermostat heads back on** and set the temperature you want. From now on the thermostats only cut back when extra heat comes in, e.g. from the sun or the oven. Fluctuations of 1 to 2 degrees are normal.
