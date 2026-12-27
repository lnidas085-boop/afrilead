"use client";

import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { Check, MapPin, X } from "lucide-react";
import { cx } from "@/components/ui";
import { inputBase } from "@/lib/ui";
import { normalizeTenderSearch } from "@/lib/tenders/options";

/**
 * Liste déroulante avec recherche pour choisir une ville / zone dans une liste
 * prédéfinie. La valeur saisie sert uniquement à filtrer : la ville envoyée à la
 * recherche est toujours une option de la liste (ou vide = toute la zone).
 */
export default function CityCombobox({
  id,
  value,
  onChange,
  options,
  placeholder = "Rechercher une ville…",
  ariaDescribedBy,
}: {
  id: string;
  value: string;
  onChange: (next: string) => void;
  options: string[];
  placeholder?: string;
  ariaDescribedBy?: string;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [highlighted, setHighlighted] = useState(0);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const listboxId = useId();

  const filtered = useMemo(() => {
    const term = normalizeTenderSearch(query);
    if (!term) return options;
    return options.filter((option) => normalizeTenderSearch(option).includes(term));
  }, [options, query]);

  useEffect(() => {
    setHighlighted(0);
  }, [query, open]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: MouseEvent | TouchEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpen(false);
        setQuery("");
      }
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("touchstart", onPointerDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("touchstart", onPointerDown);
    };
  }, [open]);

  function openList() {
    setOpen(true);
    setQuery("");
    requestAnimationFrame(() => inputRef.current?.focus());
  }

  function select(option: string) {
    onChange(option);
    setOpen(false);
    setQuery("");
    inputRef.current?.blur();
  }

  function clear() {
    onChange("");
    setQuery("");
  }

  function handleKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      if (!open) {
        openList();
        return;
      }
      setHighlighted((prev) => (filtered.length === 0 ? 0 : (prev + 1) % filtered.length));
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setHighlighted((prev) => (filtered.length === 0 ? 0 : (prev - 1 + filtered.length) % filtered.length));
    } else if (event.key === "Enter") {
      if (open && filtered[highlighted]) {
        event.preventDefault();
        select(filtered[highlighted]);
      }
    } else if (event.key === "Escape") {
      if (open) {
        event.preventDefault();
        setOpen(false);
        setQuery("");
      }
    }
  }

  return (
    <div ref={containerRef} className="relative">
      <MapPin
        className="pointer-events-none absolute left-3 top-1/2 z-10 h-4 w-4 -translate-y-1/2 text-slate-400"
        aria-hidden="true"
      />
      <input
        ref={inputRef}
        id={id}
        type="text"
        role="combobox"
        aria-expanded={open}
        aria-controls={listboxId}
        aria-autocomplete="list"
        aria-activedescendant={
          open && filtered[highlighted] ? `${listboxId}-opt-${highlighted}` : undefined
        }
        aria-describedby={ariaDescribedBy}
        value={open ? query : value}
        placeholder={placeholder}
        autoComplete="off"
        onFocus={openList}
        onClick={() => {
          if (!open) openList();
        }}
        onChange={(event) => {
          if (!open) setOpen(true);
          setQuery(event.target.value);
        }}
        onKeyDown={handleKeyDown}
        className={cx(inputBase, "pl-9", value && !open ? "pr-9" : undefined)}
      />
      {value && !open ? (
        <button
          type="button"
          onClick={clear}
          aria-label="Effacer la ville"
          className="absolute right-2.5 top-1/2 flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded-md text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700"
        >
          <X className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      ) : null}

      {open ? (
        <ul
          id={listboxId}
          role="listbox"
          className="absolute left-0 right-0 top-[calc(100%+6px)] z-30 max-h-64 overflow-y-auto rounded-xl border border-slate-200 bg-white py-1 shadow-[0_18px_40px_-18px_rgba(15,23,42,0.35)]"
        >
          {filtered.length === 0 ? (
            <li className="px-3 py-2 text-xs text-slate-500">Aucune ville ne correspond à la recherche.</li>
          ) : (
            filtered.map((option, index) => {
              const active = index === highlighted;
              const selected = option === value;
              return (
                <li
                  key={option}
                  id={`${listboxId}-opt-${index}`}
                  role="option"
                  aria-selected={selected}
                  onMouseDown={(event) => {
                    event.preventDefault();
                    select(option);
                  }}
                  onMouseEnter={() => setHighlighted(index)}
                  className={cx(
                    "flex cursor-pointer items-center justify-between gap-2 px-3 py-1.5 text-[13px]",
                    active ? "bg-brand-50 text-brand-900" : "text-slate-700",
                    selected ? "font-semibold" : "font-medium",
                  )}
                >
                  <span className="min-w-0 truncate">{option}</span>
                  {selected ? <Check className="h-3.5 w-3.5 shrink-0 text-brand-600" aria-hidden="true" /> : null}
                </li>
              );
            })
          )}
        </ul>
      ) : null}
    </div>
  );
}
