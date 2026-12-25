"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  Check,
  Clock,
  MessageSquare,
  MessagesSquare,
  Pencil,
  Sparkles,
  SquarePen,
  Trash2,
  TriangleAlert,
  X,
} from "lucide-react";
import { EmptyState, Skeleton, Spinner, cx } from "@/components/ui";
import { btnDangerSolid, btnGhost, btnPrimary, btnSecondary, btnSmall, inputBase } from "@/lib/ui";
import type { ChatThread } from "@/lib/types";

function parseDate(iso: string): Date | null {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? null : date;
}

/** Date compacte pour la liste des discussions : heure si aujourd'hui, sinon jour + mois. */
function shortDate(iso: string): string {
  const date = parseDate(iso);
  if (!date) return "";
  const now = new Date();
  const sameDay =
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate();
  if (sameDay) {
    return date.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" });
  }
  if (date.getFullYear() === now.getFullYear()) {
    return date.toLocaleDateString("fr-FR", { day: "numeric", month: "short" });
  }
  return date.toLocaleDateString("fr-FR", { day: "numeric", month: "short", year: "2-digit" });
}

export default function ThreadSidebar({
  threads,
  activeId,
  loading,
  error,
  onRetry,
  onSelect,
  onNew,
  onRename,
  onDelete,
  busy = false,
  className = "",
  onClose,
}: {
  threads: ChatThread[];
  activeId: number | null;
  loading: boolean;
  error: string | null;
  onRetry: () => void;
  onSelect: (id: number) => void;
  onNew: () => void;
  onRename: (id: number, title: string) => Promise<boolean>;
  onDelete: (id: number) => Promise<boolean>;
  busy?: boolean;
  className?: string;
  onClose?: () => void;
}) {
  const [editingId, setEditingId] = useState<number | null>(null);
  const [editTitle, setEditTitle] = useState("");
  const [confirmId, setConfirmId] = useState<number | null>(null);
  const [workingId, setWorkingId] = useState<number | null>(null);
  const [actionError, setActionError] = useState<{ id: number; message: string } | null>(null);
  const editInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (editingId !== null) {
      editInputRef.current?.focus();
      editInputRef.current?.select();
    }
  }, [editingId]);

  /* Si la discussion en cours d'édition ou de suppression disparaît, on réinitialise l'état local. */
  useEffect(() => {
    if (editingId !== null && !threads.some((thread) => thread.id === editingId)) {
      setEditingId(null);
      setActionError(null);
    }
    if (confirmId !== null && !threads.some((thread) => thread.id === confirmId)) {
      setConfirmId(null);
    }
  }, [threads, editingId, confirmId]);

  async function commitRename(id: number) {
    const thread = threads.find((item) => item.id === id);
    const clean = editTitle.trim();
    if (!thread) {
      setEditingId(null);
      return;
    }
    if (!clean || clean === thread.title) {
      setEditingId(null);
      setActionError(null);
      return;
    }
    setWorkingId(id);
    setActionError(null);
    const ok = await onRename(id, clean);
    setWorkingId(null);
    if (ok) {
      setEditingId(null);
    } else {
      setActionError({ id, message: "Le renommage a échoué. Réessayez." });
    }
  }

  async function commitDelete(id: number) {
    setWorkingId(id);
    setActionError(null);
    const ok = await onDelete(id);
    setWorkingId(null);
    setConfirmId(null);
    if (!ok) setActionError({ id, message: "La suppression a échoué. Réessayez." });
  }

  function handleRenameSubmit(event: FormEvent<HTMLFormElement>, id: number) {
    event.preventDefault();
    if (workingId === id) return;
    void commitRename(id);
  }

  return (
    <div className={cx("flex h-full min-h-0 flex-col bg-gradient-to-b from-white to-slate-50/80", className)}>
      {/* En-tête de la colonne */}
      <div className="flex shrink-0 flex-col gap-3.5 border-b border-slate-200/70 p-4">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-brand-500 via-violet-500 to-fuchsia-500 text-white shadow-[0_10px_20px_-10px_rgba(124,58,237,0.8)]">
              <Sparkles className="h-[18px] w-[18px]" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <p className="font-display text-[15px] font-extrabold leading-tight tracking-tight text-slate-900">
                Nova
              </p>
              <p className="text-[11px] font-medium text-slate-500">Assistant IA</p>
            </div>
          </div>
          {onClose ? (
            <button
              type="button"
              onClick={onClose}
              aria-label="Fermer la liste des discussions"
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white text-slate-500 ring-1 ring-slate-200 transition-colors hover:bg-slate-50 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
            >
              <X className="h-[18px] w-[18px]" aria-hidden="true" />
            </button>
          ) : null}
        </div>

        <button
          type="button"
          onClick={onNew}
          disabled={busy}
          className={cx(btnPrimary, "w-full")}
        >
          <SquarePen className="h-4 w-4" aria-hidden="true" />
          Nouvelle discussion
        </button>
      </div>

      {/* Liste des discussions */}
      <div className="flex shrink-0 items-center justify-between px-4 pb-1.5 pt-4">
        <h2 className="text-[10.5px] font-bold uppercase tracking-[0.16em] text-slate-500">
          Discussions
        </h2>
        {threads.length > 0 ? (
          <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold tabular-nums text-slate-500">
            {threads.length}
          </span>
        ) : null}
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-3 pb-4">
        {loading ? (
          <div className="space-y-2" aria-hidden="true">
            {[0, 1, 2, 3, 4].map((index) => (
              <div
                key={index}
                className="flex items-start gap-3 rounded-2xl bg-white/70 px-3 py-3 ring-1 ring-slate-900/[0.04]"
              >
                <Skeleton className="h-8 w-8 shrink-0 rounded-xl" />
                <div className="min-w-0 flex-1 space-y-1.5">
                  <Skeleton className="h-3 w-3/4" />
                  <Skeleton className="h-2.5 w-full" />
                  <Skeleton className="h-2.5 w-16" />
                </div>
              </div>
            ))}
            <span className="sr-only">Chargement des discussions…</span>
          </div>
        ) : error ? (
          <div className="rounded-2xl bg-rose-50 p-3.5 ring-1 ring-rose-200" role="alert">
            <p className="flex items-start gap-2 text-xs font-semibold leading-relaxed text-rose-900">
              <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0 text-rose-500" aria-hidden="true" />
              {error}
            </p>
            <button
              type="button"
              onClick={onRetry}
              className={cx(btnSecondary, btnSmall, "mt-2.5")}
            >
              Réessayer
            </button>
          </div>
        ) : threads.length === 0 ? (
          <EmptyState
            icon={MessagesSquare}
            title="Aucune discussion"
            description="Posez votre première question à Nova : la conversation apparaîtra ici pour que vous puissiez la retrouver."
            className="px-3 py-8"
          />
        ) : (
          <ul className="space-y-1.5">
            {threads.map((thread) => {
              const active = thread.id === activeId;
              const editing = editingId === thread.id;
              const confirming = confirmId === thread.id;
              const working = workingId === thread.id;
              const itemError = actionError?.id === thread.id ? actionError.message : null;

              if (confirming) {
                return (
                  <li
                    key={thread.id}
                    className="animate-pop rounded-2xl bg-rose-50 p-3 ring-1 ring-rose-200"
                  >
                    <p className="text-xs font-semibold text-rose-900">
                      Supprimer cette discussion&nbsp;?
                    </p>
                    <p className="mt-1 text-[11px] leading-relaxed text-rose-700/80">
                      «&nbsp;{thread.title}&nbsp;» et ses messages seront définitivement effacés.
                    </p>
                    {itemError ? (
                      <p className="mt-1.5 text-[11px] font-medium text-rose-700" role="alert">
                        {itemError}
                      </p>
                    ) : null}
                    <div className="mt-2.5 flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={working}
                        onClick={() => void commitDelete(thread.id)}
                        className={cx(btnDangerSolid, btnSmall)}
                      >
                        {working ? (
                          <Spinner className="h-3.5 w-3.5" />
                        ) : (
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        )}
                        Supprimer
                      </button>
                      <button
                        type="button"
                        disabled={working}
                        onClick={() => {
                          setConfirmId(null);
                          setActionError(null);
                        }}
                        className={cx(btnGhost, btnSmall)}
                      >
                        Annuler
                      </button>
                    </div>
                  </li>
                );
              }

              if (editing) {
                return (
                  <li
                    key={thread.id}
                    className="rounded-2xl bg-white p-2.5 shadow-card ring-2 ring-brand-400"
                  >
                    <form onSubmit={(event) => handleRenameSubmit(event, thread.id)}>
                      <label htmlFor={`thread-title-${thread.id}`} className="sr-only">
                        Nouveau titre de la discussion
                      </label>
                      <input
                        id={`thread-title-${thread.id}`}
                        ref={editInputRef}
                        type="text"
                        value={editTitle}
                        onChange={(event) => setEditTitle(event.target.value)}
                        maxLength={90}
                        disabled={working}
                        onKeyDown={(event) => {
                          if (event.key === "Escape") {
                            event.preventDefault();
                            setEditingId(null);
                            setActionError(null);
                          }
                        }}
                        className={cx(inputBase, "px-3 py-2 text-xs")}
                      />
                      {itemError ? (
                        <p className="mt-1.5 text-[11px] font-medium text-rose-600" role="alert">
                          {itemError}
                        </p>
                      ) : null}
                      <div className="mt-2 flex items-center gap-1.5">
                        <button
                          type="submit"
                          disabled={working || !editTitle.trim()}
                          className={cx(btnPrimary, btnSmall)}
                        >
                          {working ? (
                            <Spinner className="h-3.5 w-3.5" />
                          ) : (
                            <Check className="h-3.5 w-3.5" aria-hidden="true" />
                          )}
                          Enregistrer
                        </button>
                        <button
                          type="button"
                          disabled={working}
                          onClick={() => {
                            setEditingId(null);
                            setActionError(null);
                          }}
                          className={cx(btnGhost, btnSmall)}
                        >
                          Annuler
                        </button>
                      </div>
                    </form>
                  </li>
                );
              }

              return (
                <li key={thread.id} className="group relative">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => onSelect(thread.id)}
                    aria-current={active ? "true" : undefined}
                    className={cx(
                      "flex w-full items-start gap-3 rounded-2xl px-3 py-2.5 pr-16 text-left transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500",
                      active
                        ? "bg-white shadow-card ring-1 ring-brand-100"
                        : "hover:bg-white/80",
                      busy && "cursor-wait opacity-70",
                    )}
                  >
                    <span
                      className={cx(
                        "mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl ring-1 transition-colors",
                        active
                          ? "bg-gradient-to-br from-brand-500 via-violet-500 to-fuchsia-500 text-white shadow-[0_8px_16px_-8px_rgba(124,58,237,0.8)] ring-transparent"
                          : "bg-white text-slate-500 ring-slate-200",
                      )}
                    >
                      <MessageSquare className="h-4 w-4" aria-hidden="true" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span
                        className={cx(
                          "block truncate text-[13px] font-semibold leading-snug",
                          active ? "text-slate-900" : "text-slate-700",
                        )}
                        title={thread.title}
                      >
                        {thread.title}
                      </span>
                      {thread.preview ? (
                        <span className="mt-0.5 block truncate text-[11px] leading-relaxed text-slate-500">
                          {thread.preview}
                        </span>
                      ) : (
                        <span className="mt-0.5 block truncate text-[11px] italic leading-relaxed text-slate-400">
                          Aucun message pour l&apos;instant
                        </span>
                      )}
                      <span className="mt-1 flex items-center gap-1.5 text-[10.5px] font-medium text-slate-400">
                        <Clock className="h-3 w-3 shrink-0" aria-hidden="true" />
                        <span>{shortDate(thread.updatedAt)}</span>
                        {thread.messageCount > 0 ? (
                          <>
                            <span aria-hidden="true">·</span>
                            <span>
                              {thread.messageCount} message{thread.messageCount > 1 ? "s" : ""}
                            </span>
                          </>
                        ) : null}
                      </span>
                    </span>
                  </button>

                  <div className="absolute right-1.5 top-2 flex items-center gap-0.5 opacity-70 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => {
                        setEditingId(thread.id);
                        setEditTitle(thread.title);
                        setConfirmId(null);
                        setActionError(null);
                      }}
                      aria-label={`Renommer la discussion « ${thread.title} »`}
                      title="Renommer"
                      className="flex h-7 w-7 items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 disabled:opacity-40"
                    >
                      <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => {
                        setConfirmId(thread.id);
                        setEditingId(null);
                        setActionError(null);
                      }}
                      aria-label={`Supprimer la discussion « ${thread.title} »`}
                      title="Supprimer"
                      className="flex h-7 w-7 items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-rose-50 hover:text-rose-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-400 disabled:opacity-40"
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  </div>

                  {itemError ? (
                    <p className="px-3 pb-1.5 text-[11px] font-medium text-rose-600" role="alert">
                      {itemError}
                    </p>
                  ) : null}
                </li>
              );
            })}
          </ul>
        )}
      </div>

      <p className="flex shrink-0 items-start gap-1.5 border-t border-slate-200/70 px-4 py-3 text-[10.5px] leading-relaxed text-slate-400">
        <Sparkles className="mt-px h-3.5 w-3.5 shrink-0 text-brand-400" aria-hidden="true" />
        Les discussions sont enregistrées localement sur cet ordinateur.
      </p>
    </div>
  );
}
