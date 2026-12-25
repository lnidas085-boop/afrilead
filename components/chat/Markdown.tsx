"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { Check, Copy } from "lucide-react";
import { cx } from "@/components/ui";

/* ------------------------------- Bouton copier ----------------------------- */

export function CopyButton({
  text,
  label = "Copier",
  dark = false,
  className = "",
}: {
  text: string;
  label?: string;
  dark?: boolean;
  className?: string;
}) {
  const [copied, setCopied] = useState(false);
  const timer = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (timer.current !== null) window.clearTimeout(timer.current);
    };
  }, []);

  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      if (timer.current !== null) window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => setCopied(false), 1800);
    } catch {
      /* Presse-papiers indisponible : l'utilisateur peut sélectionner le texte manuellement. */
    }
  }

  return (
    <button
      type="button"
      onClick={() => void copy()}
      className={cx(
        "inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-[11px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500",
        dark
          ? "text-slate-300 hover:bg-white/10 hover:text-white"
          : "text-slate-500 hover:bg-slate-100 hover:text-slate-800",
        className,
      )}
      aria-label={copied ? "Texte copié" : label}
    >
      {copied ? (
        <Check className="h-3.5 w-3.5 text-emerald-500" aria-hidden="true" />
      ) : (
        <Copy className="h-3.5 w-3.5" aria-hidden="true" />
      )}
      {copied ? "Copié !" : label}
    </button>
  );
}

/* ------------------------------ Rendu en ligne ----------------------------- */

const INLINE_PATTERN =
  /(`[^`\n]+`)|(\*\*[^*\n]+\*\*)|(\[[^\]\n]+\]\((https?:\/\/[^\s)]+|\/[^\s)]*)\))|(https?:\/\/[^\s<>()[\]`]+[^\s<>()[\]`.,;:!?])/g;

function renderInline(text: string, keyPrefix: string): ReactNode[] {
  const nodes: ReactNode[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let index = 0;
  // Expression propre à chaque appel : renderInline s'appelle récursivement pour le gras,
  // un lastIndex partagé relancerait la boucle depuis le début (boucle infinie).
  const pattern = new RegExp(INLINE_PATTERN.source, "g");

  while ((match = pattern.exec(text)) !== null) {
    if (match[0].length === 0) {
      pattern.lastIndex += 1;
      continue;
    }
    if (match.index > lastIndex) nodes.push(text.slice(lastIndex, match.index));
    const token = match[0];
    const key = `${keyPrefix}-${index++}`;

    if (token.startsWith("`")) {
      nodes.push(
        <code
          key={key}
          className="rounded-md bg-slate-100 px-1.5 py-0.5 font-mono text-[0.82em] text-slate-800 ring-1 ring-slate-200/80"
        >
          {token.slice(1, -1)}
        </code>,
      );
    } else if (token.startsWith("**")) {
      nodes.push(
        <strong key={key} className="font-semibold text-slate-900">
          {renderInline(token.slice(2, -2), key)}
        </strong>,
      );
    } else if (token.startsWith("[")) {
      const linkMatch = token.match(/^\[([^\]]+)\]\((.+)\)$/);
      if (linkMatch) {
        const href = linkMatch[2];
        const internal = href.startsWith("/");
        nodes.push(
          <a
            key={key}
            href={href}
            target={internal ? undefined : "_blank"}
            rel={internal ? undefined : "noopener noreferrer"}
            className="font-medium text-brand-700 underline underline-offset-2 hover:text-brand-600"
          >
            {linkMatch[1]}
          </a>,
        );
      } else {
        nodes.push(token);
      }
    } else {
      nodes.push(
        <a
          key={key}
          href={token}
          target="_blank"
          rel="noopener noreferrer"
          className="font-medium text-brand-700 underline underline-offset-2 hover:text-brand-600 break-all"
        >
          {token}
        </a>,
      );
    }
    lastIndex = match.index + token.length;
  }
  if (lastIndex < text.length) nodes.push(text.slice(lastIndex));
  return nodes;
}

/* ------------------------------ Blocs Markdown ----------------------------- */

type Block =
  | { type: "code"; content: string }
  | { type: "paragraph"; lines: string[] }
  | { type: "ul"; items: string[] }
  | { type: "ol"; items: string[] }
  | { type: "heading"; content: string };

function parseBlocks(source: string): Block[] {
  const lines = source.replace(/\r\n/g, "\n").split("\n");
  const blocks: Block[] = [];
  let current: Block | null = null;
  let inCode = false;
  let codeLines: string[] = [];

  const flush = () => {
    if (current) {
      blocks.push(current);
      current = null;
    }
  };

  for (const rawLine of lines) {
    const line = rawLine;

    if (/^\s*```/.test(line)) {
      if (inCode) {
        blocks.push({ type: "code", content: codeLines.join("\n").replace(/^\n+|\n+$/g, "") });
        codeLines = [];
        inCode = false;
      } else {
        flush();
        inCode = true;
      }
      continue;
    }
    if (inCode) {
      codeLines.push(line);
      continue;
    }

    if (!line.trim()) {
      flush();
      continue;
    }

    const heading = line.match(/^\s*#{1,6}\s+(.*)$/);
    if (heading) {
      flush();
      blocks.push({ type: "heading", content: heading[1] });
      continue;
    }

    const bullet = line.match(/^\s*[-*•]\s+(.*)$/);
    if (bullet) {
      if (!current || current.type !== "ul") {
        flush();
        current = { type: "ul", items: [] };
      }
      current.items.push(bullet[1]);
      continue;
    }

    const numbered = line.match(/^\s*\d+[.)]\s+(.*)$/);
    if (numbered) {
      if (!current || current.type !== "ol") {
        flush();
        current = { type: "ol", items: [] };
      }
      current.items.push(numbered[1]);
      continue;
    }

    if (!current || current.type !== "paragraph") {
      flush();
      current = { type: "paragraph", lines: [] };
    }
    current.lines.push(line.trim());
  }

  if (inCode) {
    blocks.push({ type: "code", content: codeLines.join("\n").replace(/^\n+|\n+$/g, "") });
  }
  flush();
  return blocks;
}

export default function Markdown({ content }: { content: string }) {
  const blocks = parseBlocks(content);

  return (
    <div className="space-y-2.5 text-sm leading-relaxed text-slate-700">
      {blocks.map((block, blockIndex) => {
        const key = `block-${blockIndex}`;

        if (block.type === "code") {
          return (
            <div
              key={key}
              className="overflow-hidden rounded-xl bg-ink-950 text-slate-100 shadow-[0_12px_28px_-18px_rgba(7,11,23,0.9)] ring-1 ring-white/10"
            >
              <div className="flex items-center justify-between gap-2 border-b border-white/10 px-3 py-1.5">
                <span className="text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400">
                  Texte prêt à copier
                </span>
                <CopyButton text={block.content} dark />
              </div>
              <pre className="max-h-80 overflow-auto whitespace-pre-wrap break-words px-3.5 py-3 font-sans text-[13px] leading-relaxed text-slate-100">
                {block.content}
              </pre>
            </div>
          );
        }

        if (block.type === "heading") {
          return (
            <h4 key={key} className="font-display text-[15px] font-bold text-slate-900">
              {renderInline(block.content, key)}
            </h4>
          );
        }

        if (block.type === "ul") {
          return (
            <ul key={key} className="space-y-1.5">
              {block.items.map((item, itemIndex) => (
                <li key={itemIndex} className="flex gap-2.5">
                  <span
                    aria-hidden="true"
                    className="mt-[7px] h-1.5 w-1.5 shrink-0 rounded-full bg-gradient-to-br from-brand-500 to-fuchsia-500"
                  />
                  <span className="min-w-0 flex-1">{renderInline(item, `${key}-${itemIndex}`)}</span>
                </li>
              ))}
            </ul>
          );
        }

        if (block.type === "ol") {
          return (
            <ol key={key} className="space-y-1.5">
              {block.items.map((item, itemIndex) => (
                <li key={itemIndex} className="flex gap-2.5">
                  <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-brand-50 text-[11px] font-bold text-brand-700 ring-1 ring-brand-100">
                    {itemIndex + 1}
                  </span>
                  <span className="min-w-0 flex-1">{renderInline(item, `${key}-${itemIndex}`)}</span>
                </li>
              ))}
            </ol>
          );
        }

        return (
          <p key={key} className="break-words">
            {renderInline(block.lines.join(" "), key)}
          </p>
        );
      })}
    </div>
  );
}
