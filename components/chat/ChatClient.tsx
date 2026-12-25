"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
} from "react";
import {
  Bot,
  Building2,
  FileSearch,
  LoaderCircle,
  Mail,
  PanelLeftOpen,
  PieChart,
  RotateCcw,
  Send,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  SquarePen,
  type LucideIcon,
} from "lucide-react";
import { Alert, Badge, Skeleton, Spinner, cx } from "@/components/ui";
import { btnGhost, btnSecondary, btnSmall } from "@/lib/ui";
import {
  MAX_CHAT_MESSAGE_CHARS,
  type AiStatusPublic,
  type ChatMessage,
  type ChatSendResponse,
  type ChatThread,
} from "@/lib/types";
import MessageBubble from "./MessageBubble";
import ModelPicker from "./ModelPicker";
import ThreadSidebar from "./ThreadSidebar";

type AiStatus = AiStatusPublic;
type Suggestion = { icon: LucideIcon; label: string; prompt: string };
type PendingTarget = number | "new" | null;

/* --------------------------------- Visuels -------------------------------- */

function NovaAvatar({ className = "h-9 w-9" }: { className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={cx(
        "flex shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-brand-500 via-violet-500 to-fuchsia-500 text-white shadow-[0_10px_20px_-10px_rgba(124,58,237,0.85)] ring-1 ring-inset ring-white/20",
        className,
      )}
    >
      <Sparkles className="h-[18px] w-[18px]" />
    </span>
  );
}

function ModeBadge({ status }: { status: AiStatus | null }) {
  if (status === null) {
    return (
      <Badge tone="slate" icon={LoaderCircle} className="[&>svg]:animate-spin">
        Vérification…
      </Badge>
    );
  }
  if (status.configured) {
    return (
      <span className="inline-flex items-center gap-1.5">
        <Badge tone="emerald" icon={Sparkles}>
          IA connectée
        </Badge>
        <span
          className="hidden max-w-[170px] truncate rounded-full bg-slate-100 px-2.5 py-1 text-[11px] font-medium text-slate-500 lg:inline"
          title={status.model}
        >
          {status.model}
        </span>
      </span>
    );
  }
  return (
    <span
      className="inline-flex cursor-help"
      title="Aucun fournisseur IA disponible (FREEMODEL_API_KEY ou ARENA_API_KEY non configurées) : Nova répond par automatismes locaux à partir de vos données."
    >
      <Badge tone="amber" icon={Bot}>
        Mode démo
      </Badge>
    </span>
  );
}

function TypingBubble() {
  return (
    <div className="flex animate-fade-in items-start gap-3" role="status" aria-label="Nova rédige une réponse">
      <NovaAvatar className="mt-0.5 h-9 w-9" />
      <div className="min-w-0">
        <div className="mb-1 flex items-center gap-2">
          <span className="text-xs font-bold tracking-tight text-slate-800">Nova</span>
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

function MessagesSkeleton() {
  return (
    <div className="space-y-6" aria-hidden="true">
      <div className="flex justify-end">
        <Skeleton className="h-16 w-2/3 max-w-sm rounded-2xl" />
      </div>
      <div className="flex items-start gap-3">
        <Skeleton className="h-9 w-9 shrink-0 rounded-xl" />
        <div className="min-w-0 flex-1 space-y-2">
          <Skeleton className="h-3 w-16" />
          <Skeleton className="h-28 w-full max-w-xl rounded-2xl" />
          <Skeleton className="h-3 w-2/3 max-w-md" />
        </div>
      </div>
      <div className="flex justify-end">
        <Skeleton className="h-12 w-1/2 max-w-xs rounded-2xl" />
      </div>
    </div>
  );
}

function EmptyChat({
  suggestions,
  onPick,
  disabled,
  aiStatus,
}: {
  suggestions: Suggestion[];
  onPick: (prompt: string) => void;
  disabled: boolean;
  aiStatus: AiStatus | null;
}) {
  return (
    <div className="flex flex-col items-center px-1 py-4 text-center sm:py-8">
      <span className="relative flex h-16 w-16 items-center justify-center rounded-2xl bg-gradient-to-br from-brand-500 via-violet-500 to-fuchsia-500 text-white shadow-[0_22px_44px_-18px_rgba(124,58,237,0.85)] ring-1 ring-inset ring-white/25">
        <Sparkles className="h-8 w-8" aria-hidden="true" />
      </span>
      <h2 className="mt-5 font-display text-2xl font-bold tracking-tight text-slate-900">
        Comment puis-je vous aider&nbsp;?
      </h2>
      <p className="mt-2 max-w-lg text-sm leading-relaxed text-slate-500">
        Je suis <strong className="font-semibold text-slate-700">Nova</strong>, votre assistant de
        prospection. Je réponds uniquement à partir de votre profil, de vos instructions et de vos
        prospects — jamais d&apos;informations inventées.
      </p>

      <div className="mt-7 grid w-full max-w-2xl gap-2.5 sm:grid-cols-2">
        {suggestions.map(({ icon: Icon, label, prompt }) => (
          <button
            key={prompt}
            type="button"
            disabled={disabled}
            onClick={() => onPick(prompt)}
            className="group flex items-center gap-3 rounded-2xl bg-white px-3.5 py-3 text-left text-[13px] font-medium text-slate-700 shadow-[0_1px_2px_rgba(15,23,42,0.04),0_10px_24px_-20px_rgba(15,23,42,0.35)] ring-1 ring-slate-900/[0.06] transition-all duration-200 hover:-translate-y-0.5 hover:text-slate-900 hover:shadow-lift hover:ring-brand-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 disabled:cursor-wait disabled:opacity-60"
          >
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-brand-50 text-brand-600 ring-1 ring-brand-100 transition-colors group-hover:bg-gradient-to-br group-hover:from-brand-500 group-hover:to-violet-500 group-hover:text-white group-hover:ring-transparent">
              <Icon className="h-4 w-4" aria-hidden="true" />
            </span>
            <span className="min-w-0 flex-1">{label}</span>
          </button>
        ))}
      </div>

      {aiStatus && !aiStatus.configured ? (
        <p className="mt-5 max-w-xl text-xs leading-relaxed text-slate-400">
          <strong className="font-semibold text-slate-500">Mode démo actif :</strong> aucun fournisseur IA
          n&apos;est configuré côté serveur (clés{" "}
          <code className="rounded bg-slate-100 px-1 py-0.5 font-semibold text-slate-600">
            FREEMODEL_API_KEY
          </code>{" "}
          ou{" "}
          <code className="rounded bg-slate-100 px-1 py-0.5 font-semibold text-slate-600">
            ARENA_API_KEY
          </code>
          ) : Nova répond par automatismes locaux à partir de vos données.
        </p>
      ) : null}
    </div>
  );
}

/* ------------------------------- Composant chat ---------------------------- */

export default function ChatClient() {
  const [threads, setThreads] = useState<ChatThread[]>([]);
  const [threadsLoading, setThreadsLoading] = useState(true);
  const [threadsError, setThreadsError] = useState<string | null>(null);
  const [threadsTick, setThreadsTick] = useState(0);

  const [activeId, setActiveId] = useState<number | null>(null);
  const activeIdRef = useRef<number | null>(null);
  const skipLoadRef = useRef<number | null>(null);

  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [messagesLoading, setMessagesLoading] = useState(false);
  const [messagesError, setMessagesError] = useState<string | null>(null);
  const [messagesTick, setMessagesTick] = useState(0);

  const [input, setInput] = useState("");
  const [pendingFor, setPendingFor] = useState<PendingTarget>(null);
  const pending = pendingFor !== null;
  const [error, setError] = useState<string | null>(null);
  const [notices, setNotices] = useState<Record<number, string>>({});

  const [aiStatus, setAiStatus] = useState<AiStatus | null>(null);
  const [firstProspectName, setFirstProspectName] = useState<string | null>(null);
  const [sidebarOpen, setSidebarOpen] = useState(false);

  const scrollRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const hasAutoSelectedRef = useRef(false);

  const selectThread = useCallback((id: number | null) => {
    activeIdRef.current = id;
    setActiveId(id);
  }, []);

  /* ------------------------- Chargement initial des données ---------------- */

  useEffect(() => {
    let cancelled = false;
    fetch("/api/ai-status", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: AiStatus | null) => {
        if (!cancelled && data && typeof data.configured === "boolean") setAiStatus(data);
      })
      .catch(() => {});
    fetch("/api/prospects", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: unknown) => {
        if (cancelled || !Array.isArray(data)) return;
        const first = data[0] as { name?: unknown } | undefined;
        if (first && typeof first.name === "string" && first.name.trim()) {
          setFirstProspectName(first.name.trim());
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  /* --------------------------- Liste des discussions ----------------------- */

  useEffect(() => {
    let cancelled = false;
    setThreadsLoading(true);
    setThreadsError(null);
    fetch("/api/chat", { cache: "no-store" })
      .then(async (res) => {
        if (!res.ok) throw new Error("http");
        return (await res.json()) as { threads?: ChatThread[] };
      })
      .then((data) => {
        if (cancelled) return;
        const list = Array.isArray(data.threads) ? data.threads : [];
        setThreads(list);
        setThreadsLoading(false);
        if (!hasAutoSelectedRef.current && activeIdRef.current === null && list.length > 0) {
          hasAutoSelectedRef.current = true;
          selectThread(list[0].id);
        }
      })
      .catch(() => {
        if (cancelled) return;
        setThreadsLoading(false);
        setThreadsError(
          "Impossible de charger vos discussions. Vérifiez que l'application est démarrée, puis réessayez.",
        );
      });
    return () => {
      cancelled = true;
    };
  }, [threadsTick, selectThread]);

  /* ------------------------ Messages de la discussion active --------------- */

  useEffect(() => {
    if (activeId === null) {
      skipLoadRef.current = null;
      setMessages([]);
      setMessagesLoading(false);
      setMessagesError(null);
      return;
    }
    if (skipLoadRef.current === activeId) {
      // Discussion tout juste créée : les messages optimistes sont déjà affichés.
      skipLoadRef.current = null;
      return;
    }
    const controller = new AbortController();
    setMessagesLoading(true);
    setMessagesError(null);
    setError(null);
    fetch(`/api/chat/${activeId}`, { cache: "no-store", signal: controller.signal })
      .then(async (res) => {
        const data = (await res.json().catch(() => null)) as {
          thread?: ChatThread;
          messages?: ChatMessage[];
          error?: string;
        } | null;
        if (!res.ok || !data) throw new Error(data?.error ?? "Discussion introuvable.");
        return data;
      })
      .then((data) => {
        setMessages(Array.isArray(data.messages) ? data.messages : []);
        const loadedThread = data.thread;
        if (loadedThread) {
          setThreads((prev) =>
            prev.map((thread) =>
              thread.id === loadedThread.id ? { ...thread, ...loadedThread } : thread,
            ),
          );
        }
      })
      .catch((err: unknown) => {
        if (err instanceof DOMException && err.name === "AbortError") return;
        setMessages([]);
        setMessagesError("Impossible de charger les messages de cette discussion.");
      })
      .finally(() => {
        if (!controller.signal.aborted) setMessagesLoading(false);
      });
    return () => {
      controller.abort();
    };
  }, [activeId, messagesTick]);

  /* -------------------------- Défilement automatique ----------------------- */

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    el.scrollTop = el.scrollHeight;
  }, [messages, pendingFor, messagesLoading, messagesError]);

  /* -------------------------- Ajustement du textarea ----------------------- */

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    const maxHeight = 176;
    const next = Math.min(el.scrollHeight, maxHeight);
    el.style.height = `${Math.max(next, 52)}px`;
    el.style.overflowY = el.scrollHeight > maxHeight ? "auto" : "hidden";
  }, [input]);

  /* ------------------------ Verrouillage du tiroir mobile ------------------ */

  useEffect(() => {
    if (!sidebarOpen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setSidebarOpen(false);
    };
    window.addEventListener("keydown", onKey);
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = previous;
    };
  }, [sidebarOpen]);

  /* ------------------------------- Actions -------------------------------- */

  const activeThread = useMemo(
    () => threads.find((thread) => thread.id === activeId) ?? null,
    [threads, activeId],
  );

  const suggestions = useMemo<Suggestion[]>(
    () => [
      {
        icon: PieChart,
        label: "Combien de prospects par statut ?",
        prompt: "Combien de prospects par statut ?",
      },
      {
        icon: RotateCcw,
        label: "Quels prospects relancer ?",
        prompt: "Quels prospects relancer ?",
      },
      firstProspectName
        ? {
            icon: Mail,
            label: `Rédige un email pour ${firstProspectName}`,
            prompt: `Rédige un email pour ${firstProspectName}`,
          }
        : {
            icon: Mail,
            label: "Comment rédiger un premier email ?",
            prompt: "Rédige un email pour mon prospect",
          },
      {
        icon: Building2,
        label: "Résume mon profil entreprise",
        prompt: "Résume mon profil entreprise",
      },
      {
        icon: SlidersHorizontal,
        label: "Quelles sont mes instructions IA ?",
        prompt: "Quelles sont mes instructions ?",
      },
      {
        icon: FileSearch,
        label: "Comment fonctionnent les appels d'offres ?",
        prompt: "Comment fonctionnent les appels d'offres ?",
      },
    ],
    [firstProspectName],
  );

  const handleRename = useCallback(async (id: number, title: string): Promise<boolean> => {
    try {
      const res = await fetch(`/api/chat/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title }),
      });
      const data = (await res.json().catch(() => null)) as {
        thread?: ChatThread;
        error?: string;
      } | null;
      const updated = data?.thread;
      if (!res.ok || !updated) return false;
      setThreads((prev) =>
        prev.map((thread) => (thread.id === id ? { ...thread, ...updated } : thread)),
      );
      return true;
    } catch {
      return false;
    }
  }, []);

  const handleDelete = useCallback(
    async (id: number): Promise<boolean> => {
      try {
        const res = await fetch(`/api/chat/${id}`, { method: "DELETE" });
        if (!res.ok && res.status !== 404) return false;
        setThreads((prev) => prev.filter((thread) => thread.id !== id));
        if (activeIdRef.current === id) {
          skipLoadRef.current = null;
          selectThread(null);
          setMessages([]);
          setMessagesError(null);
          setError(null);
          setInput("");
        }
        return true;
      } catch {
        return false;
      }
    },
    [selectThread],
  );

  const focusComposer = useCallback(() => {
    window.requestAnimationFrame(() => textareaRef.current?.focus());
  }, []);

  const handleSelect = useCallback(
    (id: number) => {
      setSidebarOpen(false);
      if (id === activeIdRef.current) return;
      setError(null);
      setMessagesError(null);
      selectThread(id);
    },
    [selectThread],
  );

  const handleNew = useCallback(() => {
    setSidebarOpen(false);
    skipLoadRef.current = null;
    selectThread(null);
    setMessages([]);
    setMessagesError(null);
    setError(null);
    setInput("");
    focusComposer();
  }, [focusComposer, selectThread]);

  async function sendMessage(override?: string) {
    const content = (override ?? input).trim();
    if (!content || pending || messagesLoading) return;
    if (content.length > MAX_CHAT_MESSAGE_CHARS) {
      setError(
        `Message trop long : ${MAX_CHAT_MESSAGE_CHARS.toLocaleString("fr-FR")} caractères maximum.`,
      );
      return;
    }

    const activeAtSend = activeIdRef.current;
    const tempId = -Date.now();
    const tempMessage: ChatMessage = {
      id: tempId,
      threadId: activeAtSend ?? 0,
      role: "user",
      content,
      createdAt: new Date().toISOString(),
    };

    setError(null);
    setMessages((prev) => [...prev, tempMessage]);
    setInput("");
    setPendingFor(activeAtSend ?? "new");

    let createdThread: ChatThread | null = null;
    try {
      let threadId = activeAtSend;
      if (threadId === null) {
        const createdRes = await fetch("/api/chat", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: "{}",
        });
        const createdData = (await createdRes.json().catch(() => null)) as {
          thread?: ChatThread;
          error?: string;
        } | null;
        if (!createdRes.ok || !createdData?.thread) {
          throw new Error(createdData?.error ?? "Impossible de créer la discussion.");
        }
        createdThread = createdData.thread;
        threadId = createdThread.id;
      }

      const res = await fetch(`/api/chat/${threadId}/messages`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ content }),
      });
      const data = (await res.json().catch(() => null)) as
        | (Partial<ChatSendResponse> & { error?: string })
        | null;
      if (!res.ok || !data?.thread || !data.userMessage || !data.assistantMessage) {
        throw new Error(data?.error ?? "Nova n'a pas pu répondre. Réessayez dans un instant.");
      }
      const payload = data as ChatSendResponse;

      setThreads((prev) => [
        payload.thread,
        ...prev.filter((thread) => thread.id !== payload.thread.id),
      ]);
      if (payload.notice) {
        const noticeText = payload.notice;
        setNotices((prev) => ({ ...prev, [payload.assistantMessage.id]: noticeText }));
      }

      if (activeAtSend === null) {
        // Première discussion : on l'active sans recharger les messages déjà obtenus.
        if (activeIdRef.current === null) {
          skipLoadRef.current = payload.thread.id;
          selectThread(payload.thread.id);
        }
      }
      setMessages((prev) => [
        ...prev.filter((message) => message.id !== tempId),
        payload.userMessage,
        payload.assistantMessage,
      ]);
    } catch (err) {
      setMessages((prev) => prev.filter((message) => message.id !== tempId));
      setInput((current) => (current.trim() ? current : content));
      setError(
        err instanceof Error && err.message
          ? err.message
          : "Une erreur inattendue est survenue. Réessayez.",
      );
      if (createdThread) {
        // La discussion vide a bien été créée : on resynchronise la liste.
        hasAutoSelectedRef.current = true;
        setThreadsTick((tick) => tick + 1);
      }
    } finally {
      setPendingFor(null);
      focusComposer();
    }
  }

  function handleKeyDown(event: ReactKeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      if (!pending && !messagesLoading && input.trim()) void sendMessage();
    }
  }

  const typingVisible =
    pending && (pendingFor === "new" ? activeId === null : pendingFor === activeId);
  const showEmpty = !messagesLoading && !messagesError && messages.length === 0 && !typingVisible;
  const remaining = MAX_CHAT_MESSAGE_CHARS - input.length;
  const canSend = input.trim().length > 0 && !pending && !messagesLoading;

  function renderSidebar(onClose?: () => void): ReactNode {
    return (
      <ThreadSidebar
        threads={threads}
        activeId={activeId}
        loading={threadsLoading}
        error={threadsError}
        onRetry={() => setThreadsTick((tick) => tick + 1)}
        onSelect={handleSelect}
        onNew={handleNew}
        onRename={handleRename}
        onDelete={handleDelete}
        busy={pending}
        onClose={onClose}
      />
    );
  }

  return (
    <div>
      <h1 className="sr-only">Assistant IA — Nova</h1>

      <div className="flex h-[calc(100dvh-8.75rem)] min-h-[480px] flex-col overflow-hidden rounded-3xl bg-white shadow-lift ring-1 ring-slate-900/[0.06] lg:h-[calc(100dvh-5rem)] xl:grid xl:h-[calc(100dvh-5.5rem)] xl:min-h-[600px] xl:grid-cols-[300px_minmax(0,1fr)]">
        {/* Colonne des discussions (PC ≥ 1280 px) */}
        <aside className="hidden min-h-0 border-r border-slate-200/70 xl:block">
          {renderSidebar()}
        </aside>

        {/* Panneau de conversation */}
        <section className="flex min-h-0 min-w-0 flex-1 flex-col" aria-label="Conversation avec Nova">
          <header className="flex shrink-0 items-center justify-between gap-3 border-b border-slate-200/70 bg-white/90 px-3 py-3 backdrop-blur sm:px-6">
            <div className="flex min-w-0 items-center gap-2.5 sm:gap-3">
              <button
                type="button"
                onClick={() => setSidebarOpen(true)}
                aria-label="Ouvrir la liste des discussions"
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white text-slate-600 shadow-xs ring-1 ring-slate-200 transition-colors hover:bg-slate-50 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 xl:hidden"
              >
                <PanelLeftOpen className="h-[18px] w-[18px]" aria-hidden="true" />
              </button>
              <NovaAvatar className="hidden h-10 w-10 sm:flex xl:hidden" />
              <div className="min-w-0">
                <h2 className="truncate font-display text-[15px] font-bold tracking-tight text-slate-900">
                  {activeId === null
                    ? "Nouvelle discussion"
                    : (activeThread?.title ?? "Discussion")}
                </h2>
                <p className="mt-0.5 truncate text-[11.5px] text-slate-500">
                  {activeId === null
                    ? "Posez votre question à Nova — réponses fondées sur vos données."
                    : `${messages.length} message${messages.length > 1 ? "s" : ""} · réponses fondées sur vos données`}
                </p>
              </div>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <span className="hidden sm:inline-flex">
                <ModeBadge status={aiStatus} />
              </span>
              <ModelPicker status={aiStatus} onStatusChange={setAiStatus} />
              <button
                type="button"
                onClick={handleNew}
                disabled={pending || (activeId === null && messages.length === 0)}
                aria-label="Nouvelle discussion"
                title="Nouvelle discussion"
                className="flex h-9 w-9 items-center justify-center rounded-xl bg-white text-slate-600 shadow-xs ring-1 ring-slate-200 transition-colors hover:bg-slate-50 hover:text-brand-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 disabled:pointer-events-none disabled:opacity-40 xl:hidden"
              >
                <SquarePen className="h-[18px] w-[18px]" aria-hidden="true" />
              </button>
            </div>
          </header>

          <div
            ref={scrollRef}
            className="min-h-0 flex-1 overflow-y-auto bg-slate-50/70"
            aria-label="Messages de la conversation"
          >
            <div
              className="mx-auto w-full max-w-3xl px-4 py-6 sm:px-6 lg:px-8 lg:py-8"
              role="log"
              aria-live="polite"
              aria-relevant="additions text"
            >
              {messagesError ? (
                <div className="flex flex-col items-center py-8">
                  <Alert
                    tone="danger"
                    title="Impossible de charger cette discussion"
                    className="w-full max-w-xl"
                    action={
                      <button
                        type="button"
                        onClick={() => setMessagesTick((tick) => tick + 1)}
                        className={cx(btnSecondary, btnSmall)}
                      >
                        Réessayer
                      </button>
                    }
                  >
                    {messagesError}
                  </Alert>
                </div>
              ) : messagesLoading ? (
                <MessagesSkeleton />
              ) : showEmpty ? (
                <EmptyChat
                  suggestions={suggestions}
                  onPick={(prompt) => void sendMessage(prompt)}
                  disabled={pending || messagesLoading}
                  aiStatus={aiStatus}
                />
              ) : (
                <div className="space-y-6">
                  {messages.map((message) => (
                    <MessageBubble
                      key={message.id}
                      message={message}
                      notice={notices[message.id] ?? null}
                    />
                  ))}
                  {typingVisible ? <TypingBubble /> : null}
                </div>
              )}
            </div>
          </div>

          {/* Zone de saisie */}
          <div className="shrink-0 border-t border-slate-200/70 bg-white px-3 pb-3.5 pt-3 sm:px-6 sm:pb-4">
            <div className="mx-auto w-full max-w-3xl">
              {error ? (
                <Alert
                  tone="danger"
                  title="L'envoi a échoué"
                  className="mb-3"
                  action={
                    <button
                      type="button"
                      onClick={() => setError(null)}
                      className={cx(btnGhost, "px-2.5 py-1.5 text-xs")}
                    >
                      Fermer
                    </button>
                  }
                >
                  {error}
                </Alert>
              ) : null}

              <form
                onSubmit={(event) => {
                  event.preventDefault();
                  void sendMessage();
                }}
              >
                <div className="relative rounded-2xl bg-white shadow-card ring-1 ring-slate-200 transition-shadow focus-within:ring-2 focus-within:ring-brand-500">
                  <label htmlFor="chat-input" className="sr-only">
                    Votre message à Nova
                  </label>
                  <textarea
                    id="chat-input"
                    ref={textareaRef}
                    value={input}
                    onChange={(event) => setInput(event.target.value)}
                    onKeyDown={handleKeyDown}
                    rows={1}
                    maxLength={MAX_CHAT_MESSAGE_CHARS}
                    disabled={pending}
                    placeholder="Écrivez votre message… (ex. « Quels prospects relancer ? »)"
                    className="block max-h-44 min-h-[52px] w-full resize-none rounded-2xl border-0 bg-transparent px-4 pb-12 pt-3.5 text-sm leading-relaxed text-slate-900 placeholder:text-slate-400 focus:outline-none disabled:cursor-wait disabled:text-slate-500"
                  />
                  <div className="pointer-events-none absolute inset-x-3 bottom-2.5 flex items-center justify-between gap-3">
                    <span className="hidden pl-1 text-[11px] text-slate-400 md:inline">
                      Entrée pour envoyer · Maj+Entrée pour une nouvelle ligne
                    </span>
                    <span className="pl-1 text-[11px] tabular-nums text-slate-400 md:hidden">
                      {remaining <= 500 ? `${input.length} / ${MAX_CHAT_MESSAGE_CHARS}` : ""}
                    </span>
                    <button
                      type="submit"
                      disabled={!canSend}
                      aria-label="Envoyer le message"
                      className="pointer-events-auto inline-flex h-9 shrink-0 items-center gap-1.5 rounded-xl bg-gradient-to-br from-brand-600 via-brand-600 to-violet-600 px-3.5 text-xs font-semibold text-white shadow-[0_10px_20px_-10px_rgba(79,70,229,0.8)] transition-all duration-200 hover:from-brand-500 hover:via-brand-500 hover:to-violet-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 focus-visible:ring-offset-2 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      {pending ? (
                        <>
                          <Spinner className="h-4 w-4" />
                          <span className="hidden sm:inline">Nova rédige…</span>
                        </>
                      ) : (
                        <>
                          <Send className="h-4 w-4" aria-hidden="true" />
                          Envoyer
                        </>
                      )}
                    </button>
                  </div>
                </div>
              </form>

              <p className="mt-2 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-[11px] leading-relaxed text-slate-400">
                <span className="inline-flex items-start gap-1.5">
                  <ShieldCheck className="mt-px h-3.5 w-3.5 shrink-0 text-brand-500" aria-hidden="true" />
                  Zéro invention : Nova s&apos;appuie sur votre profil, vos instructions et vos
                  prospects.
                </span>
                <span className="inline-flex items-center gap-2 sm:hidden">
                  <ModeBadge status={aiStatus} />
                </span>
              </p>
            </div>
          </div>
        </section>
      </div>

      {/* Tiroir des discussions pour fenêtres étroites (< 1280 px) */}
      {sidebarOpen ? (
        <div
          className="fixed inset-0 z-50 xl:hidden"
          role="dialog"
          aria-modal="true"
          aria-label="Discussions"
        >
          <button
            type="button"
            aria-label="Fermer la liste des discussions"
            onClick={() => setSidebarOpen(false)}
            className="absolute inset-0 animate-fade-in bg-slate-950/55 backdrop-blur-sm"
          />
          <aside className="absolute inset-y-0 left-0 flex w-[88%] max-w-[330px] animate-slide-in-left flex-col overflow-hidden bg-white shadow-2xl">
            {renderSidebar(() => setSidebarOpen(false))}
          </aside>
        </div>
      ) : null}
    </div>
  );
}
