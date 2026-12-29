import type { ReactNode } from "react";
import { FileSearch, MessageCircle, ShieldCheck, Sparkles } from "lucide-react";
import { AfriLeadLogo } from "@/components/AfriLeadLogo";

const FEATURES = [
  {
    icon: Sparkles,
    title: "Prospection assistée par IA",
    description: "Profil, instructions et fiches : l'IA rédige des messages crédibles, sans rien inventer.",
  },
  {
    icon: MessageCircle,
    title: "Messages prêts à envoyer",
    description: "Emails et messages WhatsApp rédigés depuis votre profil, dans votre ton et sans rien inventer.",
  },
  {
    icon: FileSearch,
    title: "Recherche & appels d'offres",
    description: "Leads qualifiés, BOAMP et marchés publics réunis dans un seul cockpit commercial.",
  },
] as const;

export default function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <main className="fixed inset-0 z-[60] overflow-y-auto bg-ink-950 text-white">
      <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden="true">
        <div className="absolute -left-32 -top-40 h-[34rem] w-[34rem] rounded-full bg-brand-600/30 blur-[120px]" />
        <div className="absolute -right-24 top-1/4 h-[28rem] w-[28rem] rounded-full bg-fuchsia-600/20 blur-[120px]" />
        <div className="absolute bottom-[-14rem] left-1/3 h-[30rem] w-[30rem] rounded-full bg-cyan-500/10 blur-[120px]" />
        <div className="bg-grid-light absolute inset-0 opacity-40 [mask-image:radial-gradient(ellipse_at_center,black,transparent_78%)]" />
      </div>

      <div className="relative mx-auto flex min-h-full w-full max-w-[1440px] flex-col lg:grid lg:grid-cols-[1.05fr_0.95fr]">
        {/* Panneau de marque (écrans larges) */}
        <section className="relative hidden flex-col justify-between overflow-hidden px-12 py-12 lg:flex xl:px-16 xl:py-14">
          <div className="pointer-events-none absolute inset-y-10 right-0 w-px bg-gradient-to-b from-transparent via-white/15 to-transparent" aria-hidden="true" />

          <AfriLeadLogo size="md" onDark idPrefix="auth-brand" />

          <div className="max-w-xl py-10">
            <span className="inline-flex items-center gap-2 rounded-full border border-white/10 bg-white/[0.05] px-3 py-1.5 text-[11px] font-semibold uppercase tracking-[0.16em] text-brand-200 backdrop-blur">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 shadow-[0_0_10px_2px_rgba(52,211,153,0.7)]" aria-hidden="true" />
              Nouvelle génération de prospection
            </span>
            <h1 className="mt-5 font-display text-4xl font-extrabold leading-[1.1] tracking-tight xl:text-[2.9rem]">
              Transformez vos prospects en clients{" "}
              <span className="bg-gradient-to-r from-brand-300 via-violet-300 to-fuchsia-300 bg-clip-text text-transparent">
                avec l&apos;IA.
              </span>
            </h1>
            <p className="mt-4 max-w-lg text-[15px] leading-relaxed text-slate-400">
              AfriLead rédige vos emails et messages WhatsApp depuis votre propre profil, cherche vos leads
              et prépare vos messages — sans jamais rien inventer.
            </p>

            <ul className="mt-9 space-y-5">
              {FEATURES.map((feature) => {
                const Icon = feature.icon;
                return (
                  <li key={feature.title} className="flex items-start gap-3.5">
                    <span className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-brand-500/25 to-fuchsia-500/15 text-brand-200 ring-1 ring-inset ring-white/10">
                      <Icon className="h-[18px] w-[18px]" aria-hidden="true" />
                    </span>
                    <span>
                      <span className="block text-sm font-semibold text-slate-100">{feature.title}</span>
                      <span className="mt-0.5 block text-[13px] leading-relaxed text-slate-400">
                        {feature.description}
                      </span>
                    </span>
                  </li>
                );
              })}
            </ul>
          </div>

          <p className="flex items-center gap-2 text-xs text-slate-500">
            <ShieldCheck className="h-4 w-4 text-brand-300" aria-hidden="true" />
            Vos données restent privées. Zéro invention : l&apos;IA n&apos;utilise que votre profil et vos fiches.
          </p>
        </section>

        {/* Panneau formulaire */}
        <section className="relative flex flex-1 items-center justify-center px-5 py-10 sm:px-8 lg:px-10 xl:px-14">
          <div className="w-full max-w-[420px]">
            <div className="mb-8 flex justify-center lg:hidden">
              <AfriLeadLogo size="md" onDark idPrefix="auth-mobile" />
            </div>
            {children}
          </div>
        </section>
      </div>
    </main>
  );
}
