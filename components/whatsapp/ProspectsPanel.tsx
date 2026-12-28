"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  Check,
  CircleAlert,
  MessageCircle,
  Phone,
  RefreshCw,
  Search,
  Send,
  ShieldAlert,
  Users,
} from "lucide-react";
import { Alert, Badge, EmptyState, SectionHeading, Skeleton, Spinner, cx } from "@/components/ui";
import Modal from "@/components/prospects/Modal";
import { StatusBadge } from "@/components/prospects/StatusBadge";
import { btnPrimary, btnSecondary, btnSmall, cardBase, inputBase } from "@/lib/ui";
import type {
  WhatsAppLaunchResponse,
  WhatsAppProspectCandidate,
  WhatsAppStatusResponse,
} from "@/lib/types";
import { formatFullDateTime, waFetch } from "./shared";

function displayPhone(candidate: WhatsAppProspectCandidate): string {
  if (candidate.phoneNormalized) return "+" + candidate.phoneNormalized;
  return candidate.phone || "Non renseigné";
}

export default function ProspectsPanel({
  status,
  onChanged,
  onOpenConversations,
}: {
  status: WhatsAppStatusResponse;
  onChanged: () => Promise<void> | void;
  onOpenConversations: () => void;
}) {
  const [prospects, setProspects] = useState<WhatsAppProspectCandidate[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [query, setQuery] = useState("");
  const [onlyEligible, setOnlyEligible] = useState(true);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [launching, setLaunching] = useState(false);
  const [launchError, setLaunchError] = useState<string | null>(null);
  const [result, setResult] = useState<WhatsAppLaunchResponse | null>(null);

  const loadProspects = useCallback(async () => {
    setLoading(true);
    const response = await waFetch<{ prospects: WhatsAppProspectCandidate[] }>("/api/whatsapp/prospects");
    setLoading(false);
    if (!response.ok || !response.data) {
      setLoadError(response.error ?? "Impossible de charger les prospects.");
      return;
    }
    setLoadError(null);
    const list = response.data.prospects;
    setProspects(list);
    const eligibleIds = new Set(list.filter((item) => item.eligible).map((item) => item.id));
    setSelected((previous) => new Set(Array.from(previous).filter((id) => eligibleIds.has(id))));
  }, []);

  useEffect(() => {
    void loadProspects();
  }, [loadProspects]);

  const blockers: string[] = [];
  if (!status.configured) {
    blockers.push(
      status.provider === "evolution"
        ? "La connexion Evolution API n'est pas configurée côté serveur (EVOLUTION_API_URL, EVOLUTION_API_KEY)."
        : "Ajoutez WACONNECT_API_KEY dans .env.local puis redémarrez l'application.",
    );
  }
  if (!status.session) {
    blockers.push("Créez une session WhatsApp dans l'onglet Configuration.");
  } else if (status.session.status !== "CONNECTED") {
    blockers.push("Connectez la session WhatsApp (QR code) dans l'onglet Configuration.");
  }
  if (!status.settings.enabled) {
    blockers.push("Activez l'agent WhatsApp dans l'onglet Configuration.");
  }
  if (!status.ai.configured) {
    blockers.push("Configurez un fournisseur d'IA (clés FREEMODEL_API_KEY ou ARENA_API_KEY côté serveur) : aucune relance de secours n'est envoyée sans IA.");
  }

  const eligibleCount = prospects.filter((item) => item.eligible).length;
  const selectedList = useMemo(
    () => prospects.filter((item) => selected.has(item.id)),
    [prospects, selected],
  );
  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return prospects.filter((item) => {
      if (onlyEligible && !item.eligible) return false;
      if (!needle) return true;
      return [item.name, item.sector, item.city, item.phone, item.phoneNormalized ?? ""]
        .join(" ")
        .toLowerCase()
        .includes(needle);
    });
  }, [prospects, query, onlyEligible]);

  const toggle = (candidate: WhatsAppProspectCandidate) => {
    if (!candidate.eligible) return;
    setSelected((previous) => {
      const next = new Set(previous);
      if (next.has(candidate.id)) next.delete(candidate.id);
      else next.add(candidate.id);
      return next;
    });
    setResult(null);
    setLaunchError(null);
  };

  const launch = async () => {
    setLaunching(true);
    setLaunchError(null);
    const response = await waFetch<WhatsAppLaunchResponse>("/api/whatsapp/conversations", {
      method: "POST",
      body: JSON.stringify({ prospectIds: selectedList.map((item) => item.id) }),
    });
    setLaunching(false);
    setConfirmOpen(false);
    if (!response.ok || !response.data) {
      setLaunchError(response.error ?? "Lancement impossible.");
      return;
    }
    setResult(response.data);
    setSelected(new Set());
    await loadProspects();
    await onChanged();
  };

  const allSelected = filtered.length > 0 && filtered.every((item) => !item.eligible || selected.has(item.id));

  return (
    <div className="space-y-5">
      <section className={cx(cardBase, "p-5 sm:p-6")} aria-labelledby="wa-prospects-title">
        <SectionHeading
          id="wa-prospects-title"
          icon={Users}
          title="Prospects à contacter"
          description="Sélectionnez manuellement les prospects que l'agent doit contacter. Chaque lancement crée une conversation : l'agent rédige et envoie le premier message, puis poursuit les échanges de façon autonome. Les prospects sans numéro valide, déjà contactés, clients ou désinscrits sont bloqués."
          action={
            <button
              type="button"
              onClick={() => void loadProspects()}
              disabled={loading}
              className={cx(btnSecondary, btnSmall)}
            >
              <RefreshCw className={cx("h-3.5 w-3.5", loading && "animate-spin")} aria-hidden="true" />
              Actualiser
            </button>
          }
        />

        {blockers.length > 0 ? (
          <Alert tone="warning" title="Conditions à remplir avant de lancer l'agent" className="mt-4">
            <ul className="list-disc space-y-0.5 pl-4">
              {blockers.map((blocker) => (
                <li key={blocker}>{blocker}</li>
              ))}
            </ul>
          </Alert>
        ) : (
          <Alert tone="info" className="mt-4">
            L&apos;agent fonctionne uniquement tant que l&apos;application locale est ouverte. Les heures calmes et
            les plafonds quotidiens s&apos;appliquent aux premiers contacts et aux relances.
            {status.settings.appointmentsEnabled
              ? " La prise de rendez-vous est autorisée sur vos créneaux disponibles."
              : " La prise de rendez-vous est interdite : l'agent passera la main à un responsable si un prospect en demande un."}
          </Alert>
        )}

        {loadError ? (
          <Alert tone="danger" title="Chargement impossible" className="mt-4">
            {loadError}
          </Alert>
        ) : null}
        {launchError ? (
          <Alert
            tone="danger"
            title="Lancement impossible"
            className="mt-4"
            action={
              <button type="button" onClick={() => setLaunchError(null)} className={cx(btnSecondary, btnSmall)}>
                Fermer
              </button>
            }
          >
            {launchError}
          </Alert>
        ) : null}
        {result ? (
          <div className="mt-4 space-y-3">
            {result.launched.length > 0 ? (
              <Alert
                tone="success"
                title={`${result.launched.length} conversation${result.launched.length > 1 ? "s" : ""} lancée${result.launched.length > 1 ? "s" : ""}`}
                action={
                  <button type="button" onClick={onOpenConversations} className={cx(btnSecondary, btnSmall)}>
                    <MessageCircle className="h-3.5 w-3.5" aria-hidden="true" />
                    Voir les conversations
                  </button>
                }
              >
                <p>
                  L&apos;agent prépare le premier message pour :{" "}
                  {result.launched.map((item) => item.name).join(", ")}. La conversation apparaîtra dans
                  l&apos;onglet Conversations.
                </p>
                {result.schedule.firstSendAt ? (
                  <div className="mt-2 rounded-xl bg-white/70 px-3 py-2 text-xs leading-relaxed text-emerald-950 ring-1 ring-emerald-200">
                    {result.schedule.quietHoursActive && result.schedule.quietEndsAt ? (
                      <p>
                        <strong>Heures calmes en cours</strong> jusqu&apos;à{" "}
                        {formatFullDateTime(result.schedule.quietEndsAt, status.settings.timezone)} : aucun message
                        ne partira avant cette heure.
                      </p>
                    ) : null}
                    <p>
                      Premier envoi estimé :{" "}
                      <strong>{formatFullDateTime(result.schedule.firstSendAt, status.settings.timezone)}</strong>.
                      Ensuite, un message toutes les {result.schedule.minGapMinutes} à{" "}
                      {result.schedule.maxGapMinutes} minutes environ (plafond quotidien et disponibilités
                      compris).
                    </p>
                  </div>
                ) : null}
              </Alert>
            ) : (
              <Alert tone="warning" title="Aucune conversation lancée">
                Aucun des prospects sélectionnés n&apos;a pu être lancé. Consultez les raisons ci-dessous.
              </Alert>
            )}
            {result.skipped.length > 0 ? (
              <Alert tone="warning" title="Prospects ignorés">
                <ul className="list-disc space-y-0.5 pl-4">
                  {result.skipped.map((item) => (
                    <li key={item.prospectId}>
                      <span className="font-semibold">{item.name}</span> — {item.reason}
                    </li>
                  ))}
                </ul>
              </Alert>
            ) : null}
          </div>
        ) : null}

        <div className="mt-5 flex flex-col gap-3 sm:flex-row sm:items-center">
          <div className="relative min-w-0 flex-1">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
              aria-hidden="true"
            />
            <input
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Rechercher un prospect (nom, secteur, ville, téléphone)…"
              aria-label="Rechercher un prospect"
              className={cx(inputBase, "pl-9")}
            />
          </div>
          <label className="flex shrink-0 cursor-pointer items-center gap-2 text-xs font-medium text-slate-600">
            <input
              type="checkbox"
              checked={onlyEligible}
              onChange={(event) => setOnlyEligible(event.target.checked)}
              className="h-4 w-4 rounded border-slate-300 accent-brand-600 focus:ring-brand-500"
            />
            Éligibles uniquement ({eligibleCount})
          </label>
        </div>

        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl bg-slate-50/80 px-3.5 py-2.5 ring-1 ring-slate-200/80">
          <label className="flex cursor-pointer items-center gap-2 text-xs font-semibold text-slate-700">
            <input
              type="checkbox"
              checked={allSelected}
              onChange={() =>
                setSelected(
                  allSelected
                    ? new Set()
                    : new Set(filtered.filter((item) => item.eligible).map((item) => item.id)),
                )
              }
              disabled={filtered.every((item) => !item.eligible)}
              className="h-4 w-4 rounded border-slate-300 accent-brand-600 focus:ring-brand-500 disabled:opacity-50"
            />
            Tout sélectionner {query ? "(résultats filtrés)" : ""}
          </label>
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs text-slate-500">
              {selected.size} sélectionné{selected.size > 1 ? "s" : ""} · {eligibleCount} éligible
              {eligibleCount > 1 ? "s" : ""} sur {prospects.length}
            </span>
            <button
              type="button"
              onClick={() => setConfirmOpen(true)}
              disabled={selected.size === 0 || launching || blockers.length > 0}
              className={cx(btnPrimary, btnSmall)}
              title={
                blockers.length > 0
                  ? "Remplissez d'abord les conditions dans l'onglet Configuration"
                  : undefined
              }
            >
              <Send className="h-3.5 w-3.5" aria-hidden="true" />
              Lancer avec {selected.size} prospect{selected.size > 1 ? "s" : ""}
            </button>
          </div>
        </div>

        {loading && prospects.length === 0 ? (
          <div className="mt-4 space-y-2" aria-label="Chargement des prospects">
            {[0, 1, 2].map((index) => (
              <Skeleton key={index} className="h-16 w-full rounded-2xl" />
            ))}
          </div>
        ) : filtered.length === 0 ? (
          <EmptyState
            icon={Users}
            title={prospects.length === 0 ? "Aucun prospect dans la base" : "Aucun prospect ne correspond"}
            description={
              prospects.length === 0
                ? "Ajoutez des prospects depuis la page Prospects ou importez un CSV, puis revenez ici pour contacter ceux que vous avez choisis."
                : onlyEligible
                  ? "Aucun prospect éligible ne correspond à cette recherche. Décochez « Éligibles uniquement » pour voir les prospects bloqués et la raison."
                  : "Modifiez votre recherche pour retrouver vos prospects."
            }
          >
            {prospects.length === 0 ? (
              <Link href="/prospects" className={cx(btnPrimary, btnSmall)}>
                Ouvrir les prospects
              </Link>
            ) : null}
          </EmptyState>
        ) : (
          <ul className="mt-4 space-y-2.5">
            {filtered.map((candidate) => {
              const checked = selected.has(candidate.id);
              return (
                <li key={candidate.id}>
                  <div
                    className={cx(
                      "flex items-start gap-3 rounded-2xl p-3.5 ring-1 transition-colors",
                      candidate.eligible
                        ? checked
                          ? "bg-brand-50/60 ring-brand-300"
                          : "bg-white ring-slate-200/80 hover:ring-slate-300"
                        : "bg-slate-50/70 ring-slate-200/70",
                    )}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      disabled={!candidate.eligible}
                      onChange={() => toggle(candidate)}
                      aria-label={`Sélectionner ${candidate.name}`}
                      className="mt-1 h-4 w-4 shrink-0 rounded border-slate-300 accent-brand-600 focus:ring-brand-500 disabled:cursor-not-allowed disabled:opacity-50"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p
                            className={cx(
                              "break-words text-sm font-bold leading-snug",
                              candidate.eligible ? "text-slate-900" : "text-slate-600",
                            )}
                          >
                            {candidate.name}
                          </p>
                          <p className="mt-0.5 text-xs text-slate-500">
                            {[candidate.sector, candidate.city].filter(Boolean).join(" · ") ||
                              "Secteur et ville non renseignés"}
                          </p>
                        </div>
                        <StatusBadge status={candidate.prospectStatus} size="sm" />
                      </div>
                      <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
                        <span className="inline-flex items-center gap-1.5 text-slate-600 tabular-nums">
                          <Phone className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
                          {displayPhone(candidate)}
                        </span>
                        {candidate.eligible ? (
                          <Badge tone="emerald" icon={Check}>
                            Éligible
                          </Badge>
                        ) : (
                          <span className="inline-flex items-center gap-1.5 font-medium text-slate-500">
                            <ShieldAlert className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                            {candidate.reason ?? "Non éligible"}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <Modal
        open={confirmOpen}
        onClose={() => {
          if (!launching) setConfirmOpen(false);
        }}
        title="Lancer l'agent WhatsApp ?"
        subtitle="Le premier message sera rédigé par l'IA à partir de votre profil entreprise, sans aucune invention, puis envoyé depuis votre numéro WhatsApp."
        maxWidth="max-w-lg"
        footer={
          <div className="flex flex-wrap justify-end gap-2">
            <button
              type="button"
              onClick={() => setConfirmOpen(false)}
              disabled={launching}
              className={btnSecondary}
            >
              Annuler
            </button>
            <button
              type="button"
              onClick={() => void launch()}
              disabled={launching}
              className={btnPrimary}
            >
              {launching ? <Spinner /> : <Send className="h-4 w-4" aria-hidden="true" />}
              {launching ? "Lancement…" : "Confirmer et lancer"}
            </button>
          </div>
        }
      >
        <div className="space-y-4">
          <div className="rounded-2xl bg-slate-50/80 p-4 ring-1 ring-slate-200/80">
            <p className="text-xs font-bold uppercase tracking-[0.12em] text-slate-500">
              {selectedList.length} prospect{selectedList.length > 1 ? "s" : ""} sélectionné
              {selectedList.length > 1 ? "s" : ""}
            </p>
            <ul className="mt-2 space-y-1.5">
              {selectedList.map((item) => (
                <li key={item.id} className="flex flex-wrap items-center justify-between gap-2 text-sm">
                  <span className="font-semibold text-slate-800">{item.name}</span>
                  <span className="text-xs text-slate-500 tabular-nums">{displayPhone(item)}</span>
                </li>
              ))}
            </ul>
          </div>
          <ul className="space-y-1.5 text-xs leading-relaxed text-slate-600">
            <li className="flex items-start gap-2">
              <CircleAlert className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-500" aria-hidden="true" />
              L&apos;agent devient autonome sur chaque conversation : réponses, relances et détection des leads
              chauds. Vous pouvez reprendre la main à tout moment (mise en pause ou réponse manuelle).
            </li>
            <li className="flex items-start gap-2">
              <CircleAlert className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-500" aria-hidden="true" />
              {status.settings.appointmentsEnabled
                ? "Prise de rendez-vous autorisée : l'agent ne confirmera que des créneaux libres de vos disponibilités."
                : "Prise de rendez-vous interdite : l'agent ne fixera aucun rendez-vous et vous alertera."}
            </li>
            <li className="flex items-start gap-2">
              <CircleAlert className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-500" aria-hidden="true" />
              Vous restez responsable du respect du RGPD et des conditions d&apos;utilisation de WhatsApp :
              contactez uniquement des prospects pertinents et respectez les demandes de désinscription.
            </li>
          </ul>
        </div>
      </Modal>
    </div>
  );
}
