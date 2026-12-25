"use client";

import { useState } from "react";
import { Cpu, Sparkles } from "lucide-react";
import Modal from "@/components/prospects/Modal";
import { Alert } from "@/components/ui";
import type { AiStatusPublic } from "@/lib/types";

const PROVIDER_LABELS: Record<string, string> = {
  freemodel: "FreeModel (principal)",
  arena: "Arena (secours)",
  demo: "Mode démo",
};

export default function ModelPicker({
  status,
}: {
  status: AiStatusPublic | null;
  onStatusChange?: (status: AiStatusPublic) => void;
}) {
  const [open, setOpen] = useState(false);
  if (!status) return null;

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label={"Modèle IA actuel : " + status.model}
        aria-haspopup="dialog"
        title="Modèle IA actif"
        className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-xl bg-white px-2.5 text-xs font-semibold text-slate-600 shadow-xs ring-1 ring-slate-200 transition-colors hover:bg-slate-50 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
      >
        <Cpu className="h-4 w-4 shrink-0" aria-hidden="true" />
        <span className="hidden md:inline">Modèle</span>
        {!status.configured ? (
          <span className="h-1.5 w-1.5 rounded-full bg-amber-400" aria-hidden="true" />
        ) : null}
      </button>

      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title="Modèle IA actif"
        subtitle="Le modèle est configuré côté serveur pour tous les utilisateurs."
        maxWidth="max-w-lg"
      >
        <div className="rounded-2xl bg-slate-50 p-4 ring-1 ring-inset ring-slate-900/[0.06]">
          <div className="flex items-start gap-3">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-brand-500 to-violet-500 text-white shadow-[0_10px_20px_-10px_rgba(124,58,237,0.85)]">
              <Sparkles className="h-4 w-4" aria-hidden="true" />
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-[11px] font-bold uppercase tracking-[0.12em] text-slate-500">
                Fournisseur
              </p>
              <p className="mt-0.5 break-words text-sm font-bold text-slate-900">
                {PROVIDER_LABELS[status.provider] ?? status.provider}
              </p>
              <p className="mt-0.5 break-all font-mono text-xs text-slate-500">{status.model}</p>
            </div>
          </div>
        </div>

        {status.configured ? (
          <Alert tone="info" className="mt-4">
            FreeModel est utilisé en priorité ; Arena prend automatiquement le relais si FreeModel
            est indisponible. Les modèles se règlent côté serveur avec les variables{" "}
            <code className="font-semibold">FREEMODEL_MODEL</code> et{" "}
            <code className="font-semibold">ARENA_MODEL</code>.
          </Alert>
        ) : (
          <Alert tone="warning" className="mt-4">
            Aucun fournisseur d&apos;IA n&apos;est configuré : ajoutez{" "}
            <code className="font-semibold">FREEMODEL_API_KEY</code> ou{" "}
            <code className="font-semibold">ARENA_API_KEY</code> côté serveur (Netlify), puis
            redéployez. En attendant, Nova répond avec le mode démo.
          </Alert>
        )}
      </Modal>
    </>
  );
}
