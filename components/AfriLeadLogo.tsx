import { cx } from "@/components/ui";

/**
 * Emblème AfriLead : un « A » géométrique montant (croissance) sur un carré
 * dégradé indigo → violet → fuchsia, avec une étincelle ambrée (opportunité / lead).
 */
export function AfriLeadMark({
  className,
  idPrefix = "afrilead",
}: {
  className?: string;
  /** Préfixe unique pour les dégradés SVG (évite les collisions d'ID quand plusieurs logos coexistent). */
  idPrefix?: string;
}) {
  const bgId = `${idPrefix}-mark-bg`;
  const glossId = `${idPrefix}-mark-gloss`;
  return (
    <svg
      viewBox="0 0 48 48"
      role="img"
      aria-label="AfriLead"
      className={cx("shrink-0", className)}
    >
      <defs>
        <linearGradient id={bgId} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#6366f1" />
          <stop offset="0.52" stopColor="#8b5cf6" />
          <stop offset="1" stopColor="#d946ef" />
        </linearGradient>
        <linearGradient id={glossId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#ffffff" stopOpacity="0.28" />
          <stop offset="0.55" stopColor="#ffffff" stopOpacity="0" />
        </linearGradient>
      </defs>
      <rect width="48" height="48" rx="14" fill={`url(#${bgId})`} />
      <rect width="48" height="48" rx="14" fill={`url(#${glossId})`} />
      <rect
        x="0.75"
        y="0.75"
        width="46.5"
        height="46.5"
        rx="13.25"
        fill="none"
        stroke="#ffffff"
        strokeOpacity="0.22"
        strokeWidth="1.5"
      />
      {/* « A » montant */}
      <path d="M23 12.5 L35.6 37.5 H30.1 L23 23.4 L15.9 37.5 H10.4 Z" fill="#ffffff" />
      <path
        d="M15.7 28.9 H30.3 L31.9 32.3 H14.1 Z"
        fill="#ffffff"
        fillOpacity="0.92"
      />
      {/* Étincelle d'opportunité */}
      <path
        d="M37.4 6.6 L38.8 10.2 L42.4 11.6 L38.8 13 L37.4 16.6 L36 13 L32.4 11.6 L36 10.2 Z"
        fill="#fbbf24"
      />
    </svg>
  );
}

type LogoSize = "sm" | "md" | "lg";

const MARK_SIZES: Record<LogoSize, string> = {
  sm: "h-8 w-8",
  md: "h-10 w-10",
  lg: "h-12 w-12",
};

const WORD_SIZES: Record<LogoSize, string> = {
  sm: "text-base",
  md: "text-[19px]",
  lg: "text-2xl",
};

const TAGLINE_SIZES: Record<LogoSize, string> = {
  sm: "text-[9px] tracking-[0.18em]",
  md: "text-[10px] tracking-[0.2em]",
  lg: "text-[11px] tracking-[0.22em]",
};

export function AfriLeadLogo({
  size = "md",
  onDark = true,
  withTagline = true,
  className,
  idPrefix,
}: {
  size?: LogoSize;
  onDark?: boolean;
  withTagline?: boolean;
  className?: string;
  idPrefix?: string;
}) {
  return (
    <span className={cx("inline-flex items-center gap-3", className)}>
      <AfriLeadMark
        idPrefix={idPrefix}
        className={cx(MARK_SIZES[size], "drop-shadow-[0_10px_22px_rgba(139,92,246,0.55)]")}
      />
      <span className="flex flex-col leading-tight">
        <span
          className={cx(
            "font-display font-extrabold tracking-tight",
            WORD_SIZES[size],
            onDark ? "text-white" : "text-slate-900",
          )}
        >
          Afri
          <span className={onDark ? "text-brand-300" : "text-gradient"}>Lead</span>
        </span>
        {withTagline ? (
          <span
            className={cx(
              "font-semibold uppercase",
              TAGLINE_SIZES[size],
              onDark ? "text-slate-400" : "text-slate-400",
            )}
          >
            Cockpit commercial IA
          </span>
        ) : null}
      </span>
    </span>
  );
}
