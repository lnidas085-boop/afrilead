"use client";

import { Sparkles } from "lucide-react";
import { Alert } from "@/components/ui";
import type { ChatMessage } from "@/lib/types";
import Markdown, { CopyButton } from "./Markdown";

function messageTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" });
}

export default function MessageBubble({
  message,
  notice,
  authorName = "Nova",
  noticeTitle = "Réponse automatique de secours",
}: {
  message: Pick<ChatMessage, "role" | "content" | "createdAt">;
  notice?: string | null;
  authorName?: string;
  noticeTitle?: string;
}) {
  const time = messageTime(message.createdAt);

  if (message.role === "user") {
    return (
      <div className="flex animate-fade-up flex-col items-end gap-1">
        <div className="max-w-[90%] rounded-2xl rounded-br-md bg-gradient-to-br from-brand-600 via-brand-600 to-violet-600 px-4 py-3 text-sm leading-relaxed text-white shadow-[0_12px_26px_-16px_rgba(79,70,229,0.9)] sm:max-w-[78%]">
          <p className="whitespace-pre-wrap break-words">{message.content}</p>
        </div>
        <span className="pr-1 text-[11px] text-slate-400">
          Vous{time ? ` · ${time}` : ""}
        </span>
      </div>
    );
  }

  return (
    <div className="flex animate-fade-up items-start gap-3">
      <span
        aria-hidden="true"
        className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-brand-500 via-violet-500 to-fuchsia-500 text-white shadow-[0_10px_20px_-10px_rgba(124,58,237,0.85)] ring-1 ring-inset ring-white/20"
      >
        <Sparkles className="h-[18px] w-[18px]" />
      </span>
      <div className="min-w-0 max-w-[min(100%,760px)] flex-1">
        <div className="mb-1 flex items-center gap-2">
          <span className="text-xs font-bold tracking-tight text-slate-800">{authorName}</span>
          {time ? <span className="text-[11px] text-slate-400">{time}</span> : null}
        </div>
        <div className="rounded-2xl rounded-tl-md bg-white px-4 py-3.5 shadow-card ring-1 ring-slate-900/[0.06]">
          <Markdown content={message.content} />
        </div>
        {notice ? (
          <div className="mt-2">
            <Alert tone="warning" title={noticeTitle}>
              {notice}
            </Alert>
          </div>
        ) : null}
        <div className="mt-1 flex items-center gap-1 pl-0.5">
          <CopyButton text={message.content} label="Copier la réponse" />
        </div>
      </div>
    </div>
  );
}
