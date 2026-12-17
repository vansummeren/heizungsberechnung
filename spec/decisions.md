# Implementation decisions

Clarifications to the business specification (v4) and the technical architecture. Where this document and the two specifications disagree, this document wins.

## Data model

| # | Topic | Decision |
| :--- | :--- | :--- |
| D-01 | Heat emitters per room | New entity `heat_emitters` (0:n per room): type (radiator / underfloor loop), valve type (standard / AFC), current setting, scale maximum, and for underfloor loops a flow-meter value in l/min. `rooms.valve_preset`/`valve_max` from the architecture document move here. The "all valves at the same maximum" rule (FR-05) runs over all emitters of a circuit. |
| D-02 | Mixed rooms across circuits | Not supported. A room belongs to exactly one circuit; all its emitters are on that circuit. The heating surface type of a room (floor / radiator / mixed) is derived from its emitters. |
| D-03 | Heating curve values | Slope and shift are stored as the controller's own values (no unit conversion). The shift step size is configurable per circuit (default 3). A generic approximate curve is used only for the chart and for an **estimated** minimum supply temperature, always labelled as an estimate; the user can override it with the value read on the controller. |
| D-04 | Current settings vs. processes | Current curve and valve values live on the house topology (`circuits`, `heat_emitters`). At most one balancing process per house is `active` at a time. A process editor (`process_shares`) may change exactly those values (curves, valves) plus log changes and observations, nothing else of the house. A process viewer gets read access to the house topology it needs. |

## Decision engine

| # | Topic | Decision |
| :--- | :--- | :--- |
| D-05 | Weather gate | ≥ 12 °C: blocked. 5–11 °C: warning, user may override (override is logged). ≤ 4 °C: released. ≤ −5 °C: "very cold", slope check (phase 4) available. "Steady" = at least two outdoor readings ≥ 24 h apart differing by ≤ 3 K. Outdoor temperature is entered by the user (no weather API in v1). Phase 4 is optional and never blocks completing a process. |
| D-06 | Valid observations | A recommendation for a circuit uses only feedback recorded after the last change to that circuit (or to an emitter on it), after the settling period (default 3 days, configurable per process), with thermostats open. A room without valid feedback counts as "unknown"; the circuit gets no curve recommendation until every room has valid feedback. |
| D-07 | Rollback and stable state | A rollback is a new change-log entry (old/new swapped, referencing the original); nothing is deleted. A state is "stable" when the user marks it so, or automatically when the settling period passes without any "too cold" feedback on that circuit. |
| D-08 | Insulation grade | Four levels: unrenovated, partly renovated, renovated, new build. Each maps to a suggested starting slope inside the ranges of the specification (floor 0.3–0.8, radiator 1.0–1.6). |

## Optional modules

| # | Topic | Decision |
| :--- | :--- | :--- |
| D-09 | Envelope data | Captured and exported only; no heat-load calculation. Material is free text plus an optional U-value. |
| D-10 | 3D without room polygons | Rooms without a traced polygon are shown as a placeholder box derived from their volume (or a default size). |
| D-11 | PDF plans | One page per floor plan, chosen at upload; rendered client-side with pdf.js. |
| D-12 | Reminders | In-app only in v1 (due list on the dashboard). Web Push and email later. |

## Platform

| # | Topic | Decision |
| :--- | :--- | :--- |
| D-13 | Stack | TypeScript end to end: Fastify backend (BFF), React + Vite + Tailwind frontend, shared package for domain types and the decision engine (runs on the server and offline in the browser). PostgreSQL with SQL migrations run on startup. |
| D-14 | Deployment | Container image on GHCR built by GitHub Actions. Deployed like the other stacks in `vansummeren/lab-portainer-stacks`: Dockhand Git stack, secrets from Infisical, external access via Cloudflare Tunnel, login via Authentik (OIDC, one provider per stage). Floor plans on a bind-mounted volume instead of MinIO. |
| D-15 | Language | UI in German with Swiss spelling (de-CH: "ss" instead of "ß"), addressing the user informally with "du" throughout (imperatives in the du form). All UI strings go through i18n (i18next) so further languages can be added. Both rules are enforced by a test on the de-CH locale. |
| D-16 | OIDC claims | Avatar from the standard `picture` claim (the architecture document's `avatar_url` is not a standard claim). |

## Decision engine details

Rules the specification leaves open, as implemented in `packages/shared/src/engine/`.

| # | Topic | Decision |
| :--- | :--- | :--- |
| D-17 | Settling after opening the thermostats | The settling period (D-06) also runs after the thermostats are reported open: rooms need time to reach their steady state before the first feedback counts. |
| D-18 | Stable state needs feedback | Refines D-07: a state becomes stable automatically only if at least one valid feedback was recorded after the settling period and none of them was "too cold". A state nobody looked at is not stable. |
| D-19 | Reading the feedback of a circuit | No room too cold: "warm enough" (more than half too warm: "overall too warm"). More than half too cold and none too warm: "overall too cold". Anything else (a too-cold room next to perfect or too-warm rooms): "mixed" → valve balancing (phase 5). |
| D-20 | Step sizes | Shift: one configured step (default 3) down while rooms are warm enough; one step up when rooms are too cold before any lowering. Limit found: back to the value before the last lowering if that state was stable, otherwise to the midpoint (rounded to 0.5); the other value is offered as the alternative. Slope: −0.2 when too warm, +0.1 when too cold (spec examples), never below 0.2. Valves: one scale step per round (never below 1); underfloor loops on a flow meter: −15 %. Undersized workaround: shift +⅓ step (at least 0.5). |
| D-21 | Which rooms to throttle | Every too-warm room by one step. If no room is too warm but one is too cold, one perfect room per round, the one with the widest-open valves. A too-cold room whose own valve is not fully open is opened first. |
| D-22 | End of the shift search | The shift search of a circuit ends when the shift was raised as "limit found", or when a lowering was rolled back. Too-warm rooms after that are a balancing question, not a curve question. |
| D-23 | Phase by temperature | ≤ −5 °C: slope rules (phase 4); otherwise shift rules (phase 3). Valve balancing (phase 5) applies whenever the feedback is mixed. |
| D-24 | Completion | Phase 6 is offered only when every room is "perfect" with open valves **and** each circuit has finished its shift search (D-22) or is balanced under the slope rules at very cold weather. All rooms "perfect" before the search only shows that the curve is still too high (spec §4 phase 3: lower until it gets noticeably cool). The owner can still complete deliberately (API `force`). |
