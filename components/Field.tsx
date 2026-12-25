import type { ReactNode } from "react";
import { hintBase, labelBase } from "@/lib/ui";

export function Field({
  label,
  htmlFor,
  hint,
  required,
  children,
  className,
}: {
  label: string;
  htmlFor: string;
  hint?: ReactNode;
  required?: boolean;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={className}>
      <label htmlFor={htmlFor} className={labelBase}>
        {label}
        {required ? (
          <span className="text-rose-500" aria-hidden="true">
            *
          </span>
        ) : null}
      </label>
      {children}
      {hint ? <p className={hintBase}>{hint}</p> : null}
    </div>
  );
}
