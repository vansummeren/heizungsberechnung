# Technical Architecture & Implementation Specification: Thermal Balancing Web App

This specification defines the technical architecture, runtime topology, security model, persistence layer, and frontend system for the containerized web application supporting guided thermal and hydraulic balancing. It complements the v4 Business Specification by translating the generic domain model—arbitrary heat generators, multiple circuits with distinct supply temperatures, manifolds, pipe runs with varying diameters, optional floor plans, optional building envelopes, and optional 3D views—into an implementable, multi-user web platform with a typography-first user interface.

---

## 1. Architectural Goals and System Boundaries

Designing software for ambitious DIY homeowners requires balancing two competing pressures: the core balancing workflow must feel effortless on a smartphone in a basement boiler room, while optional power features—such as floor plan tracing, pipe-length estimation, and 3D building inspection—must integrate cleanly without slowing down everyday interactions. At the same time, because the application is explicitly positioned outside professional or regulatory compliance workflows, the architecture avoids heavy audit-trail cryptography, government subsidy form generators, and IoT hardware integrations.

The following table maps each primary product and technical requirement to its architectural driver and explicit system boundary.

| Requirement Area | Architectural Driver | Explicit Boundary (Out of Scope) |
| :--- | :--- | :--- |
| Containerized Web App | Stateless application containers behind a reverse proxy for predictable self-hosted or cloud deployment | Native iOS/Android binaries or desktop Electron wrappers |
| OIDC & Multi-User Access | IdP-gated login with automatic Just-in-Time (JIT) profile creation and local role-based sharing | Local username/password management or self-hosted user registration |
| Multi-Process & Sharing | Clean separation between static house topology and iterative balancing runs, shareable across users | Public anonymous browsing or cross-tenant global directories |
| Boiler-Room Usability | Progressive Web App (PWA) caching and offline mutation queue for low-connectivity basements | Real-time IoT polling or direct API control of boilers and smart valves |
| Optional 2D Plans & 3D View | Lightweight 2D SVG/Canvas plan overlay and lazy-loaded client-side 3D rendering | Server-side CAD/BIM parsing or automated normative heat-load certification |
| Sleek, Fast, Responsive UI | Typography-driven visual hierarchy with tabular numerals and mobile-first progressive disclosure | Heavy UI component bloat or blocking multi-step setup wizards |

Establishing these boundaries up front keeps the container footprint small and ensures engineering effort goes into responsive UX, reliable offline sync, and clean multi-user isolation. The next section details the concrete container topology and recommended technology stack.

---

## 2. Containerized System Architecture and Recommended Stack

To protect OIDC tokens, simplify cross-origin handling, and keep deployment straightforward in Docker or Kubernetes environments, the application should follow a **Backend-for-Frontend (BFF)** architecture. In this model, the browser communicates exclusively with the application server over HTTPS using `HttpOnly`, `SameSite=Lax` session cookies, while the backend handles OIDC token exchange, refresh, and authorization checks against the database.

The runtime topology separates stateless compute from stateful storage so application containers can be restarted or scaled without data loss. The table below outlines the recommended container components and stack choices.

| Component | Recommended Technology | Responsibility in the System |
| :--- | :--- | :--- |
| Reverse Proxy & TLS | Caddy or Traefik | Terminates HTTPS, enforces security headers, routes traffic to the web/API container, and handles large floor-plan upload limits |
| Frontend Web App (PWA) | TypeScript, React (or SvelteKit), Vite, Tailwind CSS | Renders the typography-first UI, manages offline Service Worker caching, 2D plan overlay, and lazy-loaded Three.js 3D view |
| Backend API & BFF | TypeScript (Node.js/Fastify) or Go (Echo/Chi) | Executes OIDC authentication, JIT user provisioning, house/process ACLs, decision-engine rules, and signed file access |
| Relational Database | PostgreSQL (with automatic schema migrations) | Stores users, sharing memberships, house topology, pipe runs, envelope data, balancing processes, change logs, and observations |
| Object / File Storage | S3-compatible bucket (e.g., MinIO) or persistent volume | Stores uploaded floor plan images and PDFs outside the database, served only through authenticated endpoints |
| Background Job Runner | Lightweight in-process scheduler or worker container | Evaluates multi-day observation timers (such as 3–7 day waiting periods after a curve adjustment) and dispatches optional Web Push or email reminders |

Keeping the 2D/3D geometry rendering and the offline queue on the client reduces server CPU load to simple JSON CRUD operations and occasional file streaming. Next, we examine how OIDC authentication connects to multi-user sharing and process isolation.

---

## 3. Identity, OIDC Authentication, and Multi-User Sharing Model

A common pitfall in multi-user applications is treating OIDC as both authentication and authorization. Here, the external Identity Provider (IdP) acts strictly as the gatekeeper that decides **who is allowed to log in**, while the application database governs **which houses and balancing processes** a user can view or edit.

### 3.1 IdP-Gated OIDC Flow and Just-in-Time Profile Creation

Authentication uses the standard **OIDC Authorization Code Flow with PKCE** orchestrated by the BFF container. Because access to the application is controlled at the IdP level, any user who successfully completes the IdP login and returns a valid ID token is permitted to enter the workspace.

The login and automatic profile creation sequence executes in four steps:

1. **Login Initiation**: An unauthenticated user is redirected by the BFF to the configured OIDC provider with `openid profile email` scopes and a cryptographically random `state` and `code_verifier`.
2. **Token Exchange & Validation**: Upon callback, the BFF exchanges the authorization code for tokens, validates the ID token signature against the IdP's JWKS endpoint, and verifies `iss`, `aud`, and expiration.
3. **JIT Profile Provisioning**: The backend looks up the user by the immutable composite key `(oidc_issuer, oidc_subject)`. If no local record exists, it automatically inserts a new `User` profile using `email`, `display_name`, and `avatar_url` claims; on subsequent logins, it updates mutable display metadata if changed.
4. **Session Establishment**: The BFF stores the OIDC refresh/access tokens encrypted server-side (or in an encrypted session store) and issues a short-lived, `HttpOnly`, `Secure`, `SameSite=Lax` session cookie to the browser.

This pattern ensures zero manual user administration inside the app while preventing OIDC tokens from ever leaking into browser `localStorage`.

### 3.2 House- and Process-Level Access Control

Once authenticated, a user can manage multiple houses, initiate multiple balancing processes per house (for example, one run after a renovation and another run in a colder winter), and share access with family members, co-owners, or fellow DIYers. Every API query and mutation must enforce row-level membership checks against `house_memberships` and `process_shares` rather than trusting client-supplied IDs.

The permission model uses three clear roles designed for collaborative DIY use rather than enterprise bureaucracy.

| Role | House & Topology Scope | Balancing Process & Log Scope | Sharing & Administration |
| :--- | :--- | :--- | :--- |
| Owner | Create, edit, and archive house, heat generators, circuits, manifolds, plans, and envelope data | Start new balancing processes, edit curves/valves, log observations, rollback changes, export data | Invite or remove collaborators, change roles, transfer ownership, delete house |
| Editor | Update room target temperatures and valve presets (envelope data and pipe runs are owner-only, D-04, D-42) | Log outdoor temperatures, record room feedback, apply and rollback heating curve or valve changes | View collaborator list; cannot invite, remove, or delete the house |
| Viewer | Read-only access to house topology, 2D floor plans, and 3D visualization | Read-only access to active curves, change log, observations, and exported summaries | Cannot modify data or manage sharing |

Sharing works via **time-limited invite links** (containing a single-use or bounded-use cryptographic token bound to a target house or specific process and role) or **direct email/handle lookup** for users who already have a JIT-provisioned profile. When a collaborator accepts an invite, they immediately see the shared house or balancing process in their workspace switcher.

---

## 4. Relational Persistence, Multi-Process Versioning, and Plan Storage

Because a homeowner may run multiple balancing cycles over time—or test a new heating season setup without overwriting last winter's baseline—the database must cleanly separate **static building topology** from **time-bound balancing processes**. If a user starts a second balancing process for the same house, the rooms, manifolds, and pipe runs remain intact while the new process receives its own `ChangeLog` and `Observation` timeline initialized from the current curve and valve state.

The following table maps the v4 Business Specification entities to their relational PostgreSQL schema and storage responsibilities.

| Table / Entity | Key Columns & Relationships | Purpose in Multi-User & Multi-Process Architecture |
| :--- | :--- | :--- |
| `users` | `id`, `oidc_issuer`, `oidc_subject`, `email`, `display_name`, `created_at` | Stores JIT-provisioned profiles keyed uniquely on `(oidc_issuer, oidc_subject)` |
| `houses` | `id`, `name`, `insulation_grade`, `created_by`, `created_at` | Top-level tenant boundary for all topology, plans, and sharing memberships |
| `house_memberships` | `house_id`, `user_id`, `role` (`owner`/`editor`/`viewer`), `invited_by` | Enforces row-level access control across all house and process endpoints |
| `process_shares` | `process_id`, `user_id`, `role` (`editor`/`viewer`), `invited_by` | Allows sharing a specific balancing process independently without granting full house-level edits |
| `heat_generators` | `id`, `house_id`, `type` (`oil`/`gas`/`heat_pump`/`other`), `model`, `manual_notes` | Supports arbitrary heat sources and manufacturer-specific menu terminology notes |
| `circuits` | `id`, `house_id`, `generator_id`, `name`, `distribution_type`, `current_slope`, `current_shift` | Represents outgoing lines/circuits with independent supply temperatures and heating curves |
| `manifolds` | `id`, `house_id`, `floor_plan_id`, `name`, `pos_x`, `pos_y`, `pos_z` | Stores heating sub-distribution manifolds (*Unterverteilungen*) and their spatial coordinates |
| `pipe_runs` | `id`, `circuit_id`, `manifold_id`, `room_id`, `diameter_mm`, `estimated_length_m`, `path_geojson` | Captures pipe segments with varying diameters and lengths estimated from plans or manual input |
| `floor_plans` | `id`, `house_id`, `floor_label`, `elevation_m`, `storage_key`, `scale_px_per_m` | References uploaded floor-plan files in object/volume storage with calibration scale |
| `rooms` | `id`, `house_id`, `circuit_id`, `manifold_id`, `name`, `floor_label`, `volume_m3`, `target_temp_c`, `valve_type`, `valve_preset`, `valve_max` | Generic room inventory supporting floor heating, radiators, AFC valves, or mixed setups |
| `room_surfaces` | `id`, `room_id`, `kind`, `parent_id`, `edge_index` or `area_m2`, `construction` or `u_value`, `adjacency`, `adjacent_room_id` | Optional `0:n` envelope surfaces (walls, windows, doors, floors, ceilings) with their adjacency; see D-42 |
| `balancing_processes` | `id`, `house_id`, `name`, `status` (`setup`/`active`/`completed`/`archived`), `started_at` | Isolates multiple balancing runs per house so users can compare or restart seasons cleanly |
| `change_logs` | `id`, `process_id`, `target_type`, `target_id`, `parameter_name`, `old_value`, `new_value`, `outdoor_temp_c`, `created_by`, `created_at` | Practical DIY rollback journal recording who changed what, when, and from which baseline |
| `observations` | `id`, `process_id`, `room_id`, `outdoor_temp_c`, `feedback` (`too_cold`/`perfect`/`too_warm`), `measured_temp_c`, `valves_open`, `created_at` | Feeds the deterministic decision engine (15 °C warning, 4 °C shift phase, -10 °C slope check) |

Uploaded floor plans (PNG, JPEG, WebP, or PDF) are validated for MIME type and file size on upload, stripped of executable metadata, and stored in object/volume storage under non-guessable keys. The backend streams or signs plan URLs only after verifying the caller's `house_memberships` or `process_shares` record.

---

## 5. Boiler-Room Offline Resilience, 2D Plan Tracing, and Lazy 3D

The application serves two distinct physical contexts: standing in front of a boiler in a basement with poor Wi-Fi, and sitting at a desk or walking through rooms to map pipes and building envelopes. Treating both contexts identically either bloats the mobile bundle or breaks usability underground.

### 5.1 Offline-First PWA Synchronization

When a user opens an active balancing process, the PWA caches the house's circuits, rooms, current valve presets, and recent `ChangeLog` entries in **IndexedDB** via a Service Worker. If connectivity drops in the boiler room, the user can still inspect manufacturer menu notes, view previous settings for rollback, and record new `ChangeLog` or `Observation` entries.

Offline mutations are stored in a local outbox with client-generated UUIDs and timestamps. Once connectivity returns, the Service Worker replays the queue sequentially against idempotent API endpoints; if a shared collaborator modified the same parameter in the meantime, the UI flags the conflict clearly and lets the user choose which value to keep.

### 5.2 Interactive 2D Floor Plan Overlay and Pipe-Length Estimation

For users who choose the optional floor-plan workflow, the frontend provides a lightweight **2D SVG/Canvas workspace** layered over the uploaded plan image (or rendered PDF page). The workflow stays intentionally simple for DIYers:

1. **Scale Calibration**: The user draws a single reference line across a known wall or doorway and enters its length in meters to compute `scale_px_per_m`.
2. **Node Placement**: The user taps to place the heat generator, one or more manifolds (*Unterverteilungen*), and room markers.
3. **Pipe-Run Tracing**: Clicking from a generator to a manifold or room creates a polyline (`path_geojson`) whose horizontal length is calculated automatically from the calibrated scale, with an optional vertical drop/rise input for floor transitions, and tags the segment with its recorded pipe diameter.

This gives practical pipe-length estimates for diagnosing under-supplied distant rooms without requiring CAD expertise.

### 5.3 On-Demand 3D Building and Circuit Visualization

The optional 3D view is built with **Three.js** (or React Three Fiber) and strictly **code-split and lazy-loaded** so the core balancing app never pays its download or memory cost unless the user opens the 3D tab. From the stored `elevation_m`, room polygons or bounding boxes, `manifolds`, and `pipe_runs`, the client constructs a clean stacked-floor model:

* **Floor & Wall Transparency**: Each floor can be toggled or exploded vertically so users can inspect basement-to-attic routing at a glance.
* **Color-Coded Supply Circuits**: Outgoing circuits and pipe runs are colored by supply temperature level (for example, warm amber/red for high-temperature radiator circuits and cool blue/teal for low-temperature underfloor loops), with line thickness scaled to pipe diameter.
* **Live Balancing Status Overlay**: Rooms tint subtly based on their latest `Observation` (`too_cold`, `perfect`, `too_warm`, or `undersized_suspect`), turning diagnostic feedback into an immediate spatial picture.

---

## 6. Typography-First UI Architecture and Responsive System

A sleek, modern, typography-driven interface avoids decorative clutter and treats numbers, hierarchy, and whitespace as primary design elements. Because thermal balancing revolves around comparing temperatures, curve slopes, valve numbers, and timestamps, **typographic precision directly improves usability**.

The design system is built around four concrete UI principles:

* **Strong Type Hierarchy & Tabular Numerals**: Pair a crisp geometric or neo-grotesque sans-serif (such as Inter, Geist, or Plus Jakarta Sans) with strict **tabular numerals** (`font-variant-numeric: tabular-nums`) on every temperature, slope (`0.3`–`1.6`), valve preset, pipe diameter, and timestamp. Large, high-contrast display numerals anchor the active outdoor temperature and target curve values so they remain readable in dimly lit boiler rooms.
* **Minimalist Surface & Semantic Accent Discipline**: Use a calm, neutral light/dark palette with generous whitespace, hairline borders instead of heavy drop shadows, and a restrained semantic accent palette reserved strictly for weather-gate warnings (15 °C block), balancing states (`too_cold`, `perfect`, `too_warm`), and circuit temperature levels.
* **Mobile-First Boiler Cards vs. Desktop Split-Views**: On mobile viewports, the active balancing process presents focused, one-hand-friendly action cards—weather-gate status, current curve parameters, quick room-feedback toggles, and one-tap rollback. On tablets and desktops, the layout expands into a responsive split-view showing the 2D floor plan or 3D model alongside the room list and decision-engine recommendations.
* **Progressive Disclosure for Optional Depth**: The initial setup screen asks only for the house name, heat generator type, circuits, and rooms. Optional modules—floor plan upload, pipe diameters, building envelope surfaces, and 3D visualization—sit behind clean, non-blocking drawers or tabs labeled with their purpose (such as *"Optional: Add plans & pipe runs"* or *"Optional: Envelope details for future heat pump sizing"*).

Line graphics in the text colour complement the type for orientation: a logo, one motif per area and a few icons (D-43).

With the frontend architecture and design system established, the final section defines the REST API surface and container operational standards needed to run the platform reliably.

---

## 7. API Surface and Container Operations

To keep the frontend and backend cleanly decoupled, the BFF exposes a versioned REST/JSON API (`/api/v1`) where every house- or process-scoped resource enforces `house_memberships` or `process_shares` authorization. The table below summarizes the core endpoint groups.

| Endpoint Group | Representative Routes | Core Responsibility |
| :--- | :--- | :--- |
| Auth & Profile | `GET /auth/login`, `GET /auth/callback`, `POST /auth/logout`, `GET /api/v1/me` | Orchestrates OIDC PKCE flow, JIT profile creation, and active session inspection |
| Houses & Sharing | `GET/POST /api/v1/houses`, `POST /api/v1/houses/:id/invites`, `POST /api/v1/processes/:pid/invites`, `POST /api/v1/invites/:token/accept`, `PATCH/DELETE /api/v1/houses/:id/members/:uid` | Manages multi-house workspaces, house- or process-level invites, and role assignments (`owner`/`editor`/`viewer`) |
| Topology & Plans | `CRUD /api/v1/houses/:id/circuits`, `.../manifolds`, `.../pipe-runs`, `.../rooms`, `.../envelopes`, `POST /api/v1/houses/:id/plans` | Maintains building structure, pipe diameters, optional envelope data, and authenticated plan uploads |
| Balancing & Engine | `GET/POST /api/v1/houses/:id/processes`, `POST .../changes`, `POST .../changes/:cid/rollback`, `POST .../observations`, `GET .../recommendations` | Runs multiple balancing processes per house, logs rollback entries, and evaluates the weather-gate and valve decision matrix |
| Data Export | `GET /api/v1/houses/:id/export` | Exports room lists, optional envelope areas, pipe runs, and achieved minimum supply temperatures in JSON or CSV format for future heat-pump sizing |

For reliable container operations, the backend container exposes unauthenticated `/healthz` (liveness) and `/readyz` (database and storage connectivity) probes, runs idempotent SQL migrations automatically on startup, and logs structured JSON to `stdout`. Automated daily backups should snapshot both the PostgreSQL database and the floor-plan object/volume store so shared household data remains safe across container upgrades.
