"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  Building2,
  Check,
  Copy,
  ExternalLink,
  Eye,
  FileText,
  Globe,
  Link2,
  LoaderCircle,
  MessageCircle,
  Pencil,
  Plus,
  Send,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import {
  Alert,
  Badge,
  EmptyState,
  PageHeader,
  SectionHeading,
  Spinner,
  StatCard,
  cx,
} from "@/components/ui";
import { btnDanger, btnGhost, btnPrimary, btnSecondary, btnSmall, cardBase, inputBase, labelBase, textareaBase } from "@/lib/ui";
import type {
  PublicChatSource,
  VitrineDashboard,
  VitrineDocument,
  VitrineDocumentPreview,
  VitrineRequest,
  VitrineRequestStatus,
  VitrineService,
} from "@/lib/vitrine/types";

type Tab = "apercu" | "services" | "documents" | "demandes" | "assistant";

const TABS: { id: Tab; label: string; icon: typeof Eye }[] = [
  { id: "apercu", label: "Aperçu & publication", icon: Eye },
  { id: "services", label: "Services", icon: Building2 },
  { id: "documents", label: "Base de connaissances", icon: FileText },
  { id: "demandes", label: "Demandes clients", icon: MessageCircle },
  { id: "assistant", label: "Tester l'assistant", icon: Sparkles },
];

const REQUEST_STATUS_LABELS: Record<VitrineRequestStatus, string> = {
  nouveau: "Nouveau",
  en_cours: "En cours",
  traite: "Traité",
};

const REQUEST_STATUS_TONES: Record<VitrineRequestStatus, "sky" | "amber" | "emerald"> = {
  nouveau: "sky",
  en_cours: "amber",
  traite: "emerald",
};

type ApiResult<T> = { ok: boolean; data?: T; error?: string };

async function fetchJson<T>(input: RequestInfo | URL, init?: RequestInit): Promise<ApiResult<T>> {
  try {
    const response = await fetch(input, {
      cache: "no-store",
      ...init,
      headers:
        init?.body instanceof FormData
          ? init?.headers
          : { "Content-Type": "application/json", ...(init?.headers ?? {}) },
    });
    const payload = await response.json().catch(() => null);
    if (!response.ok) {
      const message =
        payload && typeof payload === "object" && "error" in payload
          ? String((payload as { error?: unknown }).error ?? "Erreur")
          : `Erreur HTTP ${response.status}`;
      return { ok: false, error: message };
    }
    return { ok: true, data: payload as T };
  } catch {
    return { ok: false, error: "Impossible de joindre le serveur. Réessayez." };
  }
}

export default function VitrineClient() {
  const [dashboard, setDashboard] = useState<VitrineDashboard | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>("apercu");
  const [origin, setOrigin] = useState("");

  const load = useCallback(async () => {
    const result = await fetchJson<VitrineDashboard>("/api/vitrine");
    setLoading(false);
    if (!result.ok || !result.data) {
      setLoadError(result.error ?? "Impossible de charger la vitrine.");
      return;
    }
    setLoadError(null);
    setDashboard(result.data);
  }, []);

  useEffect(() => {
    setOrigin(window.location.origin);
    void load();
  }, [load]);

  if (loading) {
    return (
      <div className="flex items-center justify-center py-24 text-slate-500">
        <Spinner className="h-6 w-6" />
      </div>
    );
  }

  if (!dashboard) {
    return <Alert tone="danger" title="Chargement impossible">{loadError ?? "Erreur inconnue."}</Alert>;
  }

  return (
    <div className="space-y-6 lg:space-y-7">
      <PageHeader
        icon={Globe}
        eyebrow="Espace client"
        title="Ma vitrine"
        description="Publiez vos services sur une page publique, partagez-la sur WhatsApp et laissez l'assistant répondre aux questions de vos clients à partir de vos documents."
        actions={
          dashboard.settings.published ? (
            <a
              href={`/v/${dashboard.settings.slug}`}
              target="_blank"
              rel="noreferrer"
              className={btnSecondary}
            >
              <ExternalLink className="h-4 w-4" />
              Voir la vitrine
            </a>
          ) : undefined
        }
      />

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <StatCard label="Vues" value={dashboard.stats.views} icon={Eye} tone="brand" />
        <StatCard label="Clics WhatsApp" value={dashboard.stats.whatsappClicks} icon={MessageCircle} tone="emerald" />
        <StatCard label="Questions" value={dashboard.stats.questions} icon={Sparkles} tone="violet" />
        <StatCard label="Sans réponse" value={dashboard.stats.unanswered} icon={FileText} tone="amber" />
        <StatCard label="Demandes" value={dashboard.stats.requests} icon={MessageCircle} tone="fuchsia" hint={`${dashboard.stats.newRequests} nouvelle(s)`} />
      </div>

      <div className="flex flex-wrap gap-2">
        {TABS.map((item) => {
          const Icon = item.icon;
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={cx(
                "inline-flex items-center gap-2 rounded-xl px-3.5 py-2 text-sm font-semibold transition-colors",
                active
                  ? "bg-ink-950 text-white shadow-sm"
                  : "bg-white text-slate-600 ring-1 ring-slate-200 hover:bg-slate-50 hover:text-slate-900",
              )}
            >
              <Icon className="h-4 w-4" aria-hidden="true" />
              {item.label}
              {item.id === "demandes" && dashboard.stats.newRequests > 0 ? (
                <span className={cx("rounded-full px-1.5 py-0.5 text-[10px]", active ? "bg-white/20" : "bg-brand-100 text-brand-700")}>
                  {dashboard.stats.newRequests}
                </span>
              ) : null}
            </button>
          );
        })}
      </div>

      {tab === "apercu" ? (
        <OverviewTab dashboard={dashboard} origin={origin} onReload={load} />
      ) : null}
      {tab === "services" ? <ServicesTab dashboard={dashboard} onReload={load} /> : null}
      {tab === "documents" ? <DocumentsTab dashboard={dashboard} onReload={load} /> : null}
      {tab === "demandes" ? <RequestsTab dashboard={dashboard} onReload={load} /> : null}
      {tab === "assistant" ? <AssistantTestTab /> : null}
    </div>
  );
}

/* ------------------------------- Aperçu ------------------------------------ */

function OverviewTab({
  dashboard,
  origin,
  onReload,
}: {
  dashboard: VitrineDashboard;
  origin: string;
  onReload: () => Promise<void>;
}) {
  const { settings } = dashboard;
  const [form, setForm] = useState(settings);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [copied, setCopied] = useState(false);
  const [importUrl, setImportUrl] = useState("");
  const [importing, setImporting] = useState(false);
  const [importError, setImportError] = useState<string | null>(null);
  const [importNotice, setImportNotice] = useState<string | null>(null);

  useEffect(() => {
    setForm(settings);
  }, [settings]);

  const publicUrl = settings.published ? `${origin}/v/${settings.slug}`.trim() : "";
  const shareText = publicUrl
    ? `${settings.companyName || dashboard.company.name || "Notre entreprise"} vous présente ses services : ${publicUrl}`
    : "";
  const whatsappShareUrl = shareText
    ? `https://wa.me/?text=${encodeURIComponent(shareText)}`
    : "";

  const persist = async (targetForm: typeof form, publishedOverride?: boolean) => {
    setSaving(true);
    setError(null);
    setSaved(false);
    const payload = {
      ...targetForm,
      slug: targetForm.slug.trim(),
      published: publishedOverride ?? targetForm.published,
    };
    const result = await fetchJson<{ settings: typeof settings }>("/api/vitrine/settings", {
      method: "PUT",
      body: JSON.stringify(payload),
    });
    setSaving(false);
    if (!result.ok) {
      setError(result.error ?? "Enregistrement impossible.");
      return false;
    }
    if (publishedOverride !== undefined && publishedOverride !== targetForm.published) {
      setForm((prev) => ({ ...prev, published: publishedOverride }));
    }
    setSaved(true);
    setTimeout(() => setSaved(false), 2200);
    await onReload();
    return true;
  };

  const save = async (publishedOverride?: boolean) => {
    await persist(form, publishedOverride);
  };

  const importFromWebsite = async () => {
    if (!importUrl.trim() || importing) return;
    setImporting(true);
    setImportError(null);
    setImportNotice(null);
    const result = await fetchJson<{ fields: Partial<typeof form> }>("/api/vitrine/import-website", {
      method: "POST",
      body: JSON.stringify({ url: importUrl.trim() }),
    });
    setImporting(false);
    if (!result.ok || !result.data?.fields) {
      setImportError(result.error ?? "Impossible de remplir depuis ce site web.");
      return;
    }
    const fields = result.data.fields;
    const keys = [
      "companyName",
      "activity",
      "offer",
      "valueProps",
      "headline",
      "description",
      "hours",
      "zone",
      "contactEmail",
      "contactPhone",
      "whatsapp",
    ] as const;
    setForm((prev) => {
      const next = { ...prev };
      for (const key of keys) {
        const value = fields[key];
        if (typeof value === "string" && value.trim()) next[key] = value;
      }
      return next;
    });
    setImportNotice(
      "Champs pré-remplis depuis le site web. Vérifiez-les puis cliquez sur Enregistrer pour les publier.",
    );
  };

  const clearFields = async () => {
    const ok = window.confirm(
      "Vider et enregistrer immédiatement tous les champs d'information de la vitrine (nom, activité, offre, présentation, contacts…) ? Le lien de la vitrine, l'état de publication et l'option assistant ne changent pas.",
    );
    if (!ok) return;
    const cleared = {
      ...form,
      companyName: "",
      activity: "",
      offer: "",
      valueProps: "",
      headline: "",
      description: "",
      hours: "",
      zone: "",
      contactEmail: "",
      contactPhone: "",
      whatsapp: "",
    };
    setForm(cleared);
    setImportError(null);
    setImportNotice(null);
    await persist(cleared);
  };

  const copyLink = async () => {
    if (!publicUrl) return;
    try {
      await navigator.clipboard.writeText(publicUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // presse-papiers indisponible
    }
  };

  return (
    <div className="grid gap-5 xl:grid-cols-[minmax(0,1.25fr)_minmax(0,0.75fr)]">
      <div className={cx(cardBase, "space-y-5 p-5 sm:p-6")}>
        <SectionHeading title="Informations de la vitrine" description="Ce contenu sera visible par vos clients sur la page publique." />

        {error ? <Alert tone="danger">{error}</Alert> : null}
        {saved ? <Alert tone="success">Modifications enregistrées.</Alert> : null}

        <div className="rounded-2xl bg-slate-50 p-4 ring-1 ring-inset ring-slate-900/[0.06]">
          <div className="flex items-start gap-2.5">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white text-brand-600 ring-1 ring-slate-200">
              <Globe className="h-4 w-4" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <p className="text-sm font-bold text-slate-900">Remplir depuis un site web</p>
              <p className="mt-0.5 text-xs leading-relaxed text-slate-500">
                Pré-remplit les champs ci-dessous à partir du contenu public de votre site (1 crédit IA).
                Rien n&apos;est enregistré avant votre validation.
              </p>
            </div>
          </div>
          <div className="mt-3 flex flex-col gap-2 sm:flex-row">
            <input
              className={inputBase}
              type="url"
              value={importUrl}
              onChange={(event) => setImportUrl(event.target.value)}
              placeholder="https://www.mon-entreprise.com"
              aria-label="Adresse du site web à analyser"
            />
            <button
              type="button"
              className={cx(btnSecondary, "shrink-0")}
              disabled={importing || !importUrl.trim()}
              onClick={() => void importFromWebsite()}
            >
              {importing ? <Spinner /> : <Globe className="h-4 w-4" aria-hidden="true" />}
              {importing ? "Analyse du site…" : "Remplir depuis le site"}
            </button>
          </div>
          {importError ? (
            <Alert tone="danger" className="mt-3">
              {importError}
            </Alert>
          ) : null}
          {importNotice ? (
            <Alert tone="success" className="mt-3">
              {importNotice}
            </Alert>
          ) : null}
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <label className="block">
            <span className={labelBase}>Nom affiché de l&apos;entreprise</span>
            <input
              className={inputBase}
              maxLength={160}
              value={form.companyName}
              onChange={(event) => setForm({ ...form, companyName: event.target.value })}
              placeholder="Ex. Institut Horizon Formation"
            />
          </label>
          <label className="block">
            <span className={labelBase}>Activité</span>
            <input
              className={inputBase}
              maxLength={300}
              value={form.activity}
              onChange={(event) => setForm({ ...form, activity: event.target.value })}
              placeholder="Ex. Centre de formation professionnelle"
            />
          </label>
          <label className="block sm:col-span-2">
            <span className={labelBase}>Offre principale</span>
            <textarea
              className={textareaBase}
              rows={2}
              maxLength={2000}
              value={form.offer}
              onChange={(event) => setForm({ ...form, offer: event.target.value })}
              placeholder="Ce que propose votre entreprise, en quelques phrases."
            />
          </label>
          <label className="block sm:col-span-2">
            <span className={labelBase}>Points forts / différenciation</span>
            <textarea
              className={textareaBase}
              rows={2}
              maxLength={2000}
              value={form.valueProps}
              onChange={(event) => setForm({ ...form, valueProps: event.target.value })}
              placeholder="Ex. Formateurs professionnels, 70 % de pratique, accompagnement à l'insertion."
            />
          </label>
          <label className="block sm:col-span-2">
            <span className={labelBase}>Accroche</span>
            <input
              className={inputBase}
              maxLength={200}
              value={form.headline}
              onChange={(event) => setForm({ ...form, headline: event.target.value })}
              placeholder="Ex. Artisan plombier à Douala, intervention rapide 7j/7"
            />
          </label>
          <label className="block sm:col-span-2">
            <span className={labelBase}>Présentation de l&apos;entreprise</span>
            <textarea
              className={textareaBase}
              rows={5}
              maxLength={4000}
              value={form.description}
              onChange={(event) => setForm({ ...form, description: event.target.value })}
              placeholder="Décrivez votre activité, vos engagements et ce qui vous distingue."
            />
          </label>
          <label className="block">
            <span className={labelBase}>Horaires</span>
            <input
              className={inputBase}
              value={form.hours}
              onChange={(event) => setForm({ ...form, hours: event.target.value })}
              placeholder="Lun–Sam 8h–18h"
            />
          </label>
          <label className="block">
            <span className={labelBase}>Zone d&apos;intervention</span>
            <input
              className={inputBase}
              value={form.zone}
              onChange={(event) => setForm({ ...form, zone: event.target.value })}
              placeholder="Douala et environs"
            />
          </label>
          <label className="block">
            <span className={labelBase}>Email de contact</span>
            <input
              className={inputBase}
              type="email"
              value={form.contactEmail}
              onChange={(event) => setForm({ ...form, contactEmail: event.target.value })}
            />
          </label>
          <label className="block">
            <span className={labelBase}>Téléphone de contact</span>
            <input
              className={inputBase}
              value={form.contactPhone}
              onChange={(event) => setForm({ ...form, contactPhone: event.target.value })}
            />
          </label>
          <label className="block">
            <span className={labelBase}>Numéro WhatsApp (format international, sans +)</span>
            <input
              className={inputBase}
              value={form.whatsapp}
              onChange={(event) => setForm({ ...form, whatsapp: event.target.value })}
              placeholder="2376XXXXXXXX"
            />
          </label>
          <label className="block">
            <span className={labelBase}>Lien de la vitrine</span>
            <div className="flex items-center gap-2">
              <span className="whitespace-nowrap text-xs font-semibold text-slate-500">/v/</span>
              <input
                className={inputBase}
                value={form.slug}
                onChange={(event) =>
                  setForm({
                    ...form,
                    slug: event.target.value
                      .toLowerCase()
                      .replace(/[^a-z0-9-]/g, "-")
                      .replace(/-+/g, "-"),
                  })
                }
                placeholder="mon-entreprise"
              />
            </div>
          </label>
        </div>

        <label className="flex items-start gap-3 rounded-xl bg-slate-50 p-3 ring-1 ring-slate-200">
          <input
            type="checkbox"
            className="mt-1 h-4 w-4 accent-brand-600"
            checked={form.chatbotEnabled}
            onChange={(event) => setForm({ ...form, chatbotEnabled: event.target.checked })}
          />
          <span className="text-sm text-slate-700">
            <span className="block font-semibold">Activer l&apos;assistant IA pour les visiteurs</span>
            <span className="mt-0.5 block text-xs text-slate-500">
              L&apos;assistant répond uniquement à partir de vos services et documents indexés.
            </span>
          </span>
        </label>

        <div className="flex flex-wrap items-center gap-2">
          <button type="button" className={btnPrimary} disabled={saving} onClick={() => void save()}>
            {saving ? <Spinner /> : <Check className="h-4 w-4" />}
            Enregistrer
          </button>
          <button
            type="button"
            className={btnSecondary}
            disabled={saving}
            onClick={() => void clearFields()}
            title="Vider et enregistrer les champs d'information de la vitrine"
          >
            <Trash2 className="h-4 w-4" aria-hidden="true" />
            Vider les champs
          </button>
          {settings.published ? (
            <button
              type="button"
              className={btnSecondary}
              disabled={saving}
              onClick={() => void save(false)}
            >
              Dépublier
            </button>
          ) : (
            <button
              type="button"
              className={btnSecondary}
              disabled={saving}
              onClick={() => void save(true)}
            >
              Publier la vitrine
            </button>
          )}
          <Badge tone={settings.published ? "emerald" : "slate"}>
            {settings.published ? "En ligne" : "Brouillon"}
          </Badge>
        </div>
      </div>

      <div className="space-y-5">
        <div className={cx(cardBase, "space-y-4 p-5 sm:p-6")}>
          <SectionHeading title="Partager la vitrine" description="Copiez le lien ou envoyez-le directement sur WhatsApp." />
          {settings.published ? (
            <>
              <div className="rounded-xl bg-slate-50 p-3 font-mono text-xs break-all text-slate-700 ring-1 ring-slate-200">
                {publicUrl || `/v/${settings.slug}`}
              </div>
              <div className="flex flex-wrap gap-2">
                <button type="button" className={cx(btnSecondary, btnSmall)} onClick={() => void copyLink()}>
                  {copied ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                  {copied ? "Lien copié" : "Copier le lien"}
                </button>
                <a
                  className={cx(btnPrimary, btnSmall, "bg-gradient-to-br from-emerald-500 to-teal-600 shadow-none hover:from-emerald-400 hover:to-teal-500")}
                  href={whatsappShareUrl}
                  target="_blank"
                  rel="noreferrer"
                >
                  <MessageCircle className="h-3.5 w-3.5" />
                  Partager sur WhatsApp
                </a>
                <a
                  className={cx(btnGhost, btnSmall)}
                  href={publicUrl}
                  target="_blank"
                  rel="noreferrer"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                  Ouvrir
                </a>
              </div>
              <p className="text-xs leading-relaxed text-slate-500">
                Le lien fonctionne sans compte côté client : le visiteur consulte vos services, pose ses questions à l&apos;assistant et peut vous laisser une demande.
              </p>
            </>
          ) : (
            <Alert tone="info">
              Publiez la vitrine pour générer le lien de partage. Vous pouvez tester l&apos;assistant dans l&apos;onglet dédié avant publication.
            </Alert>
          )}
        </div>

        <div className={cx(cardBase, "space-y-3 p-5 sm:p-6")}>
          <SectionHeading title="Quotas de votre offre" />
          <QuotaRow label="Services" used={dashboard.limits.usedServices} limit={dashboard.limits.services} />
          <QuotaRow label="Documents" used={dashboard.limits.usedDocuments} limit={dashboard.limits.documents} />
          <QuotaRow label="Questions ce mois" used={dashboard.limits.usedQuestions} limit={dashboard.limits.questions} />
        </div>
      </div>
    </div>
  );
}

function QuotaRow({ label, used, limit }: { label: string; used: number; limit: number }) {
  const percent = limit > 0 ? Math.min(100, Math.round((used / limit) * 100)) : 0;
  return (
    <div>
      <div className="flex items-center justify-between text-xs font-medium text-slate-600">
        <span>{label}</span>
        <span className="tabular-nums">{used} / {limit}</span>
      </div>
      <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-slate-100">
        <div className={cx("h-full rounded-full", percent >= 100 ? "bg-rose-500" : percent >= 80 ? "bg-amber-500" : "bg-brand-500")} style={{ width: `${percent}%` }} />
      </div>
    </div>
  );
}

/* ------------------------------- Services ---------------------------------- */

type ServiceFormState = {
  name: string;
  description: string;
  price: string;
  duration: string;
  imageUrl: string;
  sortOrder: string;
};

const EMPTY_SERVICE: ServiceFormState = {
  name: "",
  description: "",
  price: "",
  duration: "",
  imageUrl: "",
  sortOrder: "0",
};

function ServicesTab({ dashboard, onReload }: { dashboard: VitrineDashboard; onReload: () => Promise<void> }) {
  const [form, setForm] = useState<ServiceFormState>(EMPTY_SERVICE);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<number | null>(null);

  const reset = () => {
    setForm(EMPTY_SERVICE);
    setEditingId(null);
    setError(null);
  };

  const edit = (service: VitrineService) => {
    setEditingId(service.id);
    setError(null);
    setForm({
      name: service.name,
      description: service.description,
      price: service.price,
      duration: service.duration,
      imageUrl: service.imageUrl,
      sortOrder: String(service.sortOrder),
    });
  };

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setSaving(true);
    setError(null);
    const payload = {
      name: form.name,
      description: form.description,
      price: form.price,
      duration: form.duration,
      imageUrl: form.imageUrl,
      sortOrder: Number.isFinite(Number(form.sortOrder)) ? Number(form.sortOrder) : 0,
    };
    const result = await fetchJson(
      editingId ? `/api/vitrine/services/${editingId}` : "/api/vitrine/services",
      {
        method: editingId ? "PUT" : "POST",
        body: JSON.stringify(payload),
      },
    );
    setSaving(false);
    if (!result.ok) {
      setError(result.error ?? "Enregistrement impossible.");
      return;
    }
    reset();
    await onReload();
  };

  const remove = async (id: number) => {
    setBusyId(id);
    const result = await fetchJson(`/api/vitrine/services/${id}`, { method: "DELETE" });
    setBusyId(null);
    if (!result.ok) {
      setError(result.error ?? "Suppression impossible.");
      return;
    }
    if (editingId === id) reset();
    await onReload();
  };

  return (
    <div className="grid gap-5 xl:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)]">
      <form className={cx(cardBase, "space-y-4 p-5 sm:p-6")} onSubmit={(event) => void submit(event)}>
        <SectionHeading
          title={editingId ? "Modifier le service" : "Ajouter un service"}
          description={`${dashboard.limits.usedServices}/${dashboard.limits.services} services utilisés`}
          action={
            editingId ? (
              <button type="button" className={cx(btnGhost, btnSmall)} onClick={reset}>
                <X className="h-3.5 w-3.5" /> Annuler
              </button>
            ) : undefined
          }
        />
        {error ? <Alert tone="danger">{error}</Alert> : null}
        <label className="block">
          <span className={labelBase}>Nom du service *</span>
          <input
            className={inputBase}
            required
            maxLength={160}
            value={form.name}
            onChange={(event) => setForm({ ...form, name: event.target.value })}
            placeholder="Ex. Installation de climatisation"
          />
        </label>
        <label className="block">
          <span className={labelBase}>Description</span>
          <textarea
            className={textareaBase}
            rows={4}
            maxLength={3000}
            value={form.description}
            onChange={(event) => setForm({ ...form, description: event.target.value })}
                placeholder="Ce que comprend le service, pour qui, bénéfices concrets…"
          />
        </label>
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="block">
            <span className={labelBase}>Tarif indicatif</span>
            <input
              className={inputBase}
              value={form.price}
              onChange={(event) => setForm({ ...form, price: event.target.value })}
              placeholder="À partir de 25 000 FCFA"
            />
          </label>
          <label className="block">
            <span className={labelBase}>Durée / délai</span>
            <input
              className={inputBase}
              value={form.duration}
              onChange={(event) => setForm({ ...form, duration: event.target.value })}
              placeholder="Intervention en 24h"
            />
          </label>
          <label className="block">
            <span className={labelBase}>Ordre d&apos;affichage</span>
            <input
              className={inputBase}
              type="number"
              min={0}
              max={9999}
              value={form.sortOrder}
              onChange={(event) => setForm({ ...form, sortOrder: event.target.value })}
            />
          </label>
          <label className="block">
            <span className={labelBase}>Image (URL optionnelle)</span>
            <input
              className={inputBase}
              value={form.imageUrl}
              onChange={(event) => setForm({ ...form, imageUrl: event.target.value })}
              placeholder="https://…"
            />
          </label>
        </div>
        <button type="submit" className={btnPrimary} disabled={saving}>
          {saving ? <Spinner /> : editingId ? <Check className="h-4 w-4" /> : <Plus className="h-4 w-4" />}
          {editingId ? "Enregistrer le service" : "Ajouter le service"}
        </button>
      </form>

      <div className={cx(cardBase, "p-5 sm:p-6")}>
        <SectionHeading title="Vos services" description="Ils apparaissent sur la vitrine publique et servent de contexte à l'assistant." />
        {dashboard.services.length === 0 ? (
          <EmptyState icon={Building2} title="Aucun service pour le moment" description="Ajoutez vos prestations pour que vos clients les découvrent sur votre vitrine." />
        ) : (
          <ul className="mt-4 space-y-3">
            {dashboard.services.map((service) => (
              <li key={service.id} className="flex items-start justify-between gap-3 rounded-xl bg-slate-50 p-4 ring-1 ring-slate-200">
                <div className="min-w-0">
                  <p className="font-semibold text-slate-900">{service.name}</p>
                  {service.description ? (
                    <p className="mt-1 line-clamp-3 text-xs leading-relaxed text-slate-600">{service.description}</p>
                  ) : null}
                  <div className="mt-2 flex flex-wrap gap-2 text-[11px] font-medium text-slate-500">
                    {service.price ? <span className="rounded-full bg-white px-2 py-0.5 ring-1 ring-slate-200">{service.price}</span> : null}
                    {service.duration ? <span className="rounded-full bg-white px-2 py-0.5 ring-1 ring-slate-200">{service.duration}</span> : null}
                  </div>
                </div>
                <div className="flex shrink-0 gap-1">
                  <button type="button" className={cx(btnGhost, btnSmall)} onClick={() => edit(service)} aria-label="Modifier">
                    <Pencil className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    className={cx(btnDanger, btnSmall)}
                    onClick={() => void remove(service.id)}
                    disabled={busyId === service.id}
                    aria-label="Supprimer"
                  >
                    {busyId === service.id ? <Spinner /> : <Trash2 className="h-3.5 w-3.5" />}
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

/* ------------------------------ Documents ---------------------------------- */

function DocumentsTab({ dashboard, onReload }: { dashboard: VitrineDashboard; onReload: () => Promise<void> }) {
  const [title, setTitle] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [url, setUrl] = useState("");
  const [urlTitle, setUrlTitle] = useState("");
  const [busy, setBusy] = useState<"file" | "url" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [preview, setPreview] = useState<VitrineDocumentPreview | null>(null);
  const [previewLoadingId, setPreviewLoadingId] = useState<number | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<number | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);

  const openPreview = async (id: number) => {
    setPreviewLoadingId(id);
    setPreviewError(null);
    const result = await fetchJson<VitrineDocumentPreview>(`/api/vitrine/documents/${id}`);
    setPreviewLoadingId(null);
    if (!result.ok || !result.data) {
      setPreviewError(result.error ?? "Impossible de charger le contenu du document.");
      return;
    }
    setPreview(result.data);
  };

  const uploadFile = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!file) {
      setError("Choisissez un fichier (PDF, DOCX, TXT, MD, CSV ou JSON).");
      return;
    }
    setBusy("file");
    setError(null);
    setNotice(null);
    const formData = new FormData();
    formData.append("file", file);
    if (title.trim()) formData.append("title", title.trim());
    const result = await fetchJson<{ document: VitrineDocument }>("/api/vitrine/documents", {
      method: "POST",
      body: formData,
    });
    setBusy(null);
    if (!result.ok) {
      setError(result.error ?? "Import impossible.");
      return;
    }
    if (result.data?.document.status === "error") {
      setError(result.data.document.error || "Le document n'a pas pu être indexé.");
    } else {
      setNotice(`« ${result.data?.document.title} » indexé (${result.data?.document.chunkCount ?? 0} extraits).`);
    }
    setFile(null);
    setTitle("");
    if (fileRef.current) fileRef.current.value = "";
    await onReload();
  };

  const addUrl = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!url.trim()) return;
    setBusy("url");
    setError(null);
    setNotice(null);
    const result = await fetchJson<{ document: VitrineDocument }>("/api/vitrine/documents", {
      method: "POST",
      body: JSON.stringify({ url: url.trim(), title: urlTitle.trim() || undefined }),
    });
    setBusy(null);
    if (!result.ok) {
      setError(result.error ?? "Import impossible.");
      return;
    }
    if (result.data?.document.status === "error") {
      setError(result.data.document.error || "La page n'a pas pu être lue.");
    } else {
      setNotice(`Page « ${result.data?.document.title} » indexée.`);
    }
    setUrl("");
    setUrlTitle("");
    await onReload();
  };

  const remove = async (id: number) => {
    if (deletingId !== null) return;
    setError(null);
    setNotice(null);
    setDeletingId(id);
    try {
      const result = await fetchJson(`/api/vitrine/documents/${id}`, { method: "DELETE" });
      if (!result.ok) {
        setError(result.error ?? "Suppression impossible.");
        return;
      }
      if (preview?.document.id === id) setPreview(null);
      setNotice("Document supprimé.");
      await onReload();
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <div className="space-y-5">
      <div className="grid gap-5 lg:grid-cols-2">
        <form className={cx(cardBase, "space-y-4 p-5 sm:p-6")} onSubmit={(event) => void uploadFile(event)}>
          <SectionHeading
            title="Ajouter un document"
            description="PDF, DOCX, TXT, Markdown, CSV ou JSON (3 Mo max). Le contenu est découpé et indexé pour l'assistant."
          />
          <label className="block">
            <span className={labelBase}>Titre (optionnel)</span>
            <input
              className={inputBase}
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              placeholder="Ex. Catalogue 2026, Conditions de garantie…"
            />
          </label>
          <label className="block">
            <span className={labelBase}>Fichier</span>
            <input
              ref={fileRef}
              type="file"
              accept=".pdf,.docx,.txt,.md,.csv,.json,text/plain,application/pdf"
              onChange={(event) => setFile(event.target.files?.[0] ?? null)}
              className="block w-full text-sm text-slate-600 file:mr-3 file:rounded-lg file:border-0 file:bg-brand-50 file:px-3 file:py-2 file:text-xs file:font-semibold file:text-brand-700 hover:file:bg-brand-100"
            />
          </label>
          <button type="submit" className={btnPrimary} disabled={busy !== null}>
            {busy === "file" ? <Spinner /> : <Plus className="h-4 w-4" />}
            Indexer le document
          </button>
        </form>

        <form className={cx(cardBase, "space-y-4 p-5 sm:p-6")} onSubmit={(event) => void addUrl(event)}>
          <SectionHeading title="Ajouter une page web" description="L'AfriLead lit la page publique (texte visible) et l'ajoute à la base de connaissances." />
          <label className="block">
            <span className={labelBase}>Titre (optionnel)</span>
            <input
              className={inputBase}
              value={urlTitle}
              onChange={(event) => setUrlTitle(event.target.value)}
              placeholder="Ex. Page Services du site"
            />
          </label>
          <label className="block">
            <span className={labelBase}>Adresse de la page</span>
            <input
              className={inputBase}
              value={url}
              onChange={(event) => setUrl(event.target.value)}
              placeholder="https://www.mon-entreprise.com/services"
            />
          </label>
          <button type="submit" className={btnPrimary} disabled={busy !== null}>
            {busy === "url" ? <Spinner /> : <Link2 className="h-4 w-4" />}
            Lire et indexer la page
          </button>
        </form>
      </div>

      {error ? <Alert tone="danger">{error}</Alert> : null}
      {notice ? <Alert tone="success">{notice}</Alert> : null}
      {previewError ? <Alert tone="danger">{previewError}</Alert> : null}

      <div className={cx(cardBase, "p-5 sm:p-6")}>
        <SectionHeading
          title="Base de connaissances"
          description={`${dashboard.limits.usedDocuments}/${dashboard.limits.documents} documents utilisés sur votre offre.`}
        />
        {dashboard.documents.length === 0 ? (
          <EmptyState icon={FileText} title="Aucun document indexé" description="Ajoutez vos documents d'entreprise pour que l'assistant puisse répondre à vos clients avec des informations fiables." />
        ) : (
          <ul className="mt-4 divide-y divide-slate-100">
            {dashboard.documents.map((doc) => (
              <li
                key={doc.id}
                className={cx(
                  "flex items-start justify-between gap-4 py-3 transition-all duration-300",
                  deletingId === doc.id && "translate-x-1 opacity-30",
                )}
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="truncate font-semibold text-slate-900">{doc.title}</p>
                    <Badge tone={doc.status === "ready" ? "emerald" : "rose"}>
                      {doc.status === "ready" ? `${doc.chunkCount} extraits` : "Échec"}
                    </Badge>
                    <Badge tone="slate">{doc.sourceType.toUpperCase()}</Badge>
                  </div>
                  {doc.sourceUrl ? (
                    <p className="mt-1 truncate text-xs text-slate-500">{doc.sourceUrl}</p>
                  ) : doc.filename ? (
                    <p className="mt-1 truncate text-xs text-slate-500">{doc.filename}</p>
                  ) : null}
                  {doc.status === "error" && doc.error ? (
                    <p className="mt-1 text-xs text-rose-600">{doc.error}</p>
                  ) : (
                    <p className="mt-1 text-xs text-slate-500">{doc.charCount.toLocaleString("fr-FR")} caractères indexés</p>
                  )}
                </div>
                <div className="flex shrink-0 items-center gap-1.5">
                  <button
                    type="button"
                    className={cx(btnSecondary, btnSmall)}
                    onClick={() => void openPreview(doc.id)}
                    disabled={previewLoadingId === doc.id}
                  >
                    {previewLoadingId === doc.id ? <Spinner /> : <Eye className="h-3.5 w-3.5" />}
                    Aperçu
                  </button>
                  <button
                    type="button"
                    className={cx(btnDanger, btnSmall)}
                    onClick={() => void remove(doc.id)}
                    disabled={deletingId !== null}
                    aria-label="Supprimer le document"
                    title="Supprimer le document"
                  >
                    {deletingId === doc.id ? <Spinner /> : <Trash2 className="h-3.5 w-3.5" />}
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>

      {preview ? (
        <div
          className="fixed inset-0 z-[80] flex items-center justify-center bg-ink-950/60 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-label={`Contenu du document ${preview.document.title}`}
          onClick={() => setPreview(null)}
        >
          <div
            className="flex max-h-[86vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl ring-1 ring-slate-200"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-4 border-b border-slate-100 p-5">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="font-display text-lg font-bold tracking-tight text-slate-900">
                    {preview.document.title}
                  </h3>
                  <Badge tone="slate">{preview.document.sourceType.toUpperCase()}</Badge>
                  <Badge tone={preview.document.status === "ready" ? "emerald" : "rose"}>
                    {preview.document.status === "ready" ? `${preview.chunks.length} extraits` : "Échec"}
                  </Badge>
                </div>
                {preview.document.sourceUrl ? (
                  <p className="mt-1 truncate text-xs text-slate-500">{preview.document.sourceUrl}</p>
                ) : preview.document.filename ? (
                  <p className="mt-1 truncate text-xs text-slate-500">{preview.document.filename}</p>
                ) : null}
                <p className="mt-1 text-xs text-slate-500">
                  Contenu extrait et indexé pour l&apos;assistant — {preview.document.charCount.toLocaleString("fr-FR")} caractères.
                </p>
              </div>
              <button
                type="button"
                className={cx(btnGhost, btnSmall)}
                onClick={() => setPreview(null)}
                aria-label="Fermer l'aperçu"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto bg-slate-50 p-5">
              {preview.document.status === "error" ? (
                <Alert tone="danger" title="Document non indexé">
                  {preview.document.error || "Le contenu n'a pas pu être extrait."}
                </Alert>
              ) : preview.chunks.length === 0 ? (
                <p className="text-sm text-slate-500">Aucun contenu extrait pour ce document.</p>
              ) : (
                <div className="space-y-4">
                  {preview.chunks.map((chunk, index) => (
                    <section key={`${chunk.position}-${index}`} className="rounded-xl bg-white p-4 shadow-sm ring-1 ring-slate-200">
                      <p className="mb-2 text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400">
                        Extrait {index + 1}
                      </p>
                      <p className="whitespace-pre-wrap text-sm leading-relaxed text-slate-700">{chunk.content}</p>
                    </section>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}

/* ------------------------------- Demandes ---------------------------------- */

function RequestsTab({ dashboard, onReload }: { dashboard: VitrineDashboard; onReload: () => Promise<void> }) {
  const [busyId, setBusyId] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  const updateStatus = async (id: number, status: VitrineRequestStatus) => {
    setBusyId(id);
    setError(null);
    const result = await fetchJson(`/api/vitrine/requests/${id}`, {
      method: "PATCH",
      body: JSON.stringify({ status }),
    });
    setBusyId(null);
    if (!result.ok) {
      setError(result.error ?? "Mise à jour impossible.");
      return;
    }
    await onReload();
  };

  return (
    <div className={cx(cardBase, "p-5 sm:p-6")}>
      <SectionHeading title="Demandes clients" description="Messages laissés depuis la vitrine publique ou lorsque l'assistant ne trouve pas la réponse." />
      {error ? <Alert tone="danger">{error}</Alert> : null}
      {dashboard.requests.length === 0 ? (
        <EmptyState icon={MessageCircle} title="Aucune demande pour le moment" description="Partagez votre vitrine sur WhatsApp pour commencer à recevoir des demandes de vos clients." />
      ) : (
        <ul className="mt-4 space-y-3">
          {dashboard.requests.map((request: VitrineRequest) => (
            <li key={request.id} className="rounded-xl bg-slate-50 p-4 ring-1 ring-slate-200">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <p className="font-semibold text-slate-900">{request.name || "Visiteur"}</p>
                  <p className="mt-0.5 text-xs text-slate-500">
                    {new Date(request.createdAt).toLocaleString("fr-FR")}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <Badge tone={REQUEST_STATUS_TONES[request.status]}>{REQUEST_STATUS_LABELS[request.status]}</Badge>
                  <select
                    className="rounded-lg bg-white px-2 py-1 text-xs font-semibold text-slate-700 ring-1 ring-slate-200"
                    value={request.status}
                    disabled={busyId === request.id}
                    onChange={(event) => void updateStatus(request.id, event.target.value as VitrineRequestStatus)}
                    aria-label="Statut de la demande"
                  >
                    <option value="nouveau">Nouveau</option>
                    <option value="en_cours">En cours</option>
                    <option value="traite">Traité</option>
                  </select>
                </div>
              </div>
              <p className="mt-3 whitespace-pre-wrap text-sm leading-relaxed text-slate-700">{request.message}</p>
              {(request.email || request.phone) ? (
                <div className="mt-3 flex flex-wrap gap-3 text-xs font-medium text-brand-700">
                  {request.email ? <a href={`mailto:${request.email}`}>{request.email}</a> : null}
                  {request.phone ? <a href={`tel:${request.phone}`}>{request.phone}</a> : null}
                </div>
              ) : null}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/* ------------------------------ Test assistant ------------------------------ */

type TestMessage = { role: "user" | "assistant"; content: string; sources?: PublicChatSource[] };

function AssistantTestTab() {
  const [messages, setMessages] = useState<TestMessage[]>([]);
  const [question, setQuestion] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const endRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, pending]);

  const send = async (event: React.FormEvent) => {
    event.preventDefault();
    const text = question.trim();
    if (!text || pending) return;
    setQuestion("");
    setError(null);
    setMessages((prev) => [...prev, { role: "user", content: text }]);
    setPending(true);
    const result = await fetchJson<{ answer: string; sources: PublicChatSource[] }>("/api/vitrine/test-chat", {
      method: "POST",
      body: JSON.stringify({ question: text }),
    });
    setPending(false);
    if (!result.ok || !result.data) {
      setError(result.error ?? "Impossible de tester l'assistant.");
      return;
    }
    setMessages((prev) => [
      ...prev,
      { role: "assistant", content: result.data!.answer, sources: result.data!.sources },
    ]);
  };

  return (
    <div className={cx(cardBase, "flex min-h-[520px] flex-col overflow-hidden")}>
      <div className="border-b border-slate-100 p-5">
        <SectionHeading
          title="Tester l'assistant"
          description="Posez les questions de vos clients. Les réponses utilisent uniquement votre fiche entreprise, vos services et vos documents indexés."
        />
      </div>
      <div className="flex-1 space-y-4 overflow-y-auto p-5">
        {messages.length === 0 ? (
          <EmptyState
            icon={Sparkles}
            title="Essayez une question client"
            description="Ex. « Quels sont vos délais d'intervention ? », « Proposez-vous un devis gratuit ? », « Quels sont vos horaires ? »"
          />
        ) : (
          messages.map((message, index) => (
            <div key={index} className={cx("flex", message.role === "user" ? "justify-end" : "justify-start")}>
              <div
                className={cx(
                  "max-w-[85%] rounded-2xl px-4 py-3 text-sm leading-relaxed",
                  message.role === "user"
                    ? "bg-ink-950 text-white"
                    : "bg-slate-50 text-slate-700 ring-1 ring-slate-200",
                )}
              >
                <p className="whitespace-pre-wrap">{message.content}</p>
                {message.sources && message.sources.length > 0 ? (
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {message.sources.map((source, sourceIndex) => (
                      <span key={sourceIndex} className="rounded-full bg-white px-2 py-0.5 text-[10px] font-semibold text-slate-500 ring-1 ring-slate-200">
                        {source.title}
                      </span>
                    ))}
                  </div>
                ) : null}
              </div>
            </div>
          ))
        )}
        {pending ? (
          <div className="flex items-center gap-2 text-xs text-slate-500">
            <LoaderCircle className="h-3.5 w-3.5 animate-spin" /> L&apos;assistant réfléchit…
          </div>
        ) : null}
        <div ref={endRef} />
      </div>
      {error ? <div className="px-5 pb-3"><Alert tone="danger">{error}</Alert></div> : null}
      <form onSubmit={(event) => void send(event)} className="flex gap-2 border-t border-slate-100 p-4">
        <input
          className={inputBase}
          value={question}
          onChange={(event) => setQuestion(event.target.value)}
          placeholder="Posez une question comme un client…"
          maxLength={600}
        />
        <button type="submit" className={btnPrimary} disabled={pending || !question.trim()}>
          <Send className="h-4 w-4" />
        </button>
      </form>
    </div>
  );
}
