import type { ReactNode } from 'react';

// D-43: line graphics in the text colour (currentColor), 1.5 px strokes whatever the
// size (.gfx sets vector-effect), round ends. Decorative: hidden from screen readers,
// the text next to them carries the meaning.

function Svg({ viewBox, className, children }: { viewBox: number; className?: string; children: ReactNode }) {
  return (
    <svg
      viewBox={`0 0 ${viewBox} ${viewBox}`}
      fill="none"
      stroke="currentColor"
      strokeWidth={1.5}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      className={['gfx shrink-0', className].filter(Boolean).join(' ')}
    >
      {children}
    </svg>
  );
}

/** The heating curve that turns into a radiator. Keep in step with public/favicon.svg. */
export const LOGO_PATH = 'M4 38 C10 38 15 35 16 30 V13 a3 3 0 0 1 6 0 V31 a3 3 0 0 0 6 0 V13 a3 3 0 0 1 6 0 V31 H44';

export function Logo({ className }: { className?: string }) {
  return (
    <Svg viewBox={48} className={className}>
      <path d={LOGO_PATH} />
    </Svg>
  );
}

const ART = {
  // The manual (D-44): an open book with a question mark
  help: (
    <>
      <path d="M8 15 C16 12 25 13 32 18 C39 13 48 12 56 15 V50 C48 47 39 48 32 53 C25 48 16 47 8 50 Z" />
      <path d="M32 18 V53" />
      <path d="M41 27 a4 4 0 1 1 5.5 3.7 c-1 .4 -1.5 1.1 -1.5 2.1 V34" />
      <path d="M45 39 V39.2" strokeWidth={2.4} />
      <path d="M15 24 H25 M15 30 H25 M15 36 H23" />
    </>
  ),
  house: (
    <>
      <path d="M9 30 L32 11 L55 30" />
      <path d="M15 25 V52 H49 V25" />
      <rect x="21" y="29" width="11" height="9" rx="1" />
      <path d="M21 48 V44 a1.5 1.5 0 0 1 3 0 V48 a1.5 1.5 0 0 0 3 0 V44 a1.5 1.5 0 0 1 3 0 V48" />
      <path d="M38 52 V38 H44 V52" />
    </>
  ),
  // Heating curve lowered step by step (D-03)
  process: (
    <>
      <path d="M12 10 V52 H55" />
      <path d="M14 47 C28 45 40 35 51 17" />
      <path d="M14 51 C28 49 40 41 51 25" strokeDasharray="3 3" />
      <path d="M36 33 V40 M33.5 37.5 L36 40 L38.5 37.5" />
    </>
  ),
  plans: (
    <>
      <rect x="10" y="12" width="44" height="40" rx="1" />
      <path d="M33 12 V28 M33 38 V52" />
      <path d="M33 38 H43 A10 10 0 0 0 33 28" />
      <path d="M16 46 H25 V20 H46" strokeDasharray="3 3" />
      <rect x="13" y="43.5" width="5" height="5" rx="1" />
    </>
  ),
  view3d: (
    <>
      <path d="M32 10 L53 21 L32 32 L11 21 Z" />
      <path d="M11 21 V43 L32 54 L53 43 V21" />
      <path d="M32 32 V54" />
      <path d="M11 32 L32 43 L53 32" strokeDasharray="3 3" />
    </>
  ),
  // Wall section: masonry, insulation, render; heat going out
  envelope: (
    <>
      <path d="M27 9 V55 M35 9 V55 M41 9 V55" />
      <path d="M35 12 L41 17 L35 22 L41 27 L35 32 L41 37 L35 42 L41 47 L35 52" />
      <path d="M6 26 q3 -4 6 0 t6 0 t6 0" />
      <path d="M20 22.5 L24 26 L20 29.5" />
      <path d="M45 38 q2.5 -3 5 0 t5 0" />
      <path d="M52 35.5 L55 38 L52 40.5" />
    </>
  ),
  summary: (
    <>
      <path d="M17 8 H39 L47 16 V56 H17 Z" />
      <path d="M39 8 V16 H47" />
      <path d="M23 24 H41 M23 30 H41 M23 36 H34" />
      <path d="M25 50 V46 M30 50 V42 M35 50 V45 M40 50 V40" />
    </>
  ),
} as const;

export type ArtName = keyof typeof ART;

/** Motif of an area of the app, next to its title and on the links to it. */
export function Art({ name, className }: { name: ArtName; className?: string }) {
  return (
    <Svg viewBox={64} className={className}>
      {ART[name]}
    </Svg>
  );
}

const ICONS = {
  too_cold: (
    <>
      <path d="M12 3 V21 M4.2 7.5 L19.8 16.5 M4.2 16.5 L19.8 7.5" />
      <path d="M9.5 4.5 L12 7 L14.5 4.5 M9.5 19.5 L12 17 L14.5 19.5" />
    </>
  ),
  perfect: <path d="M5 12.5 L10 17 L19 7" />,
  edit: (
    <>
      <path d="M4 20 L4.8 16.2 L15.5 5.5 a2.1 2.1 0 0 1 3 3 L7.8 19.2 Z" />
      <path d="M13.5 7.5 L16.5 10.5" />
    </>
  ),
  too_warm: <path d="M12 3 C12 7 6.5 9 6.5 14.5 a5.5 5.5 0 0 0 11 0 c0 -2.5 -1.5 -4.5 -3 -5.5 c0 2 -1 3 -2.2 3.3 C13.3 9 13 6 12 3 Z" />,
  help: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M9.5 9.5 a2.5 2.5 0 1 1 3.6 2.25 c-.7 .35 -1.1 .9 -1.1 1.6 V14" />
      <path d="M12 17.25 V17.35" strokeWidth={2.2} />
    </>
  ),
  settings: (
    <>
      <circle cx="12" cy="12" r="3" />
      <path d="M12 2.5 l1.6 2.6 l3 -.9 l.6 3 l2.9 1.1 l-1.3 2.7 l1.3 2.7 l-2.9 1.1 l-.6 3 l-3 -.9 l-1.6 2.6 l-1.6 -2.6 l-3 .9 l-.6 -3 l-2.9 -1.1 l1.3 -2.7 l-1.3 -2.7 l2.9 -1.1 l.6 -3 l3 .9 Z" />
    </>
  ),
  system: <path d="M4 5h16v11H4zM9 20h6M12 16v4" />,
  light: (
    <>
      <circle cx="12" cy="12" r="4" />
      <path d="M12 4V2M12 22v-2M4 12H2M22 12h-2M5.6 5.6 4.2 4.2M19.8 19.8l-1.4-1.4M5.6 18.4l-1.4 1.4M19.8 4.2l-1.4 1.4" />
    </>
  ),
  dark: <path d="M20 14.5A8 8 0 0 1 9.5 4 8 8 0 1 0 20 14.5z" />,
  christmas: (
    <>
      <path d="M12 4.5 L7.5 10.5 H10 L6 15.5 H9 L5 20 H19 L15 15.5 H18 L14 10.5 H16.5 Z" />
      <path d="M12 20 V22.5 M12 1.5 V2.5" />
    </>
  ),
  language: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M3 12 H21 M12 3 c-3 3.2 -3 14.8 0 18 M12 3 c3 3.2 3 14.8 0 18" />
    </>
  ),
  offline: (
    <>
      <path d="M8 18.5 H17 a3.5 3.5 0 0 0 .5 -7 a5 5 0 0 0 -9.5 -1 a4 4 0 0 0 0 8 Z" />
      <path d="M4 4 L20 20" />
    </>
  ),
} as const;

export type IconName = keyof typeof ICONS;

export function Icon({ name, className = 'h-5 w-5' }: { name: IconName; className?: string }) {
  return (
    <Svg viewBox={24} className={className}>
      {ICONS[name]}
    </Svg>
  );
}

/** Page title with the area's motif. */
export function PageTitle({ art, children, after }: { art: ArtName; children: ReactNode; after?: ReactNode }) {
  return (
    <div className="flex min-w-0 items-center gap-3">
      <Art name={art} className="h-11 w-11" />
      <h1 className="min-w-0 text-2xl font-semibold tracking-tight">{children}</h1>
      {after}
    </div>
  );
}
