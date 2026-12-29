"use client";

import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import {
  ChevronRight,
  Download,
  Info,
  LoaderCircle,
  Mail,
  Phone,
  Plus,
  RotateCcw,
  Search,
  Sparkles,
  Trash2,
  TriangleAlert,
  Upload,
  Users,
  X,
} from "lucide-react";
import Modal from "./Modal";
import ProspectForm, { EMPTY_PROSPECT } from "./ProspectForm";
import ProspectPanel from "./ProspectPanel";
import ImportModal from "./ImportModal";
import ExportMenu from "./ExportMenu";
import { Stars, StatusBadge } from "./StatusBadge";
import { Alert, EmptyState, PageHeader, Skeleton, cx } from "@/components/ui";
import { btnDangerSolid, btnGhost, btnPrimary, btnSecondary, cardBase, inputBase } from "@/lib/ui";
import { normalizeText } from "@/lib/csv-import";
import {
  STATUSES,
  STATUS_DOTS,
  type Profile,
  type Prospect,
  type ProspectInput,
  type ProspectStatus,
} from "@/lib/types";

type AiStatus = { configured: boolean; model: string };

const AVATAR_TONES = [
  "from-brand-500 via-violet-500 to-fuchsia-500",
  "from-sky-500 via-brand-500 to-violet-600",
  "from-violet-500 via-purple-500 to-fuchsia-500",
  "from-fuchsia-500 via-rose-500 to-violet-500",
];

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

function Avatar({
  name,
  id,
  className = "h-9 w-9 text-[12px]",
}: {
  name: string;
  id: number;
  className?: string;
}) {
  return (
    <span
      aria-hidden="true"
      className={cx(
        "flex shrink-0 items-center justify-center rounded-xl bg-gradient-to-br font-bold uppercase tracking-wide text-white ring-1 ring-inset ring-white/25",
        AVATAR_TONES[Math.abs(id) % AVATAR_TONES.length],
        className,
      )}
    >
      {initials(name)}
    </span>
  );
}

function Code({ children }: { children: ReactNode }) {
  return (
    <code className="rounded bg-amber-100/80 px-1 py-0.5 text-[11px] font-semibold text-amber-900">{children}</code>
  );
}

function FilterChip({
  active,
  onClick,
  label,
  count,
  dot,
}: {
  active: boolean;
  onClick: () => void;
  label: string;
  count: number;
  dot?: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={cx(
        "inline-flex shrink-0 items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 focus-visible:ring-offset-2",
        active
          ? "bg-slate-900 text-white shadow-[0_6px_16px_-8px_rgba(15,23,42,0.6)]"
          : "bg-white text-slate-600 ring-1 ring-inset ring-slate-200 hover:bg-slate-50 hover:text-slate-900 hover:ring-slate-300",
      )}
    >
      {dot ? <span className={cx("h-1.5 w-1.5 shrink-0 rounded-full", dot)} aria-hidden="true" /> : null}
      {label}
      <span
        className={cx(
          "rounded-full px-1.5 py-0.5 text-[10px] font-bold leading-none tabular-nums",
          active ? "bg-white/15 text-white" : "bg-slate-100 text-slate-500",
        )}
      >
        {count}
      </span>
    </button>
  );
}

function ProspectCard({
  prospect,
  onOpen,
  selected,
  onToggleSelect,
}: {
  prospect: Prospect;
  onOpen: () => void;
  selected: boolean;
  onToggleSelect: () => void;
}) {
  const subtitle = [prospect.sector, prospect.city].filter(Boolean).join(" · ");
  return (
    <div
      className={cx(
        "group relative flex h-full w-full flex-col gap-3 rounded-2xl bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)] ring-1 transition-all duration-200 hover:-translate-y-0.5 hover:shadow-lift",
        selected ? "ring-2 ring-rose-300" : "ring-slate-900/[0.06] hover:ring-brand-200",
      )}
    >
      <div className="flex items-start gap-3">
        <input
          type="checkbox"
          checked={selected}
          onChange={onToggleSelect}
          aria-label={`Sélectionner ${prospect.name}`}
          className="mt-2.5 h-4 w-4 shrink-0 cursor-pointer accent-rose-600"
        />
        <button
          type="button"
          onClick={onOpen}
          className="flex min-w-0 flex-1 items-start gap-3 rounded-xl text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
        >
          <Avatar name={prospect.name} id={prospect.id} className="h-10 w-10 text-[13px]" />
          <span className="min-w-0 flex-1">
            <span className="block truncate text-sm font-semibold text-slate-900">{prospect.name}</span>
            <span className="mt-0.5 block truncate text-xs text-slate-500">
              {subtitle || "Secteur et ville non renseignés"}
            </span>
          </span>
          <StatusBadge status={prospect.status} size="sm" />
        </button>
      </div>

      <button type="button" onClick={onOpen} className="block text-left focus-visible:outline-none">
        <span className="block space-y-1 border-t border-slate-100 pt-3 text-xs">
          <span className="flex items-center gap-1.5 text-slate-600">
            <Mail className="h-3.5 w-3.5 shrink-0 text-slate-400" aria-hidden="true" />
            <span className="truncate">
              {prospect.email || <span className="text-slate-300">Email non renseigné</span>}
            </span>
          </span>
          <span className="flex items-center gap-1.5 tabular-nums text-slate-600">
            <Phone className="h-3.5 w-3.5 shrink-0 text-slate-400" aria-hidden="true" />
            <span className="truncate">
              {prospect.phone || <span className="text-slate-300">Téléphone non renseigné</span>}
            </span>
          </span>
        </span>

        <span className="mt-3 flex items-center justify-between gap-2 pt-1">
          <Stars rating={prospect.rating} />
          {prospect.source ? (
            <span className="min-w-0 truncate text-[11px] text-slate-400">Source : {prospect.source}</span>
          ) : (
            <span className="text-[11px] text-slate-300">Source non renseignée</span>
          )}
          <ChevronRight
            className="h-4 w-4 shrink-0 text-slate-300 transition-transform group-hover:translate-x-0.5 group-hover:text-brand-600"
            aria-hidden="true"
          />
        </span>
      </button>
    </div>
  );
}

function Dash() {
  return <span className="text-slate-300">—</span>;
}

export default function ProspectsClient() {
  const [prospects, setProspects] = useState<Prospect[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [profile, setProfile] = useState<Profile | null>(null);
  const [aiStatus, setAiStatus] = useState<AiStatus | null>(null);
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | ProspectStatus>("all");
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [addOpen, setAddOpen] = useState(false);
  const [addBusy, setAddBusy] = useState(false);
  const [addError, setAddError] = useState("");
  const [importOpen, setImportOpen] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<number>>(new Set());
  const [deleteIds, setDeleteIds] = useState<number[] | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [deleteError, setDeleteError] = useState("");

  const loadProspects = useCallback(async (showSpinner: boolean) => {
    if (showSpinner) setLoading(true);
    try {
      const res = await fetch("/api/prospects", { cache: "no-store" });
      const data = await res.json().catch(() => null);
      if (!res.ok) throw new Error(data?.error || "Impossible de charger les prospects.");
      const list = data as Prospect[];
      setProspects(list);
      setSelectedIds((prev) => {
        if (prev.size === 0) return prev;
        const existing = new Set(list.map((p) => p.id));
        const next = new Set([...prev].filter((id) => existing.has(id)));
        return next.size === prev.size ? prev : next;
      });
      setLoadError("");
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : "Impossible de charger les prospects.");
    } finally {
      setLoading(false);
    }
  }, []);

  const loadProfile = useCallback(async () => {
    try {
      const res = await fetch("/api/profile", { cache: "no-store" });
      if (!res.ok) return;
      setProfile((await res.json()) as Profile);
    } catch {
      /* le profil sera rechargé plus tard */
    }
  }, []);

  useEffect(() => {
    void loadProspects(true);
    void loadProfile();
    fetch("/api/ai-status", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data) setAiStatus(data as AiStatus);
      })
      .catch(() => {});
  }, [loadProspects, loadProfile]);

  // Le pays et le profil peuvent avoir changé depuis un autre onglet : on rafraîchit à l'ouverture d'une fiche.
  useEffect(() => {
    if (selectedId !== null) void loadProfile();
  }, [selectedId, loadProfile]);

  const filtered = useMemo(() => {
    const q = normalizeText(query);
    return prospects.filter((p) => {
      if (statusFilter !== "all" && p.status !== statusFilter) return false;
      if (!q) return true;
      const haystack = normalizeText(
        [p.name, p.sector, p.city, p.email, p.phone, p.source, p.status].join(" "),
      );
      return q.split(" ").every((token) => haystack.includes(token));
    });
  }, [prospects, query, statusFilter]);

  const statusCounts = useMemo(() => {
    const counts = Object.fromEntries(STATUSES.map((status) => [status, 0])) as Record<ProspectStatus, number>;
    for (const prospect of prospects) {
      counts[prospect.status] = (counts[prospect.status] ?? 0) + 1;
    }
    return counts;
  }, [prospects]);

  const filtersActive = query.trim() !== "" || statusFilter !== "all";

  function resetFilters() {
    setQuery("");
    setStatusFilter("all");
  }

  async function handleAdd(input: ProspectInput) {
    setAddBusy(true);
    setAddError("");
    try {
      const res = await fetch("/api/prospects", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(input),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) throw new Error(data?.error || "L'ajout a échoué.");
      const created = data as Prospect;
      setProspects((prev) => [created, ...prev]);
      setAddOpen(false);
      setAddError("");
      resetFilters();
      setSelectedId(created.id);
    } catch (err) {
      setAddError(err instanceof Error ? err.message : "L'ajout a échoué.");
    } finally {
      setAddBusy(false);
    }
  }

  function handleUpdated(updated: Prospect) {
    setProspects((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
  }

  function handleDeleted(id: number) {
    setProspects((prev) => prev.filter((p) => p.id !== id));
    setSelectedIds((prev) => {
      if (!prev.has(id)) return prev;
      const next = new Set(prev);
      next.delete(id);
      return next;
    });
    setSelectedId(null);
  }

  const filteredIds = useMemo(() => filtered.map((p) => p.id), [filtered]);
  const allSelected = filteredIds.length > 0 && filteredIds.every((id) => selectedIds.has(id));

  function toggleSelect(id: number) {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function toggleAll() {
    setSelectedIds((prev) => {
      if (allSelected) return new Set();
      return new Set([...prev, ...filteredIds]);
    });
  }

  function askDelete(ids: number[]) {
    if (ids.length === 0) return;
    setDeleteError("");
    setDeleteIds(ids);
  }

  async function confirmDelete() {
    if (!deleteIds || deleteBusy) return;
    setDeleteBusy(true);
    setDeleteError("");
    try {
      const res = await fetch("/api/prospects/bulk-delete", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ids: deleteIds }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) throw new Error(data?.error || "La suppression a échoué.");
      const removed = new Set(deleteIds);
      setProspects((prev) => prev.filter((p) => !removed.has(p.id)));
      setSelectedIds((prev) => {
        const next = new Set([...prev].filter((id) => !removed.has(id)));
        return next;
      });
      setSelectedId((current) => (current !== null && removed.has(current) ? null : current));
      setDeleteIds(null);
    } catch (err) {
      setDeleteError(err instanceof Error ? err.message : "La suppression a échoué.");
    } finally {
      setDeleteBusy(false);
    }
  }

  const aiConfigured = aiStatus?.configured === true;

  const resultLabel =
    prospects.length === 0
      ? "0 prospect"
      : filtersActive
        ? `${filtered.length} sur ${prospects.length} prospect${prospects.length > 1 ? "s" : ""}`
        : `${prospects.length} prospect${prospects.length > 1 ? "s" : ""}`;

  return (
    <div className="space-y-5 sm:space-y-6">
      {/* En-tête */}
      <PageHeader
        icon={Users}
        eyebrow="Prospection"
        title="Prospects (clients potentiels)"
        description="Un prospect est un client potentiel : une entreprise ou une personne que vous pourriez contacter, pas encore un client. Gérez votre liste, importez vos contacts en CSV et laissez l'IA rédiger un email et un message WhatsApp pour chacun — sans rien inventer."
        actions={
          <>
            <ExportMenu
              ids={filtered.map((p) => p.id)}
              disabled={loading || filtered.length === 0}
            />
            <button type="button" className={btnSecondary} onClick={() => setImportOpen(true)}>
              <Upload className="h-4 w-4" aria-hidden="true" />
              Importer un CSV
            </button>
            <button
              type="button"
              className={btnPrimary}
              onClick={() => {
                setAddError("");
                setAddOpen(true);
              }}
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              Ajouter un prospect
            </button>
          </>
        }
      />

      <Alert tone="info" title="Comment ça marche ?">
        Un prospect est un <strong>client potentiel</strong> (pas encore un client). Ajoutez vos contacts ici
        manuellement ou via un CSV, ou trouvez-en avec <strong>Recherche</strong> et <strong>Appels d&apos;offres</strong>.
        Ouvrez ensuite une fiche pour générer un email et un message WhatsApp personnalisés.
      </Alert>

      {/* Statut de l'IA */}
      {aiStatus ? (
        aiConfigured ? (
          <Alert tone="success" icon={Sparkles} className="py-3">
            <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <span className="font-semibold text-emerald-950">IA connectée</span>
              <span>— modèle utilisé :</span>
              <span className="rounded-md bg-white/70 px-1.5 py-0.5 text-[11px] font-semibold text-emerald-800 ring-1 ring-inset ring-emerald-200">
                {aiStatus.model}
              </span>
            </span>
          </Alert>
        ) : (
          <Alert tone="warning" icon={TriangleAlert} title="Mode démo actif : aucun fournisseur IA n'est disponible.">
            Les brouillons sont générés à partir d&apos;un gabarit construit avec votre profil, sans intelligence
            artificielle. Pour activer la rédaction par IA, configurez <Code>FREEMODEL_API_KEY</Code> ou{" "}
            <Code>ARENA_API_KEY</Code> côté serveur (Vercel), puis redéployez l&apos;application.
          </Alert>
        )
      ) : null}

      {loadError ? (
        <Alert
          tone="danger"
          title="Impossible de charger les prospects"
          action={
            <button type="button" className={btnSecondary + " px-3 py-1.5 text-xs"} onClick={() => void loadProspects(true)}>
              Réessayer
            </button>
          }
        >
          {loadError}
        </Alert>
      ) : null}

      {/* Liste */}
      <section className={cardBase + " overflow-hidden"} aria-busy={loading}>
        {/* Barre d'outils */}
        <div className="border-b border-slate-900/[0.06] p-3.5 sm:p-4 xl:px-5">
          <div className="flex flex-col gap-3">
            {selectedIds.size > 0 ? (
              <div className="flex animate-fade-in flex-wrap items-center justify-between gap-2 rounded-xl bg-rose-50/80 px-3 py-2 ring-1 ring-inset ring-rose-200/80">
                <p className="text-xs font-semibold text-rose-900" aria-live="polite">
                  {selectedIds.size} prospect{selectedIds.size > 1 ? "s" : ""} sélectionné
                  {selectedIds.size > 1 ? "s" : ""}
                </p>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setSelectedIds(new Set())}
                    className={btnGhost + " px-2.5 py-1.5 text-xs"}
                  >
                    Tout désélectionner
                  </button>
                  <button
                    type="button"
                    onClick={() => askDelete([...selectedIds])}
                    className={btnDangerSolid + " px-3 py-1.5 text-xs"}
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    Supprimer la sélection
                  </button>
                </div>
              </div>
            ) : null}
            <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
              <div className="relative w-full sm:max-w-md">
                <Search
                  className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
                  aria-hidden="true"
                />
                <input
                  type="search"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Rechercher (nom, ville, secteur, email…)"
                  aria-label="Rechercher un prospect"
                  className={inputBase + " pl-10 pr-10"}
                />
                {query ? (
                  <button
                    type="button"
                    onClick={() => setQuery("")}
                    aria-label="Effacer la recherche"
                    className="absolute right-2 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
                  >
                    <X className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                ) : null}
              </div>

              <div className="flex items-center justify-between gap-2 sm:justify-end">
                <p className="shrink-0 text-xs font-medium text-slate-500" aria-live="polite">
                  {resultLabel}
                </p>
                {filtered.length > 0 ? (
                  <button
                    type="button"
                    onClick={toggleAll}
                    className={btnGhost + " px-2 py-1.5 text-xs"}
                  >
                    {allSelected ? "Tout désélectionner" : "Tout sélectionner"}
                  </button>
                ) : null}
                {filtersActive ? (
                  <button
                    type="button"
                    onClick={resetFilters}
                    className={btnGhost + " px-2 py-1.5 text-xs"}
                  >
                    <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                    Réinitialiser les filtres
                  </button>
                ) : null}
              </div>
            </div>

            <div
              className="no-scrollbar -mx-1 flex items-center gap-1.5 overflow-x-auto px-1 pb-0.5"
              role="group"
              aria-label="Filtrer par statut"
            >
              <FilterChip
                active={statusFilter === "all"}
                onClick={() => setStatusFilter("all")}
                label="Tous"
                count={prospects.length}
              />
              {STATUSES.map((status) => (
                <FilterChip
                  key={status}
                  active={statusFilter === status}
                  onClick={() => setStatusFilter(status)}
                  label={status}
                  count={statusCounts[status]}
                  dot={STATUS_DOTS[status]}
                />
              ))}
            </div>
          </div>
        </div>

        {loading ? (
          <div role="status" aria-label="Chargement des prospects">
            <div className="hidden divide-y divide-slate-100 xl:block">
              {[0, 1, 2, 3, 4, 5].map((i) => (
                <div key={i} className="flex items-center gap-4 px-5 py-3.5">
                  <Skeleton className="h-9 w-9 rounded-xl" />
                  <Skeleton className="h-3.5 w-40" />
                  <Skeleton className="ml-auto h-3 w-24" />
                  <Skeleton className="h-3 w-20" />
                  <Skeleton className="h-3 w-28" />
                  <Skeleton className="h-5 w-24 rounded-full" />
                </div>
              ))}
            </div>
            <div className="grid gap-3 p-3 sm:grid-cols-2 sm:p-4 xl:hidden">
              {[0, 1, 2, 3].map((i) => (
                <div key={i} className="rounded-2xl bg-white p-4 ring-1 ring-slate-900/[0.06]">
                  <div className="flex items-start gap-3">
                    <Skeleton className="h-10 w-10 rounded-xl" />
                    <div className="flex-1 space-y-2">
                      <Skeleton className="h-3.5 w-2/3" />
                      <Skeleton className="h-3 w-1/2" />
                    </div>
                    <Skeleton className="h-5 w-20 rounded-full" />
                  </div>
                  <div className="mt-4 space-y-2">
                    <Skeleton className="h-3 w-4/5" />
                    <Skeleton className="h-3 w-2/5" />
                  </div>
                </div>
              ))}
            </div>
          </div>
        ) : prospects.length === 0 ? (
          <EmptyState
            icon={Users}
            title="Aucun prospect pour l'instant"
            description="Ajoutez votre premier prospect manuellement ou importez votre liste depuis un fichier CSV (Excel, CRM, annuaire…)."
          >
            <button
              type="button"
              className={btnPrimary}
              onClick={() => {
                setAddError("");
                setAddOpen(true);
              }}
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              Ajouter un prospect
            </button>
            <button type="button" className={btnSecondary} onClick={() => setImportOpen(true)}>
              <Upload className="h-4 w-4" aria-hidden="true" />
              Importer un CSV
            </button>
            <a
              href="/modele-import-prospects.csv"
              download
              className="inline-flex items-center gap-1.5 rounded-xl px-2 py-2 text-sm font-semibold text-brand-700 underline-offset-4 transition hover:text-brand-600 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
            >
              <Download className="h-4 w-4" aria-hidden="true" />
              Télécharger un modèle CSV
            </a>
          </EmptyState>
        ) : filtered.length === 0 ? (
          <EmptyState
            icon={Search}
            title="Aucun résultat"
            description="Aucun prospect ne correspond à votre recherche ou au statut choisi."
          >
            <button type="button" className={btnSecondary} onClick={resetFilters}>
              <RotateCcw className="h-4 w-4" aria-hidden="true" />
              Réinitialiser les filtres
            </button>
          </EmptyState>
        ) : (
          <>
            {/* Tableau (ordinateur ≥ 1280 px) */}
            <div className="hidden overflow-hidden xl:block">
              <table className="w-full table-fixed border-collapse text-left">
                <colgroup>
                  <col className="w-[4%]" />
                  <col className="w-[18%]" />
                  <col className="w-[11%]" />
                  <col className="w-[9%]" />
                  <col className="w-[17%]" />
                  <col className="w-[9%]" />
                  <col className="w-[12%]" />
                  <col className="w-[14%]" />
                  <col className="w-[6%]" />
                </colgroup>
                <thead>
                  <tr className="border-b border-slate-900/[0.06] bg-slate-50/80 text-[10.5px] font-bold uppercase tracking-[0.1em] text-slate-500">
                    <th scope="col" className="py-2.5 pl-4 pr-1">
                      <input
                        type="checkbox"
                        checked={allSelected}
                        onChange={toggleAll}
                        aria-label={allSelected ? "Tout désélectionner" : "Tout sélectionner"}
                        className="h-4 w-4 cursor-pointer accent-rose-600 align-middle"
                      />
                    </th>
                    <th scope="col" className="px-3 py-2.5">
                      Nom
                    </th>
                    <th scope="col" className="px-3 py-2.5">
                      Secteur
                    </th>
                    <th scope="col" className="px-3 py-2.5">
                      Ville
                    </th>
                    <th scope="col" className="px-3 py-2.5">
                      Contact
                    </th>
                    <th scope="col" className="px-3 py-2.5">
                      Source
                    </th>
                    <th scope="col" className="px-3 py-2.5">
                      Note
                    </th>
                    <th scope="col" className="px-3 py-2.5">
                      Statut
                    </th>
                    <th scope="col" className="px-2 py-2.5">
                      <span className="sr-only">Ouvrir la fiche</span>
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filtered.map((p) => (
                    <tr
                      key={p.id}
                      onClick={() => setSelectedId(p.id)}
                      className={cx(
                        "group cursor-pointer transition-colors",
                        selectedIds.has(p.id) ? "bg-rose-50/50 hover:bg-rose-50/70" : "hover:bg-brand-50/40",
                      )}
                    >
                      <td className="py-3 pl-4 pr-1" onClick={(e) => e.stopPropagation()}>
                        <input
                          type="checkbox"
                          checked={selectedIds.has(p.id)}
                          onChange={() => toggleSelect(p.id)}
                          aria-label={`Sélectionner ${p.name}`}
                          className="h-4 w-4 cursor-pointer accent-rose-600 align-middle"
                        />
                      </td>
                      <td className="min-w-0 px-2 py-3 pr-3">
                        <div className="flex min-w-0 items-center gap-3">
                          <Avatar name={p.name} id={p.id} />
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setSelectedId(p.id);
                            }}
                            className="block max-w-full truncate rounded text-left text-sm font-semibold text-slate-900 transition-colors hover:text-brand-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 focus-visible:ring-offset-2"
                            title={p.name}
                          >
                            {p.name}
                          </button>
                        </div>
                      </td>
                      <td className="min-w-0 px-3 py-3 text-sm text-slate-600">
                        <span className="block truncate" title={p.sector || undefined}>
                          {p.sector || <Dash />}
                        </span>
                      </td>
                      <td className="min-w-0 px-3 py-3 text-sm text-slate-600">
                        <span className="block truncate" title={p.city || undefined}>
                          {p.city || <Dash />}
                        </span>
                      </td>
                      <td className="px-3 py-3">
                        <div className="min-w-0 space-y-0.5">
                          <span className="flex items-center gap-1.5 text-xs text-slate-600">
                            <Mail className="h-3.5 w-3.5 shrink-0 text-slate-400" aria-hidden="true" />
                            <span className="truncate" title={p.email || undefined}>
                              {p.email || <Dash />}
                            </span>
                          </span>
                          <span className="flex items-center gap-1.5 text-xs tabular-nums text-slate-500">
                            <Phone className="h-3.5 w-3.5 shrink-0 text-slate-400" aria-hidden="true" />
                            <span className="truncate">{p.phone || <Dash />}</span>
                          </span>
                        </div>
                      </td>
                      <td className="min-w-0 px-3 py-3 text-sm text-slate-600">
                        <span className="block truncate" title={p.source || undefined}>
                          {p.source || <Dash />}
                        </span>
                      </td>
                      <td className="whitespace-nowrap px-3 py-3">
                        <Stars rating={p.rating} />
                      </td>
                      <td className="whitespace-nowrap px-3 py-3">
                        <StatusBadge status={p.status} size="sm" />
                      </td>
                      <td className="px-2 py-3">
                        <ChevronRight
                          className="h-4 w-4 text-slate-300 transition-transform group-hover:translate-x-0.5 group-hover:text-brand-600"
                          aria-hidden="true"
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Cartes (fenêtres étroites < 1280 px) */}
            <div className="bg-slate-50/70 p-3 sm:p-4 xl:hidden">
              <ul className="grid gap-3 sm:grid-cols-2 lg:gap-4">
                {filtered.map((p) => (
                  <li key={p.id} className="min-w-0">
                    <ProspectCard
                      prospect={p}
                      onOpen={() => setSelectedId(p.id)}
                      selected={selectedIds.has(p.id)}
                      onToggleSelect={() => toggleSelect(p.id)}
                    />
                  </li>
                ))}
              </ul>
            </div>
          </>
        )}
      </section>

      <p className="flex items-start gap-2 px-1 text-xs leading-relaxed text-slate-500">
        <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-400" aria-hidden="true" />
        Astuce : cliquez sur une ligne pour ouvrir la fiche du prospect, ou cochez plusieurs lignes puis
        « Supprimer la sélection » pour les effacer d&apos;un coup.
      </p>

      {/* Fenêtre d'ajout */}
      <Modal
        open={addOpen}
        onClose={() => {
          if (!addBusy) setAddOpen(false);
        }}
        title="Ajouter un prospect"
        subtitle="Seul le nom est obligatoire. Les champs vides pourront être complétés plus tard."
      >
        <ProspectForm
          key={addOpen ? "add-open" : "add-closed"}
          initial={EMPTY_PROSPECT}
          submitLabel="Ajouter le prospect"
          onSubmit={handleAdd}
          onCancel={() => setAddOpen(false)}
          busy={addBusy}
          error={addError}
        />
      </Modal>

      {/* Import CSV */}
      <ImportModal
        open={importOpen}
        onClose={() => setImportOpen(false)}
        onImported={() => void loadProspects(false)}
      />

      {/* Confirmation de suppression */}
      <Modal
        open={deleteIds !== null}
        onClose={() => {
          if (!deleteBusy) {
            setDeleteIds(null);
            setDeleteError("");
          }
        }}
        title={
          deleteIds && deleteIds.length > 1
            ? `Supprimer ${deleteIds.length} prospects ?`
            : "Supprimer ce prospect ?"
        }
        subtitle="Cette action est définitive : les fiches et leurs brouillons associés seront effacés."
        maxWidth="max-w-lg"
      >
        {deleteIds ? (
          <div className="space-y-4">
            <ul className="max-h-48 space-y-1.5 overflow-y-auto rounded-xl bg-slate-50 p-3 text-sm text-slate-700 ring-1 ring-inset ring-slate-200/80">
              {deleteIds.slice(0, 8).map((id) => {
                const target = prospects.find((p) => p.id === id);
                return (
                  <li key={id} className="flex items-center gap-2">
                    <Trash2 className="h-3.5 w-3.5 shrink-0 text-rose-500" aria-hidden="true" />
                    <span className="truncate font-medium">{target?.name ?? `Prospect #${id}`}</span>
                  </li>
                );
              })}
              {deleteIds.length > 8 ? (
                <li className="pl-5 text-xs text-slate-500">… et {deleteIds.length - 8} autre(s)</li>
              ) : null}
            </ul>
            {deleteError ? (
              <p
                role="alert"
                className="rounded-xl bg-rose-50 px-3.5 py-2.5 text-sm font-medium text-rose-800 ring-1 ring-inset ring-rose-200"
              >
                {deleteError}
              </p>
            ) : null}
            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <button
                type="button"
                className={btnSecondary}
                onClick={() => {
                  setDeleteIds(null);
                  setDeleteError("");
                }}
                disabled={deleteBusy}
              >
                Annuler
              </button>
              <button
                type="button"
                className={btnDangerSolid}
                onClick={() => void confirmDelete()}
                disabled={deleteBusy}
                aria-busy={deleteBusy}
              >
                {deleteBusy ? (
                  <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true" />
                ) : (
                  <Trash2 className="h-4 w-4" aria-hidden="true" />
                )}
                {deleteBusy
                  ? "Suppression…"
                  : deleteIds.length > 1
                    ? `Supprimer les ${deleteIds.length} prospects`
                    : "Supprimer définitivement"}
              </button>
            </div>
          </div>
        ) : null}
      </Modal>

      {/* Fiche prospect */}
      <ProspectPanel
        prospectId={selectedId}
        profile={profile}
        onClose={() => setSelectedId(null)}
        onUpdated={handleUpdated}
        onDeleted={handleDeleted}
      />
    </div>
  );
}
