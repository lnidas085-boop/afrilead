import type { ReactNode } from "react";
import {
  CircleAlert,
  CircleCheck,
  Info,
  TriangleAlert,
  Sparkles,
  type LucideIcon,
} from "lucide-react";

/** Assemble des classes conditionnelles. */
export function cx(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(" ");
}

/* ---------------------------------- Badge ---------------------------------- */

export type BadgeTone =
  | "slate"
  | "brand"
  | "violet"
  | "fuchsia"
  | "emerald"
  | "amber"
  | "rose"
  | "sky"
  | "ink";

const BADGE_TONES: Record<BadgeTone, string> = {
  slate: "bg-slate-100 text-slate-700 ring-slate-200",
  brand: "bg-brand-50 text-brand-700 ring-brand-200",
  violet: "bg-violet-50 text-violet-700 ring-violet-200",
  fuchsia: "bg-fuchsia-50 text-fuchsia-700 ring-fuchsia-200",
  emerald: "bg-emerald-50 text-emerald-700 ring-emerald-200",
  amber: "bg-amber-50 text-amber-800 ring-amber-200",
  rose: "bg-rose-50 text-rose-700 ring-rose-200",
  sky: "bg-sky-50 text-sky-700 ring-sky-200",
  ink: "bg-ink-900 text-white ring-ink-800",
};

export function Badge({
  children,
  tone = "slate",
  icon: Icon,
  className = "",
}: {
  children: ReactNode;
  tone?: BadgeTone;
  icon?: LucideIcon;
  className?: string;
}) {
  return (
    <span
      className={cx(
        "inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-semibold leading-none ring-1 ring-inset",
        BADGE_TONES[tone],
        className,
      )}
    >
      {Icon ? <Icon className="h-3 w-3 shrink-0" aria-hidden="true" /> : null}
      {children}
    </span>
  );
}

/* ------------------------------- En-tête de page --------------------------- */

export function PageHeader({
  icon: Icon,
  eyebrow,
  title,
  description,
  actions,
  className = "",
  stackUntilXl = false,
}: {
  icon?: LucideIcon;
  eyebrow?: string;
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  className?: string;
  stackUntilXl?: boolean;
}) {
  return (
    <header
      className={cx(
        "flex animate-fade-up flex-col gap-4",
        stackUntilXl
          ? "xl:flex-row xl:items-start xl:justify-between xl:gap-6"
          : "sm:flex-row sm:items-start sm:justify-between sm:gap-6",
        className,
      )}
    >
      <div className="flex min-w-0 items-start gap-4">
        {Icon ? (
          <span className="hidden h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-brand-600 via-violet-600 to-fuchsia-500 text-white shadow-[0_12px_24px_-10px_rgba(99,102,241,0.7)] sm:flex">
            <Icon className="h-6 w-6" aria-hidden="true" />
          </span>
        ) : null}
        <div className="min-w-0">
          {eyebrow ? (
            <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-brand-600">{eyebrow}</p>
          ) : null}
          <h1 className="font-display text-[1.65rem] font-bold leading-tight tracking-tight text-slate-900 sm:text-[2rem]">
            {title}
          </h1>
          {description ? (
            <p className="mt-2 max-w-3xl text-sm leading-relaxed text-slate-600">{description}</p>
          ) : null}
        </div>
      </div>
      {actions ? (
        <div
          className={cx(
            "flex shrink-0 flex-wrap items-center gap-2",
            stackUntilXl ? "xl:justify-end" : "sm:justify-end",
          )}
        >
          {actions}
        </div>
      ) : null}
    </header>
  );
}

/* ---------------------------------- Alerte --------------------------------- */

export type AlertTone = "info" | "success" | "warning" | "danger" | "brand";

const ALERT_STYLES: Record<
  AlertTone,
  { wrap: string; tile: string; title: string; body: string }
> = {
  info: {
    wrap: "bg-sky-50/80 ring-sky-200/80",
    tile: "bg-sky-100 text-sky-700",
    title: "text-sky-950",
    body: "text-sky-900/80",
  },
  success: {
    wrap: "bg-emerald-50/80 ring-emerald-200/80",
    tile: "bg-emerald-100 text-emerald-700",
    title: "text-emerald-950",
    body: "text-emerald-900/80",
  },
  warning: {
    wrap: "bg-amber-50/80 ring-amber-200/80",
    tile: "bg-amber-100 text-amber-700",
    title: "text-amber-950",
    body: "text-amber-900/80",
  },
  danger: {
    wrap: "bg-rose-50/80 ring-rose-200/80",
    tile: "bg-rose-100 text-rose-700",
    title: "text-rose-950",
    body: "text-rose-900/80",
  },
  brand: {
    wrap: "bg-brand-50/80 ring-brand-200/80",
    tile: "bg-brand-100 text-brand-700",
    title: "text-brand-950",
    body: "text-brand-900/80",
  },
};

const ALERT_ICONS: Record<AlertTone, LucideIcon> = {
  info: Info,
  success: CircleCheck,
  warning: TriangleAlert,
  danger: CircleAlert,
  brand: Sparkles,
};

export function Alert({
  tone = "info",
  title,
  children,
  icon,
  action,
  className = "",
}: {
  tone?: AlertTone;
  title?: ReactNode;
  children?: ReactNode;
  icon?: LucideIcon;
  action?: ReactNode;
  className?: string;
}) {
  const styles = ALERT_STYLES[tone];
  const Icon = icon ?? ALERT_ICONS[tone];
  return (
    <div
      role={tone === "danger" || tone === "warning" ? "alert" : undefined}
      className={cx(
        "flex flex-col gap-3 rounded-2xl px-4 py-3.5 text-sm ring-1 sm:flex-row sm:items-start sm:justify-between",
        styles.wrap,
        className,
      )}
    >
      <div className="flex min-w-0 items-start gap-3">
        <span
          className={cx(
            "mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl",
            styles.tile,
          )}
        >
          <Icon className="h-4 w-4" aria-hidden="true" />
        </span>
        <div className={cx("min-w-0 leading-relaxed", styles.body)}>
          {title ? <p className={cx("font-semibold", styles.title)}>{title}</p> : null}
          {children ? <div className={title ? "mt-0.5" : ""}>{children}</div> : null}
        </div>
      </div>
      {action ? <div className="flex shrink-0 items-center gap-2 sm:pl-3">{action}</div> : null}
    </div>
  );
}

/* --------------------------------- Vide / erreur --------------------------- */

export function EmptyState({
  icon: Icon,
  title,
  description,
  children,
  className = "",
}: {
  icon?: LucideIcon;
  title: ReactNode;
  description?: ReactNode;
  children?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cx("flex flex-col items-center px-5 py-12 text-center sm:px-8 sm:py-16", className)}>
      {Icon ? (
        <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-gradient-to-br from-brand-50 to-violet-50 text-brand-600 ring-1 ring-brand-100">
          <Icon className="h-7 w-7" aria-hidden="true" />
        </span>
      ) : null}
      <h3 className="mt-4 font-display text-lg font-bold tracking-tight text-slate-900">{title}</h3>
      {description ? (
        <p className="mt-1.5 max-w-md text-sm leading-relaxed text-slate-500">{description}</p>
      ) : null}
      {children ? (
        <div className="mt-5 flex flex-wrap items-center justify-center gap-2">{children}</div>
      ) : null}
    </div>
  );
}

/* --------------------------------- Statistique ----------------------------- */

const STAT_TONES = {
  brand: "bg-brand-50 text-brand-600 ring-brand-100",
  violet: "bg-violet-50 text-violet-600 ring-violet-100",
  fuchsia: "bg-fuchsia-50 text-fuchsia-600 ring-fuchsia-100",
  emerald: "bg-emerald-50 text-emerald-600 ring-emerald-100",
  amber: "bg-amber-50 text-amber-600 ring-amber-100",
  sky: "bg-sky-50 text-sky-600 ring-sky-100",
  rose: "bg-rose-50 text-rose-600 ring-rose-100",
} as const;

export function StatCard({
  label,
  value,
  hint,
  icon: Icon,
  tone = "brand",
  className = "",
}: {
  label: string;
  value: ReactNode;
  hint?: ReactNode;
  icon: LucideIcon;
  tone?: keyof typeof STAT_TONES;
  className?: string;
}) {
  return (
    <div className={cx("rounded-2xl bg-white p-4 shadow-card ring-1 ring-slate-900/[0.06] sm:p-5", className)}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="break-words text-[11px] font-bold uppercase leading-snug tracking-[0.12em] text-slate-500">
            {label}
          </p>
          <p className="mt-1.5 font-display text-3xl font-bold leading-none tracking-tight text-slate-900 tabular-nums">
            {value}
          </p>
        </div>
        <span
          className={cx(
            "flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ring-1",
            STAT_TONES[tone],
          )}
        >
          <Icon className="h-5 w-5" aria-hidden="true" />
        </span>
      </div>
      {hint ? <p className="mt-2.5 text-xs leading-relaxed text-slate-500">{hint}</p> : null}
    </div>
  );
}

/* ----------------------------- Titre de section ---------------------------- */

export function SectionHeading({
  icon: Icon,
  title,
  description,
  action,
  id,
  className = "",
}: {
  icon?: LucideIcon;
  title: ReactNode;
  description?: ReactNode;
  action?: ReactNode;
  id?: string;
  className?: string;
}) {
  return (
    <div className={cx("flex flex-wrap items-start justify-between gap-3", className)}>
      <div className="flex min-w-0 items-start gap-3">
        {Icon ? (
          <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-brand-50 text-brand-600 ring-1 ring-brand-100">
            <Icon className="h-[18px] w-[18px]" aria-hidden="true" />
          </span>
        ) : null}
        <div className="min-w-0">
          <h2 id={id} className="text-base font-bold tracking-tight text-slate-900 sm:text-lg">
            {title}
          </h2>
          {description ? (
            <p className="mt-1 text-sm leading-relaxed text-slate-500">{description}</p>
          ) : null}
        </div>
      </div>
      {action ? <div className="flex shrink-0 flex-wrap items-center gap-2">{action}</div> : null}
    </div>
  );
}

/* --------------------------------- Chargement ------------------------------ */

export function Spinner({ className = "h-4 w-4" }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.2"
      className={cx("animate-spin", className)}
      aria-hidden="true"
    >
      <path strokeLinecap="round" d="M12 3a9 9 0 1 0 9 9" />
    </svg>
  );
}

export function Skeleton({ className = "" }: { className?: string }) {
  return <div aria-hidden="true" className={cx("skeleton", className)} />;
}
