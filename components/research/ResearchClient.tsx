"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type Dispatch,
  type RefObject,
  type SetStateAction,
} from "react";
import {
  Activity,
  Bot,
  CircleCheck,
  CircleX,
  Clock,
  History,
  LoaderCircle,
  Plus,
  Rocket,
  RotateCcw,
  Search,
  Send,
  ShieldCheck,
  Sparkles,
  Trash2,
  Wifi,
} from "lucide-react";
import { Alert, Badge, EmptyState, PageHeader, SectionHeading, Skeleton, Spinner, cx } from "@/components/ui";
import Modal from "@/components/prospects/Modal";
import MessageBubble from "@/components/chat/MessageBubble";
import BriefPanel from "./BriefPanel";
import ResultsPanel from "./ResultsPanel";
import { computeResearchReadiness } from "@/lib/research/brief";
import {
  btnDangerSolid,
  btnGhost,
  btnPrimary,
  btnSecondary,
  cardBase,
  selectBase,
  textareaBase,
} from "@/lib/ui";
import {
  RESEARCH_SOURCE_LABELS,
  type ResearchBrief,
  type ResearchImportResponse,
  type ResearchMessage,
  type ResearchMessageResponse,
  type ResearchRunDetail,
  type ResearchRunStatus,
  type ResearchRunSummary,
  type ResearchSourceRun,
  type ResearchStatusResponse,
} from "@/lib/types";

type FetchResult<T> = { ok: boolean; data?: T; error?: string };

async function fetchJson<T>(url: string, init?: RequestInit): Promise<FetchResult<T>> {
  try {
    const response = await fetch(url, {
      ...init,
      cache: "no-store",
    });
    let payload: unknown = null;
    try {
      payload = await response.json();
    } catch {
      payload = null;
    }
    if (!response.ok) {
      const error =
        payload &&
        typeof payload === "object" &&
        "error" in payload &&
        typeof (payload as { error?: unknown }).error === "string"
          ? (payload as { error: string }).error
          : `Erreur serveur (HTTP ${response.status}).`;
      return { ok: false, error };
    }
    return { ok: true, data: payload as T };
  } catch {
    return { ok: false, error: "Impossible de joindre le serveur local. Vérifiez que l'application tourne." };
  }
}

const RUN_STATUS_LABELS: Record<ResearchRunStatus, string> = {
  framing: "Cadrage",
  ready: "Prêt à lancer",
  running: "Recherche en cours",
  completed: "Terminée",
  failed: "Échouée",
};

const RUN_STATUS_TONES: Record<ResearchRunStatus, "slate" | "brand" | "emerald" | "rose"> = {
  framing: "slate",
  ready: "brand",
  running: "brand",
  completed: "emerald",
  failed: "rose",
};

function TypingBubble() {
  return (
    <div
      className="flex animate-fade-in items-start gap-3"
      role="status"
      aria-label="L'agent de recherche rédige une réponse"
    >
      <span
        aria-hidden="true"
        className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-brand-500 via-violet-500 to-fuchsia-500 text-white shadow-[0_10px_20px_-10px_rgba(124,58,237,0.85)] ring-1 ring-inset ring-white/20"
      >
        <Search className="h-[18px] w-[18px]" />
      </span>
      <div className="min-w-0">
        <div className="mb-1 flex items-center gap-2">
          <span className="text-xs font-bold tracking-tight text-slate-800">Agent de recherche</span>
          <span className="text-[11px] text-slate-400">en train d&apos;écrire…</span>
        </div>
        <div className="inline-flex items-center gap-1.5 rounded-2xl rounded-tl-md bg-white px-4 py-4 shadow-card ring-1 ring-slate-900/[0.06]">
          {[-300, -150, 0].map((delay) => (
            <span
              key={delay}
              aria-hidden="true"
              className="h-2 w-2 animate-bounce rounded-full bg-brand-400"
              style={{ animationDelay: `${delay}ms` }}
            />
          ))}
        </div>
      </div>
    </div>
  );
}

function SourcesPanel({
  run,
  pollError,
  onRetry,
}: {
  run: ResearchRunDetail;
  pollError: string | null;
  onRetry: () => void;
}) {
  const active = run.status === "running";
  const pendingQualification = run.status === "completed" && run.qualification === "pending";
  const succeededCount = run.sources.filter((source) => source.status === "succeeded").length;
  const failedCount = run.sources.filter((source) => source.status === "failed").length;

  return (
    <section className={cx(cardBase, "p-5 sm:p-6")} aria-labelledby="sources-title">
      <SectionHeading
        id="sources-title"
        icon={Activity}
        title="Avancement des sources"
        description={
          active
            ? "Les runs Apify sont suivis automatiquement toutes les 3 secondes. Les sources réussies s'affichent au fur et à mesure."
            : pendingQualification
              ? "Les sources sont terminées. La qualification IA des candidats est en cours — la liste se met à jour automatiquement."
              : `${succeededCount} source${succeededCount > 1 ? "s" : ""} réussie${succeededCount > 1 ? "s" : ""}${failedCount > 0 ? ` · ${failedCount} en échec` : ""}.`
        }
        action={
          active || pendingQualification ? (
            <Badge tone="brand" icon={LoaderCircle} className="[&>svg]:animate-spin">
              {active ? "Recherche en cours" : "Qualification en cours"}
            </Badge>
          ) : null
        }
      />

      {pollError ? (
        <Alert
          tone="warning"
          title="Suivi de progression interrompu"
          className="mt-4"
          action={
            <button type="button" onClick={onRetry} className={cx(btnSecondary, "px-3 py-1.5 text-xs")}>
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              Réessayer
            </button>
          }
        >
          {pollError}
        </Alert>
      ) : null}

      <div className="mt-4 grid gap-2.5 sm:grid-cols-2">
        {run.sources.map((source) => (
          <SourceCard key={source.id} source={source} />
        ))}
      </div>
    </section>
  );
}

function SourceCard({ source }: { source: ResearchSourceRun }) {
  const tone =
    source.status === "succeeded"
      ? "emerald"
      : source.status === "failed"
        ? "rose"
        : source.status === "running"
          ? "brand"
          : "slate";
  const label =
    source.status === "succeeded"
      ? "Terminée"
      : source.status === "failed"
        ? "Échec"
        : source.status === "running"
          ? "En cours"
          : "En attente";
  const Icon =
    source.status === "succeeded"
      ? CircleCheck
      : source.status === "failed"
        ? CircleX
        : source.status === "running"
          ? LoaderCircle
          : Clock;
  return (
    <div
      className={cx(
        "rounded-2xl p-4 ring-1",
        source.status === "failed"
          ? "bg-rose-50/50 ring-rose-200"
          : source.status === "succeeded"
            ? "bg-emerald-50/40 ring-emerald-200/70"
            : "bg-white ring-slate-200/80",
      )}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-sm font-bold text-slate-900">{RESEARCH_SOURCE_LABELS[source.source]}</p>
          <p className="mt-0.5 truncate font-mono text-[10.5px] text-slate-400" title={source.actorId}>
            {source.actorId}
          </p>
        </div>
        <Badge
          tone={tone}
          icon={Icon}
          className={source.status === "running" ? "[&>svg]:animate-spin" : undefined}
        >
          {label}
        </Badge>
      </div>
      {source.status === "succeeded" ? (
        <p className="mt-2 text-xs leading-relaxed text-slate-500">
          {source.itemCount} élément{source.itemCount > 1 ? "s" : ""} brut{source.itemCount > 1 ? "s" : ""} récupéré
          {source.itemCount > 1 ? "s" : ""} depuis Apify.
        </p>
      ) : null}
      {source.status === "running" ? (
        <p className="mt-2 text-xs leading-relaxed text-slate-500">
          Run Apify en cours… tu peux quitter la page, la recherche continue côté Apify.
        </p>
      ) : null}
      {source.status === "failed" && source.error ? (
        <p className="mt-2 break-words rounded-lg bg-white px-2.5 py-2 text-xs leading-relaxed text-rose-700 ring-1 ring-rose-200">
          {source.error}
        </p>
      ) : null}
      {source.status === "pending" ? (
        <p className="mt-2 text-xs leading-relaxed text-slate-500">En attente de démarrage.</p>
      ) : null}
    </div>
  );
}

function ChatSkeleton() {
  return (
    <div className="space-y-5" aria-hidden="true">
      <div className="flex justify-end">
        <Skeleton className="h-14 w-2/3 max-w-sm rounded-2xl" />
      </div>
      <div className="flex items-start gap-3">
        <Skeleton className="h-9 w-9 shrink-0 rounded-xl" />
        <div className="min-w-0 flex-1 space-y-2">
          <Skeleton className="h-3 w-24" />
          <Skeleton className="h-28 w-full max-w-xl rounded-2xl" />
        </div>
      </div>
    </div>
  );
}

export default function ResearchClient() {
  const [status, setStatus] = useState<ResearchStatusResponse | null>(null);
  const [statusError, setStatusError] = useState<string | null>(null);
  const [probing, setProbing] = useState(false);
  const [probe, setProbe] = useState<{ ok: boolean; message: string } | null>(null);

  const [runs, setRuns] = useState<ResearchRunSummary[]>([]);
  const [runsLoading, setRunsLoading] = useState(true);
  const [runsError, setRunsError] = useState<string | null>(null);

  const [run, setRun] = useState<ResearchRunDetail | null>(null);
  const [runLoading, setRunLoading] = useState(false);
  const [runError, setRunError] = useState<string | null>(null);
  const activeRunIdRef = useRef<number | null>(null);

  const [creating, setCreating] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const [briefDraft, setBriefDraft] = useState<ResearchBrief | null>(null);
  const [briefDirty, setBriefDirty] = useState(false);
  const [briefSaving, setBriefSaving] = useState(false);
  const [briefSaved, setBriefSaved] = useState(false);
  const [briefError, setBriefError] = useState<string | null>(null);

  const [chatInput, setChatInput] = useState("");
  const [sending, setSending] = useState(false);
  const [chatError, setChatError] = useState<string | null>(null);
  const [notices, setNotices] = useState<Record<number, string>>({});

  const [launchOpen, setLaunchOpen] = useState(false);
  const [launching, setLaunching] = useState(false);
  const [launchError, setLaunchError] = useState<string | null>(null);

  const [pollError, setPollError] = useState<string | null>(null);

  const chatScrollRef = useRef<HTMLDivElement | null>(null);
  const bootstrappedRef = useRef(false);

  const refreshRuns = useCallback(async () => {
    const result = await fetchJson<{ runs: ResearchRunSummary[] }>("/api/research/runs");
    if (result.ok && result.data) setRuns(result.data.runs);
  }, []);

  const selectRun = useCallback(async (id: number) => {
    activeRunIdRef.current = id;
    setRunLoading(true);
    setRunError(null);
    setChatError(null);
    setPollError(null);
    setBriefError(null);
    setLaunchError(null);
    setNotices({});
    try {
      const result = await fetchJson<{ run: ResearchRunDetail }>(`/api/research/runs/${id}`);
      if (activeRunIdRef.current !== id) return;
      if (!result.ok || !result.data) {
        setRunError(result.error ?? "Impossible de charger la recherche.");
        setRun(null);
        setBriefDraft(null);
        return;
      }
      const loaded = result.data.run;
      setRun(loaded);
      setBriefDraft(loaded.brief);
      setBriefDirty(false);
      setBriefSaved(false);
      setChatInput("");
    } finally {
      if (activeRunIdRef.current === id) setRunLoading(false);
    }
  }, []);

  const createRun = useCallback(async () => {
    if (creating) return;
    setCreating(true);
    setRunError(null);
    try {
      const result = await fetchJson<{ run: ResearchRunDetail }>("/api/research/runs", { method: "POST" });
      if (!result.ok || !result.data) {
        setRunError(result.error ?? "Impossible de créer une nouvelle recherche.");
        setRunsError(result.error ?? "Impossible de créer une nouvelle recherche.");
        return;
      }
      const created = result.data.run;
      activeRunIdRef.current = created.id;
      setRun(created);
      setBriefDraft(created.brief);
      setBriefDirty(false);
      setBriefSaved(false);
      setBriefError(null);
      setBriefSaving(false);
      setRunError(null);
      setRunsError(null);
      setChatError(null);
      setPollError(null);
      setNotices({});
      setChatInput("");
      const summary: ResearchRunSummary = {
        id: created.id,
        title: created.title,
        status: created.status,
        sector: created.brief.sector,
        location: created.brief.location,
        createdAt: created.createdAt,
        updatedAt: created.updatedAt,
        candidateCount: 0,
      };
      setRuns((previous) => [summary, ...previous.filter((item) => item.id !== created.id)]);
    } finally {
      setCreating(false);
    }
  }, [creating]);

  /* -------------------------- Chargement initial --------------------------- */

  useEffect(() => {
    let cancelled = false;
    fetchJson<ResearchStatusResponse>("/api/research/status").then((result) => {
      if (cancelled) return;
      if (result.ok && result.data) setStatus(result.data);
      else setStatusError(result.error ?? "Impossible de vérifier la configuration Apify.");
    });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      setRunsLoading(true);
      const result = await fetchJson<{ runs: ResearchRunSummary[] }>("/api/research/runs");
      if (cancelled) return;
      setRunsLoading(false);
      if (!result.ok || !result.data) {
        setRunsError(result.error ?? "Impossible de charger l'historique des recherches.");
        return;
      }
      const list = result.data.runs;
      setRuns(list);
      if (list.length > 0) {
        void selectRun(list[0].id);
      } else if (!bootstrappedRef.current) {
        bootstrappedRef.current = true;
        void createRun();
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /* ------------------------------ Défilement chat -------------------------- */

  useEffect(() => {
    const element = chatScrollRef.current;
    if (element) element.scrollTop = element.scrollHeight;
  }, [run?.messages.length, sending, run?.id]);

  /* ------------------------ Suivi de la progression ------------------------ */

  useEffect(() => {
    if (!run) return;
    const shouldPoll =
      run.status === "running" || (run.status === "completed" && run.qualification === "pending");
    if (!shouldPoll) return;

    const runId = run.id;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;

    const poll = async () => {
      if (cancelled) return;
      const result = await fetchJson<{ run: ResearchRunDetail }>(
        `/api/research/runs/${runId}/progress`,
      );
      if (cancelled) return;
      if (result.ok && result.data) {
        const updated = result.data.run;
        if (activeRunIdRef.current === runId) setRun(updated);
        setPollError(null);
        const done =
          updated.status !== "running" &&
          !(updated.status === "completed" && updated.qualification === "pending");
        if (done) {
          void refreshRuns();
          return;
        }
      } else {
        setPollError(result.error ?? "Impossible de vérifier la progression de la recherche.");
      }
      if (!cancelled) timer = setTimeout(poll, 3000);
    };

    timer = setTimeout(poll, 3000);
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [run?.id, run?.status, run?.qualification, refreshRuns]);

  /* -------------------------------- Brief ---------------------------------- */

  const readiness = useMemo(() => {
    if (briefDraft) return computeResearchReadiness(briefDraft);
    if (run) return run.readiness;
    return { ready: false, missing: [] };
  }, [briefDraft, run]);

  const handleBriefChange = (next: ResearchBrief) => {
    setBriefDraft(next);
    setBriefDirty(true);
    setBriefSaved(false);
    setBriefError(null);
  };

  const persistBrief = async (
    draft: ResearchBrief,
    targetRunId: number,
  ): Promise<{ ok: boolean; run?: ResearchRunDetail; error?: string }> => {
    setBriefSaving(true);
    setBriefError(null);
    try {
      const result = await fetchJson<{ run: ResearchRunDetail }>(
        `/api/research/runs/${targetRunId}/brief`,
        {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(draft),
        },
      );
      if (!result.ok || !result.data) {
        const message = result.error ?? "Impossible d'enregistrer le brief.";
        setBriefError(message);
        return { ok: false, error: message };
      }
      const updated = result.data.run;
      if (activeRunIdRef.current === updated.id) {
        setRun(updated);
        setBriefDraft(updated.brief);
        setBriefDirty(false);
        setBriefSaved(true);
      }
      void refreshRuns();
      return { ok: true, run: updated };
    } finally {
      setBriefSaving(false);
    }
  };

  const handleSaveBrief = async () => {
    if (!run || !briefDraft) return;
    const result = await persistBrief(briefDraft, run.id);
    if (!result.ok) setBriefError(result.error ?? "Impossible d'enregistrer le brief.");
  };

  /* -------------------------------- Chat ----------------------------------- */

  const chatLocked =
    !run || run.status === "running" || run.status === "completed" || run.status === "failed";

  const handleSend = async () => {
    if (!run || sending || chatLocked) return;
    const text = chatInput.trim();
    if (!text) return;
    const runId = run.id;
    const tempId = -Date.now();
    const optimistic: ResearchMessage = {
      id: tempId,
      runId,
      role: "user",
      content: text,
      createdAt: new Date().toISOString(),
    };
    const previousInput = chatInput;
    setChatInput("");
    setChatError(null);
    setSending(true);
    setRun((previous) =>
      previous && previous.id === runId
        ? { ...previous, messages: [...previous.messages, optimistic] }
        : previous,
    );
    try {
      const result = await fetchJson<ResearchMessageResponse>(`/api/research/runs/${runId}/messages`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: text }),
      });
      if (activeRunIdRef.current !== runId) return;
      if (!result.ok || !result.data) {
        setRun((previous) =>
          previous && previous.id === runId
            ? { ...previous, messages: previous.messages.filter((message) => message.id !== tempId) }
            : previous,
        );
        setChatInput(previousInput);
        setChatError(result.error ?? "Impossible d'envoyer le message.");
        return;
      }
      const data = result.data;
      setRun(data.run);
      setBriefDraft(data.run.brief);
      setBriefDirty(false);
      setBriefSaved(false);
      setBriefError(null);
      if (data.notice) {
        const lastAssistant = [...data.run.messages].reverse().find((message) => message.role === "assistant");
        if (lastAssistant) {
          setNotices((previous) => ({ ...previous, [lastAssistant.id]: data.notice as string }));
        }
      }
      void refreshRuns();
    } catch {
      setRun((previous) =>
        previous && previous.id === runId
          ? { ...previous, messages: previous.messages.filter((message) => message.id !== tempId) }
          : previous,
      );
      setChatInput(previousInput);
      setChatError("Impossible de joindre le serveur local pour envoyer le message.");
    } finally {
      setSending(false);
    }
  };

  /* --------------------------- Test connexion Apify ------------------------ */

  const handleProbe = async () => {
    setProbing(true);
    setProbe(null);
    const result = await fetchJson<ResearchStatusResponse>("/api/research/status?probe=1");
    if (result.ok && result.data) {
      setStatus(result.data);
      setProbe(result.data.probe ?? { ok: false, message: "Aucune réponse du test de connexion." });
    } else {
      setProbe({ ok: false, message: result.error ?? "Impossible de tester la connexion Apify." });
    }
    setProbing(false);
  };

  /* -------------------------------- Lancement ------------------------------ */

  const openLaunch = () => {
    setLaunchError(null);
    setLaunchOpen(true);
  };

  const confirmLaunch = async () => {
    if (!run || !briefDraft) return;
    setLaunching(true);
    setLaunchError(null);
    try {
      let targetRun = run;
      if (briefDirty) {
        const saved = await persistBrief(briefDraft, run.id);
        if (!saved.ok || !saved.run) {
          setLaunchError(saved.error ?? "Impossible d'enregistrer le brief avant le lancement.");
          return;
        }
        targetRun = saved.run;
      }
      const result = await fetchJson<{ run: ResearchRunDetail }>(
        `/api/research/runs/${targetRun.id}/start`,
        { method: "POST" },
      );
      if (!result.ok || !result.data) {
        setLaunchError(result.error ?? "Impossible de lancer la recherche.");
        return;
      }
      const started = result.data.run;
      if (activeRunIdRef.current === started.id) {
        setRun(started);
        setBriefDraft(started.brief);
        setBriefDirty(false);
        setBriefSaved(false);
        setPollError(null);
        if (started.status === "failed") {
          const lastAssistant = [...started.messages].reverse().find((message) => message.role === "assistant");
          if (lastAssistant) {
            setNotices((previous) => ({
              ...previous,
              [lastAssistant.id]: "La recherche n'a pas pu démarrer. Consultez les erreurs des sources ci-dessous.",
            }));
          }
        }
      }
      setLaunchOpen(false);
      void refreshRuns();
    } finally {
      setLaunching(false);
    }
  };

  /* --------------------------------- Import -------------------------------- */

  const handleImport = async (
    candidateIds: number[],
  ): Promise<{ ok: boolean; result?: ResearchImportResponse; error?: string }> => {
    if (!run) return { ok: false, error: "Aucune recherche active." };
    const result = await fetchJson<ResearchImportResponse>(`/api/research/runs/${run.id}/import`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ candidateIds }),
    });
    if (!result.ok || !result.data) {
      return { ok: false, error: result.error ?? "L'import des candidats a échoué." };
    }
    setRun(result.data.run);
    void refreshRuns();
    return { ok: true, result: result.data };
  };

  /* -------------------------------- Suppression ---------------------------- */

  const confirmDelete = async () => {
    if (!run) return;
    setDeleting(true);
    setDeleteError(null);
    try {
      const result = await fetchJson<{ ok: boolean }>(`/api/research/runs/${run.id}`, {
        method: "DELETE",
      });
      if (!result.ok) {
        setDeleteError(result.error ?? "Impossible de supprimer cette recherche.");
        return;
      }
      setDeleteOpen(false);
      activeRunIdRef.current = null;
      setRun(null);
      setBriefDraft(null);
      setNotices({});
      setPollError(null);
      setRunError(null);
      setChatError(null);
      setChatInput("");
      const refreshed = await fetchJson<{ runs: ResearchRunSummary[] }>("/api/research/runs");
      if (refreshed.ok && refreshed.data) {
        setRuns(refreshed.data.runs);
        if (refreshed.data.runs.length > 0) {
          void selectRun(refreshed.data.runs[0].id);
        } else {
          void createRun();
        }
      } else {
        const remaining = runs.filter((item) => item.id !== run.id);
        setRuns(remaining);
        if (remaining[0]) void selectRun(remaining[0].id);
      }
    } finally {
      setDeleting(false);
    }
  };

  /* --------------------------------- Rendu --------------------------------- */

  const launchReady = Boolean(briefDraft && run && readiness.ready && status?.configured);
  const isRelaunch = run?.status === "completed" || run?.status === "failed";
  const showResults = Boolean(
    run && (run.candidates.length > 0 || run.status === "completed" || run.status === "failed"),
  );

  return (
    <div className="space-y-6 lg:space-y-7">
      <PageHeader
        icon={Search}
        eyebrow="Agent de recherche · Apify"
        stackUntilXl
        title="Recherche de clients potentiels (prospects)"
        description="Décrivez votre cible à l'agent : il précise le brief avec vous, interroge Google Maps, le Web, Facebook et LinkedIn via Apify, puis qualifie et dédoublonne les candidats. Un prospect est un client potentiel : vous choisissez ensuite manuellement ceux à importer dans votre liste."
        actions={
          <>
            <span
              className="inline-flex items-center"
              title={
                status === null
                  ? "Vérification de la configuration Apify…"
                  : status.configured
                    ? "APIFY_TOKEN est configuré côté serveur."
                    : "APIFY_TOKEN est absent de .env.local."
              }
            >
              <Badge
                tone={status === null ? "slate" : status.configured ? "emerald" : "amber"}
                icon={status === null ? LoaderCircle : status.configured ? Wifi : ShieldCheck}
                className={status === null ? "[&>svg]:animate-spin" : undefined}
              >
                {status === null ? "Apify…" : status.configured ? "Apify connecté" : "Apify non configuré"}
              </Badge>
            </span>
            <button
              type="button"
              onClick={handleProbe}
              disabled={probing}
              className={cx(btnSecondary, "px-3 py-1.5 text-xs")}
              title="Vérifier le jeton Apify auprès de l'API Apify"
            >
              {probing ? <Spinner className="h-3.5 w-3.5" /> : <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />}
              {probing ? "Test en cours…" : "Tester la connexion"}
            </button>
            <button
              type="button"
              onClick={() => void createRun()}
              disabled={creating || runLoading}
              className={cx(btnPrimary, "px-3.5 py-2 text-xs")}
            >
              {creating ? <Spinner className="h-3.5 w-3.5" /> : <Plus className="h-3.5 w-3.5" aria-hidden="true" />}
              {creating ? "Création…" : "Nouvelle recherche"}
            </button>
          </>
        }
      />

      <Alert tone="info" title="Comment trouver des clients potentiels ?">
        Cliquez sur <strong>Nouvelle recherche</strong>, décrivez vos services, votre secteur et votre zone (par
        exemple « entreprises de transport à Douala »). L&apos;agent propose des entreprises
        correspondantes ; vous choisissez celles à ajouter à vos <strong>prospects</strong> pour les contacter.
      </Alert>

      {statusError ? (
        <Alert tone="danger" title="Configuration Apify indisponible">
          {statusError}
        </Alert>
      ) : null}

      {probe ? (
        <Alert tone={probe.ok ? "success" : "danger"} title={probe.ok ? "Connexion Apify vérifiée" : "Test de connexion Apify"}>
          {probe.message}
        </Alert>
      ) : null}

      {status && !status.configured ? (
        <Alert tone="warning" title="Apify n'est pas encore configuré">
          Ajoutez{" "}
          <code className="rounded bg-amber-100/70 px-1 py-0.5 font-semibold">APIFY_TOKEN=votre_jeton</code> dans le
          fichier{" "}
          <code className="rounded bg-amber-100/70 px-1 py-0.5 font-semibold">.env.local</code> à la racine du projet,
          puis redémarrez l&apos;application. Vous pouvez déjà préparer le brief et tester le cadrage ; le lancement
          des recherches sera débloqué dès que le jeton sera reconnu. Ne collez jamais votre jeton dans la conversation.
        </Alert>
      ) : null}

      <Alert tone="info" icon={ShieldCheck} title="Service cloud externe & données publiques">
        Les recherches sont exécutées par <strong>Apify</strong> sur ses serveurs : les requêtes quittent votre machine
        et consomment les crédits de votre compte Apify. L&apos;agent ne récupère que des données professionnelles
        publiques et n&apos;invente jamais de coordonnées. Vérifiez votre base légale et respectez le RGPD
        (information des personnes concernées, droit d&apos;opposition, durée de conservation).
      </Alert>

      {/* Historique */}
      <section className={cx(cardBase, "p-4 sm:p-5")} aria-label="Historique des recherches">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
          <div className="flex min-w-0 items-center gap-2.5 sm:w-auto">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-slate-600">
              <History className="h-[18px] w-[18px]" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <p className="text-sm font-bold text-slate-900">Recherche active</p>
              <p className="text-[11.5px] text-slate-500">Historique local de vos recherches</p>
            </div>
          </div>
          <div className="flex min-w-0 flex-1 flex-col gap-2 sm:flex-row sm:items-center">
            {runsLoading ? (
              <Skeleton className="h-10 w-full rounded-xl" />
            ) : (
              <select
                value={run?.id ?? ""}
                onChange={(event) => {
                  const id = Number(event.target.value);
                  if (Number.isInteger(id) && id > 0 && id !== run?.id) void selectRun(id);
                }}
                disabled={runs.length === 0 || runLoading}
                aria-label="Choisir une recherche"
                className={cx(selectBase, "min-w-0 flex-1")}
              >
                {runs.length === 0 ? (
                  <option value="">Aucune recherche enregistrée</option>
                ) : (
                  runs.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.title} — {RUN_STATUS_LABELS[item.status]}
                      {item.candidateCount > 0 ? ` (${item.candidateCount} candidat${item.candidateCount > 1 ? "s" : ""})` : ""}
                    </option>
                  ))
                )}
              </select>
            )}
            <button
              type="button"
              onClick={() => {
                setDeleteError(null);
                setDeleteOpen(true);
              }}
              disabled={!run || deleting || runLoading}
              className={cx(btnGhost, "px-3 py-2 text-xs text-rose-600 hover:bg-rose-50 hover:text-rose-700")}
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              Supprimer
            </button>
          </div>
        </div>
        {runsError ? (
          <Alert tone="danger" className="mt-3" title="Historique indisponible">
            {runsError}
          </Alert>
        ) : null}
      </section>

      {runLoading && !run ? (
        <div className="grid gap-5 xl:grid-cols-[minmax(0,1.08fr)_minmax(0,0.92fr)]">
          <div className={cx(cardBase, "p-5 sm:p-6")}>
            <Skeleton className="h-6 w-52" />
            <div className="mt-6">
              <ChatSkeleton />
            </div>
          </div>
          <div className={cx(cardBase, "p-5 sm:p-6")}>
            <Skeleton className="h-6 w-40" />
            <div className="mt-5 space-y-3">
              {[0, 1, 2, 3, 4, 5].map((index) => (
                <Skeleton key={index} className="h-11 w-full rounded-xl" />
              ))}
            </div>
          </div>
        </div>
      ) : runError && !run ? (
        <section className={cx(cardBase, "p-4")}>
          <EmptyState
            icon={Search}
            title="Impossible de charger la recherche"
            description={runError}
          >
            <button type="button" onClick={() => window.location.reload()} className={btnSecondary}>
              <RotateCcw className="h-4 w-4" aria-hidden="true" />
              Recharger la page
            </button>
          </EmptyState>
        </section>
      ) : run && briefDraft ? (
        <>
          <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1.08fr)_minmax(0,0.92fr)]">
            {/* Chat de cadrage */}
            <section
              className="flex min-w-0 flex-col overflow-hidden rounded-2xl bg-white shadow-card ring-1 ring-slate-900/[0.06]"
              aria-labelledby="framing-title"
            >
              <div className="border-b border-slate-900/[0.06] px-5 py-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="flex min-w-0 items-start gap-3">
                    <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-brand-500 via-violet-500 to-fuchsia-500 text-white shadow-[0_10px_20px_-10px_rgba(124,58,237,0.85)]">
                      <Sparkles className="h-[18px] w-[18px]" aria-hidden="true" />
                    </span>
                    <div className="min-w-0">
                      <h2 id="framing-title" className="text-base font-bold tracking-tight text-slate-900">
                        Cadrage avec l&apos;agent
                      </h2>
                      <p className="mt-0.5 text-xs leading-relaxed text-slate-500">
                        L&apos;agent vous pose 2 à 4 questions pour construire un brief précis — sans rien inventer.
                      </p>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Badge
                      tone={run.mode === "ia" ? "violet" : "slate"}
                      icon={run.mode === "ia" ? Sparkles : Bot}
                    >
                      {run.mode === "ia" ? "Cadrage IA" : "Cadrage automatique"}
                    </Badge>
                    <Badge tone={RUN_STATUS_TONES[run.status]}>
                      {RUN_STATUS_LABELS[run.status]}
                    </Badge>
                  </div>
                </div>
              </div>

              <div
                ref={chatScrollRef}
                className="min-h-[300px] max-h-[540px] flex-1 space-y-5 overflow-y-auto bg-gradient-to-b from-slate-50/70 to-white px-4 py-5 sm:px-5"
                aria-live="polite"
              >
                {run.messages.length === 0 && !sending ? (
                  <div className="flex h-full min-h-[240px] items-center justify-center">
                    <div className="w-full max-w-sm text-center">
                      <Skeleton className="mx-auto h-10 w-10 rounded-xl" />
                      <p className="mt-3 text-sm text-slate-500">Préparation de la conversation…</p>
                    </div>
                  </div>
                ) : (
                  <>
                    {run.messages.map((message) => (
                      <MessageBubble
                        key={message.id}
                        message={message}
                        authorName="Agent de recherche"
                        noticeTitle="Réponse automatique de secours"
                        notice={message.role === "assistant" ? (notices[message.id] ?? null) : null}
                      />
                    ))}
                    {sending ? <TypingBubble /> : null}
                  </>
                )}
              </div>

              {chatError ? (
                <div className="px-4 pb-1 sm:px-5">
                  <Alert tone="danger" title="Message non envoyé">
                    {chatError}
                  </Alert>
                </div>
              ) : null}

              <form
                onSubmit={(event) => {
                  event.preventDefault();
                  void handleSend();
                }}
                className="border-t border-slate-900/[0.06] bg-white px-4 py-4 sm:px-5"
              >
                <label htmlFor="research-chat-input" className="sr-only">
                  Votre réponse à l&apos;agent de recherche
                </label>
                <textarea
                  id="research-chat-input"
                  value={chatInput}
                  onChange={(event) => setChatInput(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter" && !event.shiftKey) {
                      event.preventDefault();
                      void handleSend();
                    }
                  }}
                  rows={2}
                  maxLength={2000}
                  disabled={chatLocked || sending}
                  placeholder={
                    run.status === "running"
                      ? "Recherche en cours — le cadrage est en pause…"
                      : run.status === "completed" || run.status === "failed"
                        ? "Recherche terminée — créez une nouvelle recherche pour un autre brief."
                        : "Répondez à l'agent (ex. boulangeries artisanales à Lyon)…"
                  }
                  className={cx(textareaBase, "min-h-[76px] resize-none text-[13.5px]")}
                />
                <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2">
                  <p className="text-[11px] leading-relaxed text-slate-400">
                    {run.status === "completed" || run.status === "failed"
                      ? "Cliquez sur « Nouvelle recherche » pour définir un autre brief."
                      : "Entrée pour envoyer · Maj+Entrée pour un retour à la ligne."}
                  </p>
                  <button
                    type="submit"
                    disabled={chatLocked || sending || chatInput.trim().length === 0}
                    className={cx(btnPrimary, "px-4 py-2 text-xs")}
                  >
                    {sending ? (
                      <Spinner className="h-3.5 w-3.5" />
                    ) : (
                      <Send className="h-3.5 w-3.5" aria-hidden="true" />
                    )}
                    {sending ? "Envoi…" : "Envoyer"}
                  </button>
                </div>
              </form>
            </section>

            {/* Brief */}
            <BriefPanel
              brief={briefDraft}
              onChange={handleBriefChange}
              inputsDisabled={
                briefSaving ||
                run.status === "running" ||
                run.status === "completed" ||
                run.status === "failed"
              }
              saving={briefSaving}
              dirty={briefDirty}
              saved={briefSaved}
              error={briefError}
              readiness={readiness}
              configured={Boolean(status?.configured)}
              maxResultsCap={status?.maxResultsCap ?? 100}
              status={run.status}
              onSave={() => void handleSaveBrief()}
              onLaunch={openLaunch}
            />
          </div>

          {run.sources.length > 0 ? (
            <SourcesPanel
              run={run}
              pollError={pollError}
              onRetry={() => {
                setPollError(null);
                void getProgressOnce(run.id, activeRunIdRef, setRun, setPollError, refreshRuns);
              }}
            />
          ) : null}

          {run.status === "failed" && run.candidates.length === 0 ? (
            <Alert tone="danger" title="Recherche échouée">
              Aucune source n&apos;a abouti. Consultez les erreurs ci-dessus, vérifiez votre jeton Apify et les
              identifiants d&apos;acteurs dans <code className="rounded bg-rose-100/70 px-1">.env.local</code>, puis
              relancez la recherche.
            </Alert>
          ) : null}

          {run.status === "completed" && run.candidates.length === 0 ? (
            <Alert tone="info" title="Aucun candidat récupéré">
              Les sources ont répondu mais n&apos;ont renvoyé aucun résultat exploitable. Essayez un autre secteur, une
              autre zone ou d&apos;autres mots-clés, puis relancez la recherche.
            </Alert>
          ) : null}

          {showResults ? <ResultsPanel run={run} onImport={handleImport} /> : null}
        </>
      ) : (
        <section className={cx(cardBase, "p-4")}>
          <EmptyState
            icon={Rocket}
            title="Préparez votre première recherche"
            description="Créez une recherche pour échanger avec l'agent, construire le brief et interroger Apify."
          >
            <button
              type="button"
              onClick={() => void createRun()}
              disabled={creating}
              className={btnPrimary}
            >
              {creating ? <Spinner className="h-4 w-4" /> : <Plus className="h-4 w-4" aria-hidden="true" />}
              Nouvelle recherche
            </button>
          </EmptyState>
        </section>
      )}

      {/* Modal de confirmation du lancement */}
      <Modal
        open={launchOpen && Boolean(run && briefDraft)}
        onClose={() => {
          if (!launching) {
            setLaunchOpen(false);
            setLaunchError(null);
          }
        }}
        title={isRelaunch ? "Relancer la recherche Apify ?" : "Lancer la recherche Apify ?"}
        subtitle="Confirmez avant d'envoyer des requêtes à Apify."
        footer={
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <button
              type="button"
              onClick={() => {
                setLaunchOpen(false);
                setLaunchError(null);
              }}
              disabled={launching}
              className={btnSecondary}
            >
              Annuler
            </button>
            <button
              type="button"
              onClick={() => void confirmLaunch()}
              disabled={launching || !launchReady}
              className={btnPrimary}
            >
              {launching ? (
                <Spinner className="h-4 w-4" />
              ) : (
                <Rocket className="h-4 w-4" aria-hidden="true" />
              )}
              {launching
                ? "Lancement en cours…"
                : isRelaunch
                  ? "Relancer la recherche"
                  : "Confirmer et lancer"}
            </button>
          </div>
        }
      >
        {briefDraft ? (
          <div className="space-y-4">
            <Alert tone="warning" title="Des crédits Apify seront consommés">
              Chaque source sélectionnée lance un run sur votre compte Apify. Le volume de résultats est plafonné
              ci-dessous, mais la consommation réelle dépend des acteurs Apify et de votre offre. Vérifiez votre solde
              Apify avant de confirmer.
            </Alert>

            <div className="rounded-2xl bg-slate-50 p-4 ring-1 ring-slate-200/80">
              <p className="text-[11px] font-bold uppercase tracking-[0.12em] text-slate-500">
                Brief qui sera envoyé
              </p>
              <dl className="mt-3 grid gap-3 text-sm sm:grid-cols-2">
                <div>
                  <dt className="text-xs text-slate-500">Secteur</dt>
                  <dd className="font-semibold text-slate-900">{briefDraft.sector || "—"}</dd>
                </div>
                <div>
                  <dt className="text-xs text-slate-500">Zone géographique</dt>
                  <dd className="font-semibold text-slate-900">{briefDraft.location || "—"}</dd>
                </div>
                <div>
                  <dt className="text-xs text-slate-500">Fonctions ciblées</dt>
                  <dd className="text-slate-800">{briefDraft.targetRoles.join(", ") || "Toutes fonctions pertinentes"}</dd>
                </div>
                <div>
                  <dt className="text-xs text-slate-500">Mots-clés</dt>
                  <dd className="text-slate-800">{briefDraft.keywords.join(", ") || "Aucun"}</dd>
                </div>
                <div className="sm:col-span-2">
                  <dt className="text-xs text-slate-500">Critères de qualification</dt>
                  <dd className="text-slate-800">{briefDraft.criteria.join(" · ") || "Aucun critère explicite"}</dd>
                </div>
                {briefDraft.exclusions.length > 0 ? (
                  <div className="sm:col-span-2">
                    <dt className="text-xs text-slate-500">Exclusions</dt>
                    <dd className="text-slate-800">{briefDraft.exclusions.join(" · ")}</dd>
                  </div>
                ) : null}
              </dl>
            </div>

            <div>
              <p className="mb-2 text-[11px] font-bold uppercase tracking-[0.12em] text-slate-500">
                Sources et acteurs Apify
              </p>
              <ul className="space-y-1.5">
                {briefDraft.sources.map((source) => (
                  <li
                    key={source}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-white px-3.5 py-2.5 text-sm ring-1 ring-slate-200"
                  >
                    <span className="font-semibold text-slate-800">{RESEARCH_SOURCE_LABELS[source]}</span>
                    <span className="flex items-center gap-2">
                      <code className="rounded bg-slate-100 px-2 py-0.5 font-mono text-[11px] text-slate-600">
                        {status?.actors[source] ?? "—"}
                      </code>
                      <span className="text-xs text-slate-500">
                        max {briefDraft.maxResultsPerSource}
                      </span>
                    </span>
                  </li>
                ))}
              </ul>
              <p className="mt-2 text-xs leading-relaxed text-slate-500">
                Plafond indicatif : {briefDraft.maxResultsPerSource * briefDraft.sources.length} résultat
                {briefDraft.maxResultsPerSource * briefDraft.sources.length > 1 ? "s" : ""} brut
                {briefDraft.maxResultsPerSource * briefDraft.sources.length > 1 ? "s" : ""} avant dédoublonnage.
                Les acteurs peuvent être surchargés via les variables <code className="rounded bg-slate-100 px-1">APIFY_ACTOR_*</code>.
              </p>
            </div>

            {isRelaunch ? (
              <Alert tone="info" title="Relance">
                Les candidats et erreurs de cette recherche seront remplacés par les résultats de la nouvelle
                exécution. Les prospects déjà importés dans « Prospects » ne seront pas modifiés.
              </Alert>
            ) : null}

            <Alert tone="info" icon={ShieldCheck} title="Données publiques et RGPD">
              Apify est un service cloud externe : les requêtes de recherche quittent votre machine. Ne collectez que
              des données professionnelles publiques, vérifiez votre base légale et respectez le RGPD (information,
              droit d&apos;opposition). L&apos;IA ne complète jamais les coordonnées manquantes.
            </Alert>

            {briefDirty ? (
              <p className="text-xs leading-relaxed text-slate-500">
                Vos modifications du brief seront d&apos;abord enregistrées automatiquement.
              </p>
            ) : null}

            {!launchReady ? (
              <Alert tone="warning" title="Lancement indisponible">
                {!status?.configured
                  ? "Ajoutez APIFY_TOKEN dans .env.local puis redémarrez l'application pour lancer la recherche."
                  : !readiness.ready
                    ? `Le brief est incomplet : ${readiness.missing.join(", ")}.`
                    : "Vérifiez le brief avant de lancer la recherche."}
              </Alert>
            ) : null}

            {launchError ? (
              <Alert tone="danger" title="Lancement impossible">
                {launchError}
              </Alert>
            ) : null}
          </div>
        ) : null}
      </Modal>

      {/* Modal de suppression */}
      <Modal
        open={deleteOpen}
        onClose={() => {
          if (!deleting) setDeleteOpen(false);
        }}
        title="Supprimer cette recherche ?"
        subtitle="Cette action est définitive."
        maxWidth="max-w-lg"
        footer={
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <button
              type="button"
              onClick={() => setDeleteOpen(false)}
              disabled={deleting}
              className={btnSecondary}
            >
              Annuler
            </button>
            <button
              type="button"
              onClick={() => void confirmDelete()}
              disabled={deleting}
              className={btnDangerSolid}
            >
              {deleting ? <Spinner className="h-4 w-4" /> : <Trash2 className="h-4 w-4" aria-hidden="true" />}
              {deleting ? "Suppression…" : "Supprimer définitivement"}
            </button>
          </div>
        }
      >
        <div className="space-y-3">
          <Alert tone="warning">
            Le brief, la conversation, les candidats non importés et les sources de cette recherche seront supprimés
            de la base locale. Les prospects déjà importés dans « Prospects » ne sont pas affectés.
            {run?.status === "running"
              ? " Les runs Apify encore en cours seront interrompus (les crédits déjà consommés restent dus)."
              : ""}
          </Alert>
          {deleteError ? (
            <Alert tone="danger" title="Suppression impossible">
              {deleteError}
            </Alert>
          ) : null}
        </div>
      </Modal>
    </div>
  );
}

async function getProgressOnce(
  runId: number,
  activeRunIdRef: RefObject<number | null>,
  setRun: Dispatch<SetStateAction<ResearchRunDetail | null>>,
  setPollError: Dispatch<SetStateAction<string | null>>,
  refreshRuns: () => Promise<void>,
): Promise<void> {
  const result = await fetchJson<{ run: ResearchRunDetail }>(`/api/research/runs/${runId}/progress`);
  if (!result.ok || !result.data) {
    setPollError(result.error ?? "Impossible de vérifier la progression de la recherche.");
    return;
  }
  setPollError(null);
  if (activeRunIdRef.current === runId) setRun(result.data.run);
  if (result.data.run.status !== "running") void refreshRuns();
}
