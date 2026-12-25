"use client";

import { useState, type FormEvent } from "react";
import { LoaderCircle } from "lucide-react";
import { Field } from "../Field";
import { Alert, cx } from "@/components/ui";
import { btnPrimary, btnSecondary, inputBase, labelBase, selectBase } from "@/lib/ui";
import { STATUSES, STATUS_DOTS, type ProspectInput, type ProspectStatus } from "@/lib/types";
import { isValidEmail } from "@/lib/links";

export const EMPTY_PROSPECT: ProspectInput = {
  name: "",
  sector: "",
  city: "",
  email: "",
  phone: "",
  source: "",
  rating: null,
  status: "Nouveau",
};

export function prospectToInput(p: ProspectInput): ProspectInput {
  return {
    name: p.name,
    sector: p.sector,
    city: p.city,
    email: p.email,
    phone: p.phone,
    source: p.source,
    rating: p.rating,
    status: p.status,
  };
}

export default function ProspectForm({
  initial,
  submitLabel,
  onSubmit,
  onCancel,
  busy = false,
  error = "",
}: {
  initial: ProspectInput;
  submitLabel: string;
  onSubmit: (input: ProspectInput) => Promise<void> | void;
  onCancel: () => void;
  busy?: boolean;
  error?: string;
}) {
  const [form, setForm] = useState<ProspectInput>(initial);
  const [localError, setLocalError] = useState("");

  function update<K extends keyof ProspectInput>(key: K, value: ProspectInput[K]) {
    setForm((prev) => ({ ...prev, [key]: value }));
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setLocalError("");
    const trimmed: ProspectInput = {
      ...form,
      name: form.name.trim(),
      email: form.email.trim(),
      phone: form.phone.trim(),
      sector: form.sector.trim(),
      city: form.city.trim(),
      source: form.source.trim(),
    };
    if (!trimmed.name) {
      setLocalError("Le nom est obligatoire.");
      return;
    }
    if (trimmed.email && !isValidEmail(trimmed.email)) {
      setLocalError("L'adresse email n'est pas valide (ex. contact@exemple.fr).");
      return;
    }
    await onSubmit(trimmed);
  }

  const message = localError || error;

  return (
    <form onSubmit={handleSubmit} className="space-y-6" noValidate>
      {message ? (
        <Alert tone="danger" title="Vérifiez le formulaire">
          {message}
        </Alert>
      ) : null}

      <div className="grid gap-x-4 gap-y-5 sm:grid-cols-2">
        <Field
          label="Nom"
          htmlFor="pf-name"
          required
          className="sm:col-span-2"
          hint="Nom de la personne ou de l'entreprise."
        >
          <input
            id="pf-name"
            type="text"
            value={form.name}
            onChange={(e) => update("name", e.target.value)}
            maxLength={200}
            placeholder="Ex. Boulangerie Martin"
            className={inputBase}
            autoFocus
          />
        </Field>

        <Field label="Secteur" htmlFor="pf-sector">
          <input
            id="pf-sector"
            type="text"
            value={form.sector}
            onChange={(e) => update("sector", e.target.value)}
            maxLength={200}
            placeholder="Ex. Boulangerie"
            className={inputBase}
          />
        </Field>

        <Field label="Ville" htmlFor="pf-city">
          <input
            id="pf-city"
            type="text"
            value={form.city}
            onChange={(e) => update("city", e.target.value)}
            maxLength={150}
            placeholder="Ex. Lyon"
            className={inputBase}
          />
        </Field>

        <Field label="Email" htmlFor="pf-email">
          <input
            id="pf-email"
            type="email"
            value={form.email}
            onChange={(e) => update("email", e.target.value)}
            maxLength={254}
            placeholder="contact@exemple.fr"
            className={inputBase}
          />
        </Field>

        <Field label="Téléphone" htmlFor="pf-phone">
          <input
            id="pf-phone"
            type="tel"
            value={form.phone}
            onChange={(e) => update("phone", e.target.value)}
            maxLength={50}
            placeholder="06 12 34 56 78"
            className={inputBase}
          />
        </Field>

        <Field label="Source" htmlFor="pf-source" hint="D'où vient ce prospect ?">
          <input
            id="pf-source"
            type="text"
            value={form.source}
            onChange={(e) => update("source", e.target.value)}
            maxLength={200}
            placeholder="Ex. Salon, LinkedIn, recommandation"
            className={inputBase}
          />
        </Field>

        <Field label="Note" htmlFor="pf-rating" hint="Votre évaluation de 1 à 5 (interne, jamais citée par l'IA).">
          <select
            id="pf-rating"
            value={form.rating === null ? "" : String(form.rating)}
            onChange={(e) => update("rating", e.target.value === "" ? null : Number(e.target.value))}
            className={selectBase}
          >
            <option value="">Non noté</option>
            {[1, 2, 3, 4, 5].map((n) => (
              <option key={n} value={n}>
                {n} / 5
              </option>
            ))}
          </select>
        </Field>
      </div>

      <fieldset className="min-w-0">
        <legend className={labelBase}>Statut</legend>
        <div className="flex flex-wrap gap-2">
          {STATUSES.map((status) => (
            <label key={status} className="relative inline-flex">
              <input
                type="radio"
                name="pf-status"
                value={status}
                checked={form.status === status}
                onChange={() => update("status", status as ProspectStatus)}
                className="peer sr-only"
              />
              <span
                className={cx(
                  "inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-white px-3 py-1.5 text-xs font-semibold text-slate-600 ring-1 ring-inset ring-slate-200 transition-all",
                  "hover:bg-slate-50 hover:ring-slate-300",
                  "peer-checked:bg-brand-50 peer-checked:text-brand-700 peer-checked:ring-brand-300",
                  "peer-focus-visible:ring-2 peer-focus-visible:ring-brand-500 peer-focus-visible:ring-offset-2",
                )}
              >
                <span className={cx("h-1.5 w-1.5 rounded-full", STATUS_DOTS[status])} aria-hidden="true" />
                {status}
              </span>
            </label>
          ))}
        </div>
      </fieldset>

      <div className="flex flex-col-reverse gap-2 border-t border-slate-900/[0.06] pt-5 sm:flex-row sm:items-center sm:justify-end">
        <button type="button" onClick={onCancel} className={btnSecondary + " w-full sm:w-auto"} disabled={busy}>
          Annuler
        </button>
        <button type="submit" className={btnPrimary + " w-full sm:w-auto"} disabled={busy}>
          {busy ? <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true" /> : null}
          {busy ? "Enregistrement…" : submitLabel}
        </button>
      </div>
    </form>
  );
}
