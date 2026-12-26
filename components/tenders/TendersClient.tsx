"use client";

import { useCallback, useRef, useState, type FormEvent, type ReactNode } from "react";
import {
  BookOpen,
  Check,
  CircleAlert,
  Database,
  ExternalLink,
  FileSearch,
  FileText,
  Lightbulb,
  ListChecks,
  MapPin,
  Search,
  SearchX,
  Sparkles,
  type LucideIcon,
} from "lucide-react";
import { Field } from "@/components/Field";
import { Alert, Badge, EmptyState, PageHeader, SectionHeading, Skeleton, cx } from "@/components/ui";
import TenderCard from "./TenderCard";
import PdfPreparation from "./PdfPreparation";
import { errorMessage, Spinner } from "./shared";
import { btnPrimary, btnSecondary, btnSmall, cardBase, inputBase } from "@/lib/ui";
import type { TenderSearchResponse } from "@/lib/tenders/types";

type TenderPays = "France" | "Cameroun" | "Afrique" | "Réseaux sociaux";
type TenderQuery = { domaine: string; ville: string; pays: TenderPays };

const EXAMPLES: TenderQuery[] = [
  { domaine: "travaux", ville: "Lyon", pays: "France" },
  { domaine: "informatique", ville: "Douala", pays: "Cameroun" },
  { domaine: "eau", ville: "", pays: "Afrique" },
  { domaine: "appel d'offres", ville: "Cameroun", pays: "Réseaux sociaux" },
];

function SearchResultsSkeleton() {
  return (
    <div className="space-y-4" aria-hidden="true">
      {[0, 1].map((index) => (
        <div key={index} className={cx(cardBase, "p-5 sm:p-6")}>
          <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
            <div className="min-w-0 flex-1">
              <Skeleton className="h-4 w-3/4" />
              <Skeleton className="mt-2.5 h-3 w-1/2" />
            </div>
            <Skeleton className="h-16 w-full shrink-0 rounded-xl sm:w-56" />
          </div>
          <div className="mt-4 flex flex-wrap gap-1.5">
            {["w-20", "w-16", "w-28", "w-24"].map((width) => (
              <Skeleton key={width} className={cx("h-5 rounded-full", width)} />
            ))}
          </div>
          <div className="mt-5 grid gap-4 border-t border-slate-100 pt-4 sm:grid-cols-2">
            {[0, 1, 2, 3].map((cell) => (
              <div key={cell}>
                <Skeleton className="h-2.5 w-20" />
                <Skeleton className="mt-2.5 h-3 w-4/5" />
              </div>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

function Tip({
  icon: Icon,
  title,
  children,
}: {
  icon: LucideIcon;
  title: string;
  children: ReactNode;
}) {
  return (
    <div className="flex items-start gap-2">
      <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-white text-brand-600 ring-1 ring-slate-200">
        <Icon className="h-3.5 w-3.5" aria-hidden="true" />
      </span>
      <p className="min-w-0 text-xs leading-relaxed text-slate-600">
        <span className="font-semibold text-slate-800">{title} — </span>
        {children}
      </p>
    </div>
  );
}

function EmptyResults({
  query,
  onNationwide,
  onEditDomain,
}: {
  query: TenderQuery;
  onNationwide: () => void;
  onEditDomain: () => void;
}) {
  return (
    <div className={cx(cardBase, "overflow-hidden")}>
      <EmptyState
        icon={SearchX}
        title="Aucun avis ne correspond à cette recherche"
        description={
          <>
            Essayez un mot-clé plus simple ou plus large (« travaux » plutôt que « rénovation thermique
            des bâtiments publics »)
            {query.ville ? ", ou élargissez la zone géographique" : ""}. La recherche porte sur les avis
            de marchés publics publiés sur la source sélectionnée.
          </>
        }
      >
        {query.ville ? (
          <button type="button" className={btnSecondary} onClick={onNationwide}>
            Rechercher dans toute la zone
          </button>
        ) : null}
        <button type="button" className={btnSecondary} onClick={onEditDomain}>
          Modifier le domaine
        </button>
      </EmptyState>
    </div>
  );
}

export default function TendersClient() {
  const [domaine, setDomaine] = useState("");
  const [ville, setVille] = useState("");
  const [pays, setPays] = useState<TenderPays>("France");
  const [results, setResults] = useState<TenderSearchResponse | null>(null);
  const [lastQuery, setLastQuery] = useState<TenderQuery | null>(null);
  const [hasSearched, setHasSearched] = useState(false);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [validationError, setValidationError] = useState("");
  const [error, setError] = useState("");
  const [moreError, setMoreError] = useState("");

  const domaineRef = useRef<HTMLInputElement | null>(null);
  const requestRef = useRef(0);

  const runSearch = useCallback(async (domaineValue: string, villeValue: string, paysValue: TenderPays = pays) => {
    const domaineClean = domaineValue.trim();
    const villeClean = villeValue.trim();

    if (domaineClean.length < 2) {
      requestRef.current += 1;
      setLoading(false);
      setValidationError(
        "Indiquez un domaine d'au moins 2 caractères (ex. « travaux ») pour lancer la recherche.",
      );
      setResults(null);
      setError("");
      setHasSearched(false);
      domaineRef.current?.focus();
      return;
    }

    setValidationError("");
    setError("");
    setMoreError("");
    setLoading(true);
    setLoadingMore(false);
    setHasSearched(true);

    const requestId = requestRef.current + 1;
    requestRef.current = requestId;

    try {
      const params = new URLSearchParams({ domaine: domaineClean, page: "1", pays: paysValue });
      if (villeClean) params.set("ville", villeClean);

      const res = await fetch("/api/tenders/search?" + params.toString(), { cache: "no-store" });
      const data: unknown = await res.json().catch(() => null);
      if (!res.ok) {
        throw new Error(
          errorMessage(data, "La recherche a échoué. Réessayez dans un instant."),
        );
      }
      if (requestId !== requestRef.current) return;

      const parsed = data as TenderSearchResponse;
      setResults({
        ...parsed,
        items: Array.isArray(parsed.items) ? parsed.items : [],
      });
      setLastQuery({ domaine: domaineClean, ville: villeClean, pays: paysValue });
    } catch (err) {
      if (requestId !== requestRef.current) return;
      setError(err instanceof Error ? err.message : "La recherche a échoué. Réessayez.");
      setResults(null);
      setLastQuery({ domaine: domaineClean, ville: villeClean, pays: paysValue });
    } finally {
      if (requestId === requestRef.current) setLoading(false);
    }
  }, [pays]);

  const loadMore = useCallback(async () => {
    if (!results || loadingMore) return;
    const query = lastQuery ?? {
      domaine: results.query.domaine,
      ville: results.query.ville,
      pays: results.query.pays,
    };
    setLoadingMore(true);
    setMoreError("");
    const generation = requestRef.current;

    try {
      const params = new URLSearchParams({
        domaine: query.domaine,
        page: String(results.page + 1),
        pays: query.pays,
      });
      if (query.ville) params.set("ville", query.ville);

      const res = await fetch("/api/tenders/search?" + params.toString(), { cache: "no-store" });
      const data: unknown = await res.json().catch(() => null);
      if (generation !== requestRef.current) return;
      if (!res.ok) {
        throw new Error(
          errorMessage(data, "Impossible de charger les résultats suivants. Réessayez."),
        );
      }

      const parsed = data as TenderSearchResponse;
      setResults((prev) => {
        if (!prev) return prev;
        const known = new Set(prev.items.map((item) => item.id));
        const added = (Array.isArray(parsed.items) ? parsed.items : []).filter(
          (item) => !known.has(item.id),
        );
        return {
          ...prev,
          items: [...prev.items, ...added],
          total: parsed.total,
          page: parsed.page > prev.page ? parsed.page : prev.page + 1,
          limit: parsed.limit,
          warning: parsed.warning ?? prev.warning,
        };
      });
    } catch (err) {
      setMoreError(
        err instanceof Error ? err.message : "Impossible de charger les résultats suivants.",
      );
    } finally {
      setLoadingMore(false);
    }
  }, [lastQuery, loadingMore, results]);

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void runSearch(domaine, ville, pays);
  }

  function useExample(example: TenderQuery) {
    setDomaine(example.domaine);
    setVille(example.ville);
    setPays(example.pays);
    setValidationError("");
    void runSearch(example.domaine, example.ville, example.pays);
  }

  function retry() {
    const query = lastQuery ?? { domaine, ville, pays };
    setDomaine(query.domaine);
    setVille(query.ville);
    setPays(query.pays);
    void runSearch(query.domaine, query.ville, query.pays);
  }

  const total = results?.total ?? 0;
  const itemCount = results?.items.length ?? 0;
  const resultsWarning = results?.warning ?? null;

  return (
    <div className="space-y-6 print:space-y-0">
      <PageHeader
        icon={FileSearch}
        eyebrow="Marchés publics"
        title={"Appels d'offres — en mode beta"}
        description="Recherchez des avis en France sur BOAMP, des appels d'offres publics et privés au Cameroun et en Afrique sur J360, ou des publications publiques Facebook/LinkedIn. Les informations affichées proviennent uniquement de la source : ce qui n'y figure pas s'affiche « Non trouvé », sans aucune invention."
        actions={
          <Badge tone="sky" icon={Database}>
            Sources : BOAMP · J360 · Réseaux publics
          </Badge>
        }
        className="print:hidden"
      />

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_25rem] xl:items-start 2xl:grid-cols-[minmax(0,1fr)_27rem] print:block">
        {/* Colonne principale : recherche + résultats */}
        <div className="min-w-0 space-y-6 print:space-y-0">
          {/* Recherche */}
          <section
            className={cx(cardBase, "@container animate-fade-up p-5 sm:p-6 print:hidden")}
            aria-labelledby="tenders-search-title"
          >
            <SectionHeading
              icon={Search}
              id="tenders-search-title"
              title="Rechercher un avis"
              description="Indiquez un domaine, puis éventuellement une ville pour cibler le secteur géographique de l'acheteur."
            />

            <form onSubmit={handleSubmit} className="mt-5" noValidate>
              <div className="flex flex-col gap-4 @xl:flex-row @xl:items-start">
                <div className="grid min-w-0 flex-1 gap-4 sm:grid-cols-3">
                  <Field
                    label="Domaine"
                    htmlFor="tender-domaine"
                    required
                    hint="Mots-clés simples : « travaux », « nettoyage », « informatique »…"
                  >
                    <div className="relative">
                      <Search
                        className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
                        aria-hidden="true"
                      />
                      <input
                        ref={domaineRef}
                        id="tender-domaine"
                        type="text"
                        value={domaine}
                        onChange={(event) => {
                          setDomaine(event.target.value);
                          if (validationError) setValidationError("");
                        }}
                        placeholder="Ex. travaux, nettoyage, informatique, restauration"
                        maxLength={120}
                        autoComplete="off"
                        aria-invalid={validationError ? true : undefined}
                        aria-describedby={validationError ? "tender-domaine-error" : undefined}
                        className={cx(inputBase, "pl-9")}
                      />
                    </div>
                  </Field>

                  <Field
                    label="Pays / zone"
                    htmlFor="tender-pays"
                    hint="Choisissez la source géographique."
                  >
                    <select
                      id="tender-pays"
                      value={pays}
                      onChange={(event) => setPays(event.target.value as TenderPays)}
                      className={inputBase}
                    >
                      <option value="France">France — BOAMP</option>
                      <option value="Cameroun">Cameroun — J360</option>
                      <option value="Afrique">Afrique — J360</option>
                      <option value="Réseaux sociaux">Réseaux sociaux — Facebook + LinkedIn</option>
                    </select>
                  </Field>

                  <Field
                    label="Ville"
                    htmlFor="tender-ville"
                    hint="Facultatif — laissez vide pour couvrir toute la zone."
                  >
                    <div className="relative">
                      <MapPin
                        className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
                        aria-hidden="true"
                      />
                      <input
                        id="tender-ville"
                        type="text"
                        value={ville}
                        onChange={(event) => setVille(event.target.value)}
                        placeholder={pays === "France" ? "Ex. Lyon" : pays === "Cameroun" ? "Ex. Douala" : pays === "Réseaux sociaux" ? "Ex. Cameroun, Douala" : "Ex. ville ou pays"}
                        maxLength={120}
                        autoComplete="off"
                        className={cx(inputBase, "pl-9")}
                      />
                    </div>
                  </Field>
                </div>

                <div className="min-w-0 @xl:shrink-0 @xl:pt-[26px]">
                  <button
                    type="submit"
                    className={cx(btnPrimary, "w-full @xl:w-auto")}
                    disabled={loading}
                  >
                    {loading ? (
                      <>
                        <Spinner className="h-4 w-4" />
                        Recherche…
                      </>
                    ) : (
                      <>
                        <Search className="h-4 w-4" aria-hidden="true" />
                        Rechercher
                      </>
                    )}
                  </button>
                </div>
              </div>
            </form>

            {validationError ? (
              <p
                id="tender-domaine-error"
                role="alert"
                className="mt-3 flex items-start gap-2 rounded-xl bg-rose-50 px-3.5 py-2.5 text-sm font-medium text-rose-800 ring-1 ring-rose-200"
              >
                <CircleAlert className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" aria-hidden="true" />
                <span className="min-w-0">{validationError}</span>
              </p>
            ) : null}

            <div className="mt-5 rounded-2xl bg-slate-50/80 p-4 ring-1 ring-inset ring-slate-200/80">
              <p className="text-[10.5px] font-bold uppercase tracking-[0.14em] text-slate-500">
                Conseils d&apos;utilisation
              </p>
              <div className="mt-2.5 grid gap-2.5 @xl:grid-cols-3">
                <Tip icon={Search} title="Mots-clés simples">
                  la recherche porte sur l&apos;objet des avis, pas sur une phrase complète.
                </Tip>
                <Tip icon={MapPin} title="Ville facultative">
                  elle affine le pays ou la zone sélectionnée ; sans ville, la recherche couvre toute
                  la zone choisie.
                </Tip>
                <Tip icon={FileText} title="Budget, pièces, caution">
                  souvent absents de l&apos;avis : importez le PDF du dossier dans « Préparer un
                  dossier ».
                </Tip>
              </div>
              <div className="mt-3.5 flex flex-wrap items-center gap-2 border-t border-slate-200/80 pt-3">
                <span className="text-[10.5px] font-bold uppercase tracking-[0.14em] text-slate-500">
                  Exemples
                </span>
                {EXAMPLES.map((example) => (
                  <button
                    key={example.domaine + example.ville + example.pays}
                    type="button"
                    className={cx(btnSecondary, btnSmall)}
                    onClick={() => useExample(example)}
                    disabled={loading}
                    aria-label={`Rechercher ${example.domaine} — ${example.pays}`}
                  >
                    {example.domaine} · {example.pays}
                  </button>
                ))}
              </div>
            </div>
          </section>

          {/* Résultats */}
          <section
            aria-labelledby="tenders-results-title"
            aria-busy={loading}
            className="print:hidden"
          >
            <h2 id="tenders-results-title" className="sr-only">
              Résultats de la recherche
            </h2>

            {loading ? (
              <>
                <p role="status" className="sr-only">
                  Recherche en cours…
                </p>
                <SearchResultsSkeleton />
              </>
            ) : error ? (
              <Alert
                tone="danger"
                title="La recherche n'a pas abouti"
                action={
                  <button type="button" className={cx(btnSecondary, btnSmall)} onClick={retry}>
                    Réessayer
                  </button>
                }
              >
                <p className="text-[13px]">{error}</p>
              </Alert>
            ) : !hasSearched ? (
              <div className={cx(cardBase, "p-5 sm:p-6")}>
                <SectionHeading
                  icon={BookOpen}
                  title="Comment fonctionne la recherche"
                  description="La recherche interroge BOAMP pour la France, J360 pour le Cameroun ou l'Afrique, et des publications publiques Facebook/LinkedIn pour les réseaux sociaux. Les avis institutionnels et les publications sociales sont distingués."
                />
                <div className="mt-4 grid gap-3 sm:grid-cols-2">
                  <div className="rounded-xl bg-gradient-to-br from-brand-50 to-white p-4 ring-1 ring-inset ring-brand-100">
                    <p className="flex items-center gap-2 text-[13px] font-bold text-brand-900">
                      <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-white text-brand-600 ring-1 ring-brand-100">
                        <Database className="h-4 w-4" aria-hidden="true" />
                      </span>
                      Ce que les sources fournissent
                    </p>
                    <ul className="mt-2.5 space-y-1.5">
                      {[
                        "L'objet du marché",
                        "L'organisme acheteur",
                        "La date et l'heure limites de réponse",
                        "Le lien vers l'avis original",
                      ].map((item) => (
                        <li key={item} className="flex items-start gap-2 text-xs leading-relaxed text-brand-900/80">
                          <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-brand-500" aria-hidden="true" />
                          {item}
                        </li>
                      ))}
                    </ul>
                  </div>
                  <div className="rounded-xl bg-gradient-to-br from-amber-50 to-white p-4 ring-1 ring-inset ring-amber-200">
                    <p className="flex items-center gap-2 text-[13px] font-bold text-amber-900">
                      <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-white text-amber-600 ring-1 ring-amber-200">
                        <FileText className="h-4 w-4" aria-hidden="true" />
                      </span>
                      Souvent seulement dans le DCE
                    </p>
                    <ul className="mt-2.5 space-y-1.5">
                      {[
                        "Le budget ou montant estimé",
                        "Les pièces demandées",
                        "La caution ou garantie exigée",
                        "Le prix du dossier",
                      ].map((item) => (
                        <li key={item} className="flex items-start gap-2 text-xs leading-relaxed text-amber-900/80">
                          <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-500" aria-hidden="true" />
                          {item}
                        </li>
                      ))}
                    </ul>
                  </div>
                </div>
                <p className="mt-4 flex items-start gap-2 text-xs leading-relaxed text-slate-500">
                  <Sparkles className="mt-0.5 h-3.5 w-3.5 shrink-0 text-brand-400" aria-hidden="true" />
                  <span>
                    Dans ce cas, la valeur affichée est « Non trouvé » — elle n&apos;est jamais devinée.
                    Importez le PDF du dossier de consultation dans la section « Préparer un dossier »
                    pour extraire ces éléments du document.
                  </span>
                </p>
              </div>
            ) : results ? (
              <div className="space-y-4">
                {/* Bandeau de synthèse */}
                <div className={cx(cardBase, "@container p-4 sm:px-5")}>
                  <div className="flex flex-col gap-3 @lg:flex-row @lg:items-center @lg:justify-between">
                    <div className="flex min-w-0 items-center gap-3">
                      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-brand-600 via-violet-600 to-fuchsia-500 text-white shadow-[0_10px_22px_-12px_rgba(99,102,241,0.9)]">
                        <ListChecks className="h-5 w-5" aria-hidden="true" />
                      </span>
                      <p aria-live="polite" className="min-w-0 text-sm leading-snug text-slate-600">
                        <span className="font-display text-xl font-bold tabular-nums text-slate-900">
                          {total.toLocaleString("fr-FR")}
                        </span>{" "}
                        avis trouvé{total > 1 ? "s" : ""}
                        <span className="text-slate-400"> — page {results.page}</span>
                        {itemCount > 0 ? (
                          <span className="text-slate-500">
                            {" "}
                            · {itemCount} affiché{itemCount > 1 ? "s" : ""}
                          </span>
                        ) : null}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Badge tone="brand" className="max-w-full">
                        <span className="min-w-0 truncate">Domaine · {results.query.domaine}</span>
                      </Badge>
                      <Badge tone="slate" className="max-w-full">
                        <span className="min-w-0 truncate">
                          Zone · {results.query.ville ? results.query.ville : results.query.pays}
                        </span>
                      </Badge>
                      {results.sourceUrl ? (
                        <a
                          href={results.sourceUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className={cx(btnSecondary, btnSmall)}
                        >
                          <ExternalLink className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                          {results.source === "J360"
                            ? "Ouvrir J360"
                            : results.source === "WORLD_BANK"
                              ? "Ouvrir la Banque mondiale"
                              : results.source === "SOCIAL"
                                ? "Ouvrir Facebook"
                                : "Ouvrir BOAMP"}
                          <span className="sr-only"> (nouvelle fenêtre)</span>
                        </a>
                      ) : null}
                    </div>
                  </div>
                </div>

                {resultsWarning ? (
                  <Alert tone="warning" title="À savoir">
                    <p className="text-xs leading-relaxed">{resultsWarning}</p>
                  </Alert>
                ) : null}

                {itemCount === 0 ? (
                  <EmptyResults
                    query={{
                      domaine: results.query.domaine,
                      ville: results.query.ville,
                      pays: results.query.pays,
                    }}
                    onNationwide={() => {
                      setVille("");
                      void runSearch(results.query.domaine, "", results.query.pays);
                    }}
                    onEditDomain={() => {
                      domaineRef.current?.focus();
                      domaineRef.current?.select();
                    }}
                  />
                ) : (
                  <>
                    <div className="space-y-4">
                      {results.items.map((notice) => (
                        <TenderCard key={notice.id} notice={notice} />
                      ))}
                    </div>

                    {results.source === "J360" && total > itemCount ? (
                      <div className="rounded-2xl bg-white/70 px-4 py-4 text-center ring-1 ring-inset ring-slate-200/80">
                        <p className="text-xs leading-relaxed text-slate-600">
                          J360 affiche les <strong>{itemCount}</strong> avis les plus pertinents sur{" "}
                          <strong>{total.toLocaleString("fr-FR")}</strong> trouvés (version publique sans
                          abonnement). Affinez le domaine ou la ville pour cibler d&apos;autres avis, ou
                          ouvrez J360 pour consulter la liste complète.
                        </p>
                      </div>
                    ) : itemCount < total && results.source !== "J360" ? (
                      <div className="flex flex-col items-center gap-2.5 rounded-2xl bg-white/70 px-4 py-4 ring-1 ring-inset ring-slate-200/80">
                        {moreError ? (
                          <p role="alert" className="text-sm font-medium text-rose-700">
                            {moreError}
                          </p>
                        ) : null}
                        <button
                          type="button"
                          className={btnSecondary}
                          onClick={() => void loadMore()}
                          disabled={loadingMore}
                        >
                          {loadingMore ? (
                            <>
                              <Spinner className="h-4 w-4" />
                              Chargement…
                            </>
                          ) : (
                            "Afficher plus de résultats"
                          )}
                        </button>
                        <p className="text-xs text-slate-500">
                          {itemCount} avis affiché{itemCount > 1 ? "s" : ""} sur{" "}
                          {total.toLocaleString("fr-FR")}
                        </p>
                      </div>
                    ) : (
                      <p className="text-center text-xs text-slate-500">
                        Tous les avis de cette recherche sont affichés.
                      </p>
                    )}
                  </>
                )}
              </div>
            ) : null}
          </section>

          <p className="rounded-xl border border-dashed border-slate-200 px-4 py-3 text-xs leading-relaxed text-slate-500 print:hidden">
            Résultats issus de BOAMP, de J360 ou des publications publiques Facebook/LinkedIn, selon la zone choisie. Les champs absents de l&apos;avis ou du dossier
            sont affichés « Non trouvé » : vérifiez toujours les pièces officielles avant de répondre.
          </p>
        </div>

        {/* Colonne de droite (PC) : préparation du dossier */}
        <aside
          aria-label="Préparation du dossier"
          className="min-w-0 xl:sticky xl:top-6 xl:-mr-2 xl:max-h-[calc(100dvh-3rem)] xl:overflow-y-auto xl:pr-2 print:static print:mr-0 print:max-h-none print:overflow-visible print:pr-0"
        >
          <div className="space-y-4 print:space-y-0">
            <PdfPreparation />

            <div className={cx(cardBase, "p-5 print:hidden")}>
              <p className="flex items-center gap-2 font-display text-sm font-bold tracking-tight text-slate-900">
                <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-amber-50 text-amber-600 ring-1 ring-amber-100">
                  <Lightbulb className="h-4 w-4" aria-hidden="true" />
                </span>
                Bon à savoir
              </p>
              <ul className="mt-3 space-y-2 text-xs leading-relaxed text-slate-600">
                <li className="flex items-start gap-2">
                  <span className="mt-1.5 h-1 w-1 shrink-0 rounded-full bg-brand-400" aria-hidden="true" />
                  Le dossier de consultation (DCE) se télécharge le plus souvent depuis l&apos;avis
                  original, chez l&apos;acheteur.
                </li>
                <li className="flex items-start gap-2">
                  <span className="mt-1.5 h-1 w-1 shrink-0 rounded-full bg-brand-400" aria-hidden="true" />
                  Un champ absent de l&apos;avis comme du PDF reste « Non trouvé » : rien n&apos;est
                  inventé.
                </li>
                <li className="flex items-start gap-2">
                  <span className="mt-1.5 h-1 w-1 shrink-0 rounded-full bg-brand-400" aria-hidden="true" />
                  Le règlement de consultation fait foi : relisez-le avant de déposer votre offre.
                </li>
              </ul>
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
}
