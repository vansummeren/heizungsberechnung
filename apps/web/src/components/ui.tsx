import type { ButtonHTMLAttributes, InputHTMLAttributes, ReactNode, SelectHTMLAttributes } from 'react';
import { useId } from 'react';

const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ');

export function Card({ title, aside, children, className }: { title?: ReactNode; aside?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={cx('rounded-xl border border-hairline bg-surface-raised p-4 sm:p-5', className)}>
      {(title || aside) && (
        <header className="mb-3 flex items-baseline justify-between gap-3">
          {title && <h2 className="text-base font-semibold tracking-tight">{title}</h2>}
          {aside && <div className="text-sm text-ink-muted">{aside}</div>}
        </header>
      )}
      {children}
    </section>
  );
}

type Variant = 'primary' | 'secondary' | 'ghost' | 'danger';
const VARIANTS: Record<Variant, string> = {
  primary: 'bg-ink text-surface hover:opacity-90',
  secondary: 'border border-hairline hover:bg-surface',
  ghost: 'text-ink-muted hover:text-ink hover:bg-surface',
  danger: 'text-warm hover:bg-warm/10',
};

export function Button({ variant = 'secondary', className, ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant }) {
  return (
    <button
      type="button"
      {...props}
      className={cx(
        'inline-flex min-h-10 items-center justify-center gap-2 rounded-lg px-4 text-sm font-medium transition disabled:cursor-not-allowed disabled:opacity-40',
        VARIANTS[variant],
        className,
      )}
    />
  );
}

export function Field({ label, hint, children }: { label: ReactNode; hint?: ReactNode; children: (id: string) => ReactNode }) {
  const id = useId();
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={id} className="text-sm font-medium">
        {label}
      </label>
      {children(id)}
      {hint && <p className="text-xs text-ink-muted">{hint}</p>}
    </div>
  );
}

const inputClass =
  'min-h-10 w-full rounded-lg border border-hairline bg-surface px-3 text-base outline-none focus:border-ink/40 focus:ring-2 focus:ring-ink/10';

export function Input(props: InputHTMLAttributes<HTMLInputElement>) {
  return <input {...props} className={cx(inputClass, props.type === 'number' && 'num', props.className)} />;
}

export function Select(props: SelectHTMLAttributes<HTMLSelectElement>) {
  return <select {...props} className={cx(inputClass, 'pr-8', props.className)} />;
}

type Tone = 'neutral' | 'cold' | 'perfect' | 'warm' | 'gate';
const TONES: Record<Tone, string> = {
  neutral: 'border-hairline text-ink-muted',
  cold: 'border-cold/30 bg-cold/10 text-cold',
  perfect: 'border-perfect/30 bg-perfect/10 text-perfect',
  warm: 'border-warm/30 bg-warm/10 text-warm',
  gate: 'border-gate/30 bg-gate/10 text-gate',
};

export function Badge({ tone = 'neutral', children }: { tone?: Tone; children: ReactNode }) {
  return <span className={cx('inline-flex items-center rounded-full border px-2 py-0.5 text-xs font-medium', TONES[tone])}>{children}</span>;
}

export function Notice({ tone = 'neutral', children }: { tone?: Tone; children: ReactNode }) {
  return <div className={cx('rounded-lg border px-3 py-2 text-sm', TONES[tone], tone !== 'neutral' && 'text-ink')}>{children}</div>;
}

/** Contextual explanation of a technical term (NFR: explain terms in context). */
export function Explain({ term, children }: { term: ReactNode; children: ReactNode }) {
  return (
    <details className="group text-sm">
      <summary className="cursor-pointer list-none text-ink-muted underline decoration-dotted underline-offset-4 hover:text-ink">{term}</summary>
      <p className="mt-1 text-ink-muted">{children}</p>
    </details>
  );
}

/** Large tabular value with a label, for the numbers people compare at the boiler. */
export function Figure({ label, value, sub }: { label: ReactNode; value: ReactNode; sub?: ReactNode }) {
  return (
    <div className="min-w-0">
      <div className="text-xs font-medium uppercase tracking-wide text-ink-muted">{label}</div>
      <div className="num text-3xl font-semibold tracking-tight">{value}</div>
      {sub && <div className="text-xs text-ink-muted">{sub}</div>}
    </div>
  );
}

export { cx };
