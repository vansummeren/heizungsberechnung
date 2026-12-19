import { useTheme } from '../lib/theme';

// D-45: gentle snowfall for the Christmas theme. Line-drawn flakes in the text colour
// (D-43), faint so text stays readable, never in the way (pointer-events: none), hidden for people who ask
// for reduced motion and in print.
const FLAKES = Array.from({ length: 18 }, (_, i) => ({
  left: (i * 37 + 11) % 100,
  size: 8 + ((i * 7) % 4) * 3,
  duration: 14 + ((i * 5) % 9),
  delay: -((i * 13) % 20),
  drift: i % 2 === 0 ? 1 : -1,
}));

export function Snow() {
  const [theme] = useTheme();
  if (theme !== 'christmas') return null;
  return (
    <div aria-hidden="true" className="snow pointer-events-none fixed inset-0 z-20 overflow-hidden print:hidden">
      {FLAKES.map((f, i) => (
        <svg
          key={i}
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth={1.5}
          strokeLinecap="round"
          className="snowflake absolute -top-6 text-ink opacity-30"
          style={{
            left: `${f.left}%`,
            width: f.size,
            height: f.size,
            animationDuration: `${f.duration}s`,
            animationDelay: `${f.delay}s`,
            ['--drift' as string]: `${f.drift * 40}px`,
          }}
        >
          <path d="M12 3 V21 M4.2 7.5 L19.8 16.5 M4.2 16.5 L19.8 7.5" />
        </svg>
      ))}
    </div>
  );
}
