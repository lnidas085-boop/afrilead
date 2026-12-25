import { cx } from "@/components/ui";
import { STATUS_DOTS, STATUS_STYLES, type ProspectStatus } from "@/lib/types";

export function StatusBadge({ status, size = "md" }: { status: ProspectStatus; size?: "sm" | "md" }) {
  const style = STATUS_STYLES[status] ?? STATUS_STYLES.Nouveau;
  const dot = STATUS_DOTS[status] ?? STATUS_DOTS.Nouveau;
  return (
    <span
      className={cx(
        "inline-flex items-center whitespace-nowrap rounded-full font-semibold leading-none ring-1 ring-inset",
        style,
        size === "sm" ? "gap-1.5 px-2 py-1 text-[11px]" : "gap-1.5 px-2.5 py-1.5 text-xs",
      )}
    >
      <span className={cx("h-1.5 w-1.5 shrink-0 rounded-full", dot)} aria-hidden="true" />
      {status}
    </span>
  );
}

export function Stars({ rating, size = "sm" }: { rating: number | null; size?: "sm" | "md" }) {
  if (rating === null || rating === undefined) {
    return (
      <span className="text-slate-300" aria-hidden="true">
        —
      </span>
    );
  }
  const dimension = size === "sm" ? "h-3.5 w-3.5" : "h-4 w-4";
  return (
    <span
      className="inline-flex items-center gap-0.5"
      aria-label={`Note : ${rating} sur 5`}
      title={`${rating}/5`}
    >
      {[1, 2, 3, 4, 5].map((n) => (
        <svg
          key={n}
          viewBox="0 0 20 20"
          aria-hidden="true"
          className={cx(dimension, n <= rating ? "text-amber-400" : "text-slate-200")}
          fill="currentColor"
        >
          <path d="M10.868 2.884c-.321-.772-1.415-.772-1.736 0l-1.83 4.401-4.753.381c-.833.067-1.171 1.107-.536 1.651l3.62 3.102-1.106 4.637c-.194.813.691 1.456 1.405 1.02L10 15.591l4.069 2.485c.713.436 1.598-.207 1.404-1.02l-1.106-4.637 3.62-3.102c.635-.544.297-1.584-.536-1.65l-4.752-.382-1.831-4.401Z" />
        </svg>
      ))}
    </span>
  );
}
