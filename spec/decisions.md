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

## Non-functional requirements

Engineering rules the specification does not set (spec §7 covers usability). Each one is checked automatically where that is possible.

| # | Topic | Decision |
| :--- | :--- | :--- |
| D-25 | Tests | No global coverage percentage: it rewards tests of trivial code. Instead: **decision engine** (`packages/shared/src/engine`): every row of the decision matrix and every engine decision (D-05 to D-07, D-17 to D-24) has a test, and CI enforces at least 90 % branch and 95 % line, statement and function coverage. **API**: every guardrail (weather gate, version conflicts, permissions, idempotent replays) is tested against a real PostgreSQL. **UI**: no coverage target; a browser smoke test of the main flow (set up a house, balance, change and roll back a value) runs in CI on a phone viewport, in light and dark mode. |
| D-26 | Dependencies and supply chain | A new runtime dependency needs a reason in its PR: actively maintained, widely used, permissive licence (MIT, Apache-2.0, BSD, ISC), and no reasonable way to do it with the platform or the existing stack. No runtime resources from third-party hosts (fonts and icons are bundled). The lockfile is committed and CI installs with `npm ci`. Renovate keeps dependencies current in two lanes: normal updates come as one grouped PR a week (majors one by one) and only once a release is 3 days old, which keeps out most malicious versions published through hijacked accounts (they are usually pulled within hours to two days); updates that fix a known vulnerability (OSV advisories) are proposed at once, without release age or schedule. GitHub Actions are pinned to a commit and base images to a digest. CI scans the built image with Trivy before pushing it: a fixable CRITICAL finding fails the build; an accepted finding goes in `.trivyignore.yaml` with an expiry date. The runtime image contains no package manager. |
| D-27 | Backup and restore | Production data is the PostgreSQL database (and later the uploaded plans). The stack writes a `pg_dump` every night into its data directory, which the host's restic backup covers, and keeps the last 14. A restore is tested once before the app is used for real, and after every PostgreSQL major upgrade. Migrations only go forward: before deploying a version with a new migration, take a dump. |
| D-28 | Accessibility | Target: WCAG 2.2 level AA. Text reaches a contrast of 4.5:1 on both surfaces in light and dark mode (checked by a test on the palette); state is never shown by colour alone (badges carry text); every input has a label; everything works with the keyboard and shows a visible focus ring; the actions used while balancing are at least 44 px high (WCAG AA needs 24 px; the app is used one-handed at the boiler); animations stop when the system asks for reduced motion. |
| D-29 | Dark mode | The app follows the system setting by default. A switch in the header (Wie System / Hell / Dunkel) overrides it per device (stored in the browser). Dark mode has its own accent colours, tuned for contrast on dark surfaces (D-28). |

## User interface

| # | Topic | Decision |
| :--- | :--- | :--- |
| D-30 | House edit mode | The house page (generator, insulation grade, circuits, rooms, emitters) opens **read-only**, also for the owner, so that scrolling or a stray tap on the phone at the boiler changes nothing. A toggle button in the page header ("Bearbeiten" / "Fertig") switches edit mode on and off; only in edit mode are the fields editable and the add and remove actions shown. Each form still saves with its own button; switching edit mode off discards input that was not saved. Edit mode is not remembered: every visit starts read-only. The button is shown only to users who may change the house (the owner, D-04); viewers and process editors never see it. It is a UI safeguard, not a permission: the API checks rights as before. Balancing (curve and valve changes through a process) is not affected. |
| D-31 | Version display | The running version is shown small and muted at the bottom of every screen, the login screen included, so that a report or screenshot says which build it was. A release build shows the release version without the "v" (`0.4.0`), any other CI build `sha-<commit>` (as the image tag), a local build `dev`. The version is fixed at build time from the git tag, not taken from `package.json`. |
| D-32 | Editing existing entries | In edit mode (D-30) every circuit, room and emitter has a "Ändern" action that opens its form in place; the house itself (name, insulation grade) gets its own card, with "Haus löschen". An edit sends only the fields that changed. While a process is `active`, the curve (slope, shift) and the valve values (setting, flow) are locked in the form and refused by the API (`use_change_log`): they change through the process so that the change log stays complete (D-04). The form also locks an emitter's type then, since the type decides which of the two values counts. Moving a room to another circuit is locked as well, because the process evaluates rooms per circuit. A circuit, room or emitter that appears in a change log or in room feedback cannot be deleted (`has_history`): deleting it would orphan that history; rename it instead. Deleting a house archives it (processes and logs are kept). |
| D-33 | Sharing | Access is granted only through **invite links**; there is no lookup by email address, so nobody can find out who uses the app. An owner creates a link in edit mode for the whole house or for one process, with the role `editor` or `viewer`, for 1 to 20 people (default 1) and valid for 1 to 30 days (default 7). The link is shown once; only a SHA-256 hash of its token is stored. Opening it (after login) shows house, process, role and inviter before accepting. Accepting is idempotent: someone who already has at least that access is sent to the house or process without using up the link. Ownership is shared by giving another member the role `owner`; a house always keeps at least one owner (`last_owner`), so the last owner can neither leave nor step down. Everyone with access sees the list of people with access and can leave; email addresses in it are shown only to owners and to the person themselves. Owners change roles, remove people and revoke open links. Process invites use `POST /houses/:id/invites` with a `processId` instead of a separate process endpoint. |
| D-34 | Due list | The start page lists, above the houses, one entry per process in `setup` or `active` that the person can work on (owner or editor; viewers see none). The entry is the most urgent of: apply a recommendation, complete the process (owner only, all rooms perfect), give feedback (with the number of rooms missing), record the outdoor temperature (the weather gate needs a current reading), open the thermostats (`setup`), too warm to tune, and waiting for the settling period (with the date from which the next step is due). Due-now entries come first, ordered by that urgency, then upcoming ones by date. Waiting and too-warm entries are muted: they are information, not tasks. The list is computed on request from the same engine as the process page; there are no notifications (D-12). |
