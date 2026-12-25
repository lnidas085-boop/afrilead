/* Classes Tailwind partagées : un seul endroit pour l'apparence des contrôles. */

export const btnBase =
  "inline-flex select-none items-center justify-center gap-2 whitespace-nowrap rounded-xl px-4 py-2.5 text-sm font-semibold transition-all duration-200 active:scale-[0.98] disabled:pointer-events-none disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 focus-visible:ring-offset-2 focus-visible:ring-offset-white";

export const btnPrimary = `${btnBase} bg-gradient-to-br from-brand-600 via-brand-600 to-violet-600 text-white shadow-[0_10px_24px_-10px_rgba(79,70,229,0.7)] hover:from-brand-500 hover:via-brand-500 hover:to-violet-500 hover:shadow-[0_14px_28px_-10px_rgba(79,70,229,0.75)]`;

export const btnSecondary = `${btnBase} bg-white text-slate-700 shadow-xs ring-1 ring-inset ring-slate-200 hover:bg-slate-50 hover:text-slate-900 hover:ring-slate-300`;

export const btnGhost = `${btnBase} text-slate-600 hover:bg-slate-900/[0.05] hover:text-slate-900`;

export const btnDanger = `${btnBase} bg-white text-rose-600 ring-1 ring-inset ring-rose-200 hover:bg-rose-50 hover:ring-rose-300`;

export const btnDangerSolid = `${btnBase} bg-gradient-to-br from-rose-500 to-rose-600 text-white shadow-[0_10px_24px_-10px_rgba(225,29,72,0.65)] hover:from-rose-400 hover:to-rose-500 focus-visible:ring-rose-500`;

export const btnWhatsApp = `${btnBase} bg-gradient-to-br from-emerald-500 to-teal-600 text-white shadow-[0_10px_24px_-10px_rgba(16,185,129,0.65)] hover:from-emerald-400 hover:to-teal-500 focus-visible:ring-emerald-500`;

export const btnSmall = "rounded-lg px-3 py-1.5 text-xs";

export const inputBase =
  "w-full rounded-xl border-0 bg-white px-3.5 py-2.5 text-sm text-slate-900 shadow-xs ring-1 ring-inset ring-slate-200 transition placeholder:text-slate-400 hover:ring-slate-300 focus:ring-2 focus:ring-brand-500 focus:outline-none disabled:cursor-not-allowed disabled:bg-slate-50 disabled:text-slate-500 aria-invalid:ring-rose-400";

export const labelBase =
  "mb-1.5 flex items-center gap-1 text-[13px] font-semibold text-slate-700";

export const hintBase = "mt-1.5 text-xs leading-relaxed text-slate-500";

export const cardBase =
  "rounded-2xl bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04),0_12px_32px_-22px_rgba(15,23,42,0.25)] ring-1 ring-slate-900/[0.06]";

const SELECT_ARROW =
  "bg-[url('data:image/svg+xml,%3Csvg%20xmlns=%22http://www.w3.org/2000/svg%22%20viewBox=%220%200%2024%2024%22%20fill=%22none%22%20stroke=%22%2364748b%22%20stroke-width=%222%22%20stroke-linecap=%22round%22%20stroke-linejoin=%22round%22%3E%3Cpath%20d=%22m6%209%206%206%206-6%22/%3E%3C/svg%3E')] bg-[length:16px_16px] bg-[right_0.8rem_center] bg-no-repeat pr-10";

export const selectBase = `${inputBase} cursor-pointer appearance-none ${SELECT_ARROW}`;

export const textareaBase = `${inputBase} min-h-28 resize-y leading-relaxed`;

export const linkBase =
  "font-semibold text-brand-700 underline-offset-4 transition hover:text-brand-600 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 focus-visible:ring-offset-2 rounded";
