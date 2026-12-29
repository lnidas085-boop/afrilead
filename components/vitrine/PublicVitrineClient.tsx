"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  Clock,
  Globe,
  MapPin,
  MessageCircle,
  Phone,
  Mail,
  Send,
  Sparkles,
  X,
} from "lucide-react";
import { Alert, cx } from "@/components/ui";
import { btnPrimary, btnSecondary, inputBase, labelBase, textareaBase } from "@/lib/ui";
import type { PublicChatSource, PublicVitrine } from "@/lib/vitrine/types";

type ChatEntry = {
  role: "user" | "assistant";
  content: string;
  sources?: PublicChatSource[];
};

function normalizeWhatsApp(value: string): string {
  return value.replace(/\D/g, "");
}

export default function PublicVitrineClient({ vitrine }: { vitrine: PublicVitrine }) {
  const { company, settings, services } = vitrine;
  const companyName = company.name || "Notre entreprise";
  const whatsappDigits = normalizeWhatsApp(settings.whatsapp || company.phone);
  const whatsappUrl = whatsappDigits
    ? `https://wa.me/${whatsappDigits}?text=${encodeURIComponent(`Bonjour ${companyName}, je vous contacte depuis votre vitrine.`)}`
    : "";

  const [chatOpen, setChatOpen] = useState(false);
  const [messages, setMessages] = useState<ChatEntry[]>([]);
  const [question, setQuestion] = useState("");
  const [chatPending, setChatPending] = useState(false);
  const [chatError, setChatError] = useState<string | null>(null);
  const [sessionId, setSessionId] = useState("");

  const [requestForm, setRequestForm] = useState({ name: "", email: "", phone: "", message: "" });
  const [requestPending, setRequestPending] = useState(false);
  const [requestError, setRequestError] = useState<string | null>(null);
  const [requestSent, setRequestSent] = useState(false);
  const formRef = useRef<HTMLDivElement | null>(null);
  const chatEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    let id = "";
    try {
      const stored = window.localStorage.getItem("afrilead_vitrine_session");
      if (stored && /^[A-Za-z0-9_-]{8,80}$/.test(stored)) id = stored;
      else {
        id = `s${Math.random().toString(36).slice(2)}${Date.now().toString(36)}`;
        window.localStorage.setItem("afrilead_vitrine_session", id);
      }
    } catch {
      id = `s${Math.random().toString(36).slice(2)}${Date.now().toString(36)}`;
    }
    setSessionId(id);
    void fetch(`/api/public/vitrine/${vitrine.slug}/event`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ type: "view" }),
    }).catch(() => undefined);
  }, [vitrine.slug]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, chatPending, chatOpen]);

  const initials = useMemo(() => {
    const words = companyName.trim().split(/\s+/).filter(Boolean).slice(0, 2);
    return words.map((word) => word[0]?.toUpperCase() ?? "").join("") || "AE";
  }, [companyName]);

  const sendQuestion = async (event: React.FormEvent) => {
    event.preventDefault();
    const text = question.trim();
    if (!text || chatPending || !sessionId) return;
    setQuestion("");
    setChatError(null);
    setMessages((prev) => [...prev, { role: "user", content: text }]);
    setChatPending(true);
    try {
      const response = await fetch(`/api/public/vitrine/${vitrine.slug}/chat`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ question: text, sessionId }),
      });
      const payload = (await response.json().catch(() => null)) as
        | { answer?: string; sources?: PublicChatSource[]; error?: string; suggestion?: string | null }
        | null;
      if (!response.ok || !payload?.answer) {
        setChatError(payload?.error ?? "L'assistant est momentanément indisponible. Vous pouvez laisser un message.");
        if (response.status === 429 || response.status === 503) {
          setMessages((prev) => [
            ...prev,
            {
              role: "assistant",
              content:
                payload?.error ??
                "Je ne peux pas répondre pour le moment. Laissez un message à l'entreprise ci-dessous.",
            },
          ]);
        }
        return;
      }
      setMessages((prev) => [
        ...prev,
        { role: "assistant", content: payload.answer!, sources: payload.sources ?? [] },
      ]);
      if (payload.suggestion === "request") {
        // Invite le visiteur à ouvrir le formulaire de demande.
        setMessages((prev) => prev);
      }
    } catch {
      setChatError("Connexion impossible. Réessayez ou contactez directement l'entreprise.");
    } finally {
      setChatPending(false);
    }
  };

  const submitRequest = async (event: React.FormEvent) => {
    event.preventDefault();
    setRequestError(null);
    if (requestForm.message.trim().length < 5) {
      setRequestError("Décrivez votre demande en quelques mots.");
      return;
    }
    if (!requestForm.name.trim() && !requestForm.email.trim() && !requestForm.phone.trim()) {
      setRequestError("Indiquez au moins un moyen de vous recontacter.");
      return;
    }
    setRequestPending(true);
    try {
      const response = await fetch(`/api/public/vitrine/${vitrine.slug}/request`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(requestForm),
      });
      const payload = (await response.json().catch(() => null)) as { ok?: boolean; error?: string } | null;
      if (!response.ok || !payload?.ok) {
        setRequestError(payload?.error ?? "Envoi impossible. Réessayez.");
        return;
      }
      setRequestSent(true);
      setRequestForm({ name: "", email: "", phone: "", message: "" });
    } catch {
      setRequestError("Connexion impossible. Réessayez.");
    } finally {
      setRequestPending(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[60] overflow-y-auto bg-slate-50 text-slate-900">
      {/* En-tête */}
      <header className="sticky top-0 z-20 border-b border-slate-200/70 bg-white/85 backdrop-blur-xl">
        <div className="mx-auto flex max-w-5xl items-center justify-between gap-4 px-4 py-3 sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-600 via-violet-600 to-fuchsia-500 text-sm font-bold text-white">
              {initials}
            </span>
            <div className="min-w-0">
              <p className="truncate font-display text-sm font-bold tracking-tight text-slate-900 sm:text-base">
                {companyName}
              </p>
              {company.activity ? (
                <p className="truncate text-[11px] text-slate-500">{company.activity}</p>
              ) : null}
            </div>
          </div>
          <a
            href="#contact"
            className={cx(btnPrimary, "hidden rounded-lg px-3 py-2 text-xs sm:inline-flex")}
            onClick={() => {
              if (whatsappUrl) {
                void fetch(`/api/public/vitrine/${vitrine.slug}/event`, {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({ type: "whatsapp_click" }),
                }).catch(() => undefined);
              }
            }}
          >
            <MessageCircle className="h-3.5 w-3.5" />
            Nous contacter
          </a>
        </div>
      </header>

      <main className="mx-auto max-w-5xl space-y-10 px-4 py-8 sm:px-6 sm:py-12">
        {/* Héros */}
        <section className="relative overflow-hidden rounded-3xl bg-ink-950 p-6 text-white shadow-lift sm:p-10">
          <div aria-hidden="true" className="pointer-events-none absolute -right-20 -top-24 h-72 w-72 rounded-full bg-violet-600/30 blur-3xl" />
          <div aria-hidden="true" className="pointer-events-none absolute -left-24 bottom-0 h-64 w-64 rounded-full bg-brand-600/30 blur-3xl" />
          <div className="relative max-w-2xl">
            <p className="inline-flex items-center gap-2 rounded-full border border-white/10 bg-white/[0.06] px-3 py-1 text-[11px] font-semibold uppercase tracking-[0.14em] text-brand-200">
              <Sparkles className="h-3 w-3" /> Vitrine officielle
            </p>
            <h1 className="mt-4 font-display text-3xl font-extrabold leading-tight tracking-tight sm:text-4xl">
              {companyName}
            </h1>
            <p className="mt-3 text-base leading-relaxed text-slate-300 sm:text-lg">
              {settings.headline || company.activity || "Découvrez nos services et contactez-nous facilement."}
            </p>
            <div className="mt-6 flex flex-wrap gap-3">
              {whatsappUrl ? (
                <a
                  href={whatsappUrl}
                  target="_blank"
                  rel="noreferrer"
                  onClick={() => {
                    void fetch(`/api/public/vitrine/${vitrine.slug}/event`, {
                      method: "POST",
                      headers: { "Content-Type": "application/json" },
                      body: JSON.stringify({ type: "whatsapp_click" }),
                    }).catch(() => undefined);
                  }}
                  className={cx(btnPrimary, "bg-gradient-to-br from-emerald-500 to-teal-600 shadow-none hover:from-emerald-400 hover:to-teal-500")}
                >
                  <MessageCircle className="h-4 w-4" />
                  Écrire sur WhatsApp
                </a>
              ) : null}
              <a href="#services" className={cx(btnSecondary, "bg-white/10 text-white ring-white/15 hover:bg-white/15 hover:text-white")}>
                Voir nos services
              </a>
            </div>
          </div>
        </section>

        {/* Présentation */}
        {(settings.description || company.offer || company.valueProps) ? (
          <section className="grid gap-4 sm:grid-cols-3">
            <div className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200 sm:col-span-2">
              <h2 className="font-display text-xl font-bold tracking-tight text-slate-900">Notre entreprise</h2>
              <p className="mt-3 whitespace-pre-wrap text-sm leading-relaxed text-slate-600">
                {settings.description || company.valueProps || company.offer}
              </p>
            </div>
            <div className="space-y-3">
              {settings.hours ? (
                <div className="flex items-start gap-3 rounded-2xl bg-white p-4 text-sm shadow-sm ring-1 ring-slate-200">
                  <Clock className="mt-0.5 h-4 w-4 shrink-0 text-indigo-600" />
                  <div>
                    <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">Horaires</p>
                    <p className="mt-0.5 text-slate-700">{settings.hours}</p>
                  </div>
                </div>
              ) : null}
              {company.zone ? (
                <div className="flex items-start gap-3 rounded-2xl bg-white p-4 text-sm shadow-sm ring-1 ring-slate-200">
                  <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-indigo-600" />
                  <div>
                    <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">Zone</p>
                    <p className="mt-0.5 text-slate-700">{company.zone}</p>
                  </div>
                </div>
              ) : null}
              {company.website ? (
                <a
                  href={/^https?:\/\//i.test(company.website) ? company.website : `https://${company.website}`}
                  target="_blank"
                  rel="noreferrer"
                  className="flex items-start gap-3 rounded-2xl bg-white p-4 text-sm shadow-sm ring-1 ring-slate-200 transition hover:ring-indigo-300"
                >
                  <Globe className="mt-0.5 h-4 w-4 shrink-0 text-indigo-600" />
                  <div className="min-w-0">
                    <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">Site web</p>
                    <p className="mt-0.5 truncate text-slate-700">{company.website.replace(/^https?:\/\//, "")}</p>
                  </div>
                </a>
              ) : null}
            </div>
          </section>
        ) : null}

        {/* Services */}
        <section id="services" className="scroll-mt-20">
          <div className="flex items-end justify-between gap-4">
            <div>
              <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-indigo-600">Nos prestations</p>
              <h2 className="mt-1 font-display text-2xl font-bold tracking-tight text-slate-900">Nos services</h2>
            </div>
          </div>
          {services.length === 0 ? (
            <p className="mt-4 rounded-2xl bg-white p-6 text-sm text-slate-500 ring-1 ring-slate-200">
              Les services de {companyName} seront bientôt présentés ici. Contactez-nous pour connaître notre offre.
            </p>
          ) : (
            <div className="mt-4 grid gap-4 sm:grid-cols-2">
              {services.map((service) => (
                <article key={service.id} className="flex flex-col overflow-hidden rounded-2xl bg-white shadow-sm ring-1 ring-slate-200">
                  {service.imageUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={service.imageUrl} alt="" className="h-40 w-full object-cover" />
                  ) : null}
                  <div className="flex flex-1 flex-col p-5">
                    <h3 className="font-semibold text-slate-900">{service.name}</h3>
                    {service.description ? (
                      <p className="mt-2 whitespace-pre-wrap text-sm leading-relaxed text-slate-600">{service.description}</p>
                    ) : null}
                    <div className="mt-4 flex flex-wrap gap-2 text-xs font-semibold">
                      {service.price ? (
                        <span className="rounded-full bg-indigo-50 px-2.5 py-1 text-indigo-700 ring-1 ring-indigo-100">{service.price}</span>
                      ) : null}
                      {service.duration ? (
                        <span className="rounded-full bg-slate-50 px-2.5 py-1 text-slate-600 ring-1 ring-slate-200">{service.duration}</span>
                      ) : null}
                    </div>
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>

        {/* Contact & demande */}
        <section id="contact" className="scroll-mt-20 grid gap-5 lg:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)]">
          <div className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200 sm:p-6">
            <h2 className="font-display text-xl font-bold tracking-tight text-slate-900">Nous contacter</h2>
            <p className="mt-2 text-sm leading-relaxed text-slate-600">
              Une question, un besoin ou une demande de devis ? Écrivez-nous directement.
            </p>
            <div className="mt-5 space-y-3 text-sm">
              {whatsappUrl ? (
                <a
                  href={whatsappUrl}
                  target="_blank"
                  rel="noreferrer"
                  onClick={() => {
                    void fetch(`/api/public/vitrine/${vitrine.slug}/event`, {
                      method: "POST",
                      headers: { "Content-Type": "application/json" },
                      body: JSON.stringify({ type: "whatsapp_click" }),
                    }).catch(() => undefined);
                  }}
                  className="flex items-center gap-3 rounded-xl bg-emerald-50 px-4 py-3 font-semibold text-emerald-800 ring-1 ring-emerald-200 transition hover:bg-emerald-100"
                >
                  <MessageCircle className="h-4 w-4" /> WhatsApp
                </a>
              ) : null}
              {company.phone ? (
                <a href={`tel:${company.phone}`} className="flex items-center gap-3 rounded-xl bg-slate-50 px-4 py-3 text-slate-700 ring-1 ring-slate-200 transition hover:bg-slate-100">
                  <Phone className="h-4 w-4 text-indigo-600" /> {company.phone}
                </a>
              ) : null}
              {company.email ? (
                <a href={`mailto:${company.email}`} className="flex items-center gap-3 rounded-xl bg-slate-50 px-4 py-3 text-slate-700 ring-1 ring-slate-200 transition hover:bg-slate-100">
                  <Mail className="h-4 w-4 text-indigo-600" /> {company.email}
                </a>
              ) : null}
            </div>
          </div>

          <div ref={formRef} className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200 sm:p-6">
            <h2 className="font-display text-xl font-bold tracking-tight text-slate-900">Laisser une demande</h2>
            <p className="mt-2 text-sm text-slate-600">
              Décrivez votre besoin : {companyName} vous recontacte rapidement.
            </p>
            {requestSent ? (
              <div className="mt-4">
                <Alert tone="success" title="Demande envoyée">
                  Merci ! Votre message a bien été transmis à {companyName}. L&apos;entreprise vous recontactera.
                </Alert>
                <button type="button" className={cx(btnSecondary, "mt-3")} onClick={() => setRequestSent(false)}>
                  Envoyer une autre demande
                </button>
              </div>
            ) : (
              <form className="mt-4 space-y-3" onSubmit={(event) => void submitRequest(event)}>
                {requestError ? <Alert tone="danger">{requestError}</Alert> : null}
                <div className="grid gap-3 sm:grid-cols-2">
                  <label className="block">
                    <span className={labelBase}>Nom</span>
                    <input
                      className={inputBase}
                      value={requestForm.name}
                      onChange={(event) => setRequestForm({ ...requestForm, name: event.target.value })}
                      placeholder="Votre nom"
                      maxLength={120}
                    />
                  </label>
                  <label className="block">
                    <span className={labelBase}>Téléphone</span>
                    <input
                      className={inputBase}
                      value={requestForm.phone}
                      onChange={(event) => setRequestForm({ ...requestForm, phone: event.target.value })}
                      placeholder="+237…"
                      maxLength={50}
                    />
                  </label>
                  <label className="block sm:col-span-2">
                    <span className={labelBase}>Email</span>
                    <input
                      className={inputBase}
                      type="email"
                      value={requestForm.email}
                      onChange={(event) => setRequestForm({ ...requestForm, email: event.target.value })}
                      placeholder="vous@exemple.com"
                      maxLength={254}
                    />
                  </label>
                  <label className="block sm:col-span-2">
                    <span className={labelBase}>Votre demande</span>
                    <textarea
                      className={textareaBase}
                      rows={4}
                      value={requestForm.message}
                      onChange={(event) => setRequestForm({ ...requestForm, message: event.target.value })}
                      placeholder="Décrivez votre besoin…"
                      maxLength={2500}
                    />
                  </label>
                </div>
                <button type="submit" className={btnPrimary} disabled={requestPending}>
                  {requestPending ? "Envoi…" : "Envoyer ma demande"}
                  <Send className="h-4 w-4" />
                </button>
              </form>
            )}
          </div>
        </section>

        <footer className="flex flex-col items-center gap-1 border-t border-slate-200 pb-16 pt-6 text-center text-xs text-slate-400">
          <p>{companyName} — Vitrine propulsée par AfriLead</p>
        </footer>
      </main>

      {/* Assistant */}
      {vitrine.chatbotReady ? (
        <>
          {chatOpen ? (
            <div className="fixed bottom-4 right-4 z-40 flex h-[min(560px,calc(100vh-2rem))] w-[min(390px,calc(100vw-2rem))] flex-col overflow-hidden rounded-2xl bg-white shadow-2xl ring-1 ring-slate-200">
              <div className="flex items-center justify-between gap-3 bg-ink-950 px-4 py-3 text-white">
                <div className="flex min-w-0 items-center gap-2.5">
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-white/10">
                    <Sparkles className="h-4 w-4 text-brand-200" />
                  </span>
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold">Assistant {companyName}</p>
                    <p className="truncate text-[11px] text-slate-400">Répond à partir de nos documents</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setChatOpen(false)}
                  aria-label="Fermer l'assistant"
                  className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-300 hover:bg-white/10 hover:text-white"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <div className="flex-1 space-y-3 overflow-y-auto bg-slate-50 p-4">
                {messages.length === 0 ? (
                  <div className="rounded-2xl bg-white p-4 text-sm leading-relaxed text-slate-600 ring-1 ring-slate-200">
                    Bonjour 👋 Je suis l&apos;assistant de {companyName}. Posez-moi vos questions sur nos services, nos horaires ou nos conditions.
                  </div>
                ) : null}
                {messages.map((message, index) => (
                  <div key={index} className={cx("flex", message.role === "user" ? "justify-end" : "justify-start")}>
                    <div
                      className={cx(
                        "max-w-[88%] rounded-2xl px-3.5 py-2.5 text-sm leading-relaxed",
                        message.role === "user"
                          ? "bg-ink-950 text-white"
                          : "bg-white text-slate-700 ring-1 ring-slate-200",
                      )}
                    >
                      <p className="whitespace-pre-wrap">{message.content}</p>
                      {message.sources && message.sources.length > 0 ? (
                        <div className="mt-2 flex flex-wrap gap-1">
                          {message.sources.map((source, sourceIndex) => (
                            <span key={sourceIndex} className="rounded-full bg-slate-50 px-2 py-0.5 text-[10px] font-medium text-slate-500 ring-1 ring-slate-200">
                              {source.title}
                            </span>
                          ))}
                        </div>
                      ) : null}
                    </div>
                  </div>
                ))}
                {chatPending ? (
                  <div className="text-xs text-slate-500">L&apos;assistant écrit…</div>
                ) : null}
                <div ref={chatEndRef} />
              </div>
              {chatError ? (
                <div className="border-t border-slate-100 bg-rose-50 px-4 py-2 text-xs text-rose-700">{chatError}</div>
              ) : null}
              <form onSubmit={(event) => void sendQuestion(event)} className="flex gap-2 border-t border-slate-100 bg-white p-3">
                <input
                  className={inputBase}
                  value={question}
                  onChange={(event) => setQuestion(event.target.value)}
                  placeholder="Posez votre question…"
                  maxLength={600}
                />
                <button
                  type="submit"
                  disabled={chatPending || !question.trim()}
                  aria-label="Envoyer la question"
                  className={cx(btnPrimary, "shrink-0 px-3")}
                >
                  <Send className="h-4 w-4" />
                </button>
              </form>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setChatOpen(true)}
              className="fixed bottom-5 right-4 z-40 inline-flex items-center gap-2 rounded-full bg-ink-950 px-4 py-3 text-sm font-semibold text-white shadow-xl ring-1 ring-white/10 transition hover:bg-ink-900 sm:right-6"
            >
              <Sparkles className="h-4 w-4 text-brand-300" />
              Une question ? Demandez à l&apos;assistant
            </button>
          )}
        </>
      ) : null}
    </div>
  );
}
