export const STATUSES = [
  "Nouveau",
  "À contacter",
  "Contacté",
  "Relancé",
  "Rendez-vous",
  "Client",
  "Perdu",
] as const;

export type ProspectStatus = (typeof STATUSES)[number];

export const STATUS_STYLES: Record<ProspectStatus, string> = {
  Nouveau: "bg-slate-100 text-slate-700 ring-slate-200",
  "À contacter": "bg-sky-50 text-sky-700 ring-sky-200",
  Contacté: "bg-indigo-50 text-indigo-700 ring-indigo-200",
  Relancé: "bg-amber-50 text-amber-800 ring-amber-200",
  "Rendez-vous": "bg-violet-50 text-violet-700 ring-violet-200",
  Client: "bg-emerald-50 text-emerald-700 ring-emerald-200",
  Perdu: "bg-rose-50 text-rose-700 ring-rose-200",
};

/** Couleur de pastille associée à chaque statut (tableaux de bord, listes). */
export const STATUS_DOTS: Record<ProspectStatus, string> = {
  Nouveau: "bg-slate-400",
  "À contacter": "bg-sky-500",
  Contacté: "bg-indigo-500",
  Relancé: "bg-amber-500",
  "Rendez-vous": "bg-violet-500",
  Client: "bg-emerald-500",
  Perdu: "bg-rose-500",
};

export const EMAIL_LENGTH_VALUES = ["court", "moyen", "long"] as const;
export const WHATSAPP_LENGTH_VALUES = ["tres_court", "court", "moyen"] as const;

export type EmailLength = (typeof EMAIL_LENGTH_VALUES)[number];
export type WhatsappLength = (typeof WHATSAPP_LENGTH_VALUES)[number];

export const EMAIL_LENGTHS: ReadonlyArray<{ value: EmailLength; label: string; hint: string }> = [
  { value: "court", label: "Court", hint: "environ 80 à 100 mots" },
  { value: "moyen", label: "Moyen", hint: "environ 130 à 160 mots" },
  { value: "long", label: "Long", hint: "environ 200 à 250 mots" },
];

export const WHATSAPP_LENGTHS: ReadonlyArray<{ value: WhatsappLength; label: string; hint: string }> = [
  { value: "tres_court", label: "Très court", hint: "environ 25 mots" },
  { value: "court", label: "Court", hint: "environ 45 mots" },
  { value: "moyen", label: "Moyen", hint: "environ 70 mots" },
];

export type Profile = {
  companyName: string;
  activity: string;
  offer: string;
  valueProps: string;
  zone: string;
  tone: string;
  website: string;
  email: string;
  phone: string;
  signature: string;
  countryCode: string;
  updatedAt: string;
};

/** Champs de la fiche entreprise pré-remplis depuis un site web. */
export type WebsiteImportFields = {
  companyName: string;
  activity: string;
  offer: string;
  valueProps: string;
  zone: string;
  website: string;
  email: string;
  phone: string;
};

/** Réponse de POST /api/profile/import-website. */
export type WebsiteImportResponse = {
  fields: WebsiteImportFields;
  mode: "ia" | "local";
  notice: string | null;
};

export type Instructions = {
  content: string;
  emailLength: EmailLength;
  whatsappLength: WhatsappLength;
  includeSignature: boolean;
  language: string;
  updatedAt: string;
};

export type ProspectInput = {
  name: string;
  sector: string;
  city: string;
  email: string;
  phone: string;
  source: string;
  rating: number | null;
  status: ProspectStatus;
};

export type Prospect = ProspectInput & {
  id: number;
  /** Résumé des activités du prospect (enrichissement via recherche web Firecrawl). */
  description: string;
  createdAt: string;
  updatedAt: string;
};

export type WebEnrichmentSource = {
  title: string;
  url: string;
};

export type Draft = {
  prospectId: number;
  subject: string;
  emailBody: string;
  whatsappMessage: string;
  generatedBy: "ia" | "demo" | "manuel";
  updatedAt: string;
};

export type ImportRowResult = {
  line: number;
  name: string;
  outcome: "imported" | "duplicate" | "invalid";
  message?: string;
};

export type ImportReport = {
  imported: number;
  duplicates: number;
  invalid: number;
  details: ImportRowResult[];
};

/* ------------------------------ Assistant IA ------------------------------- */

export const MAX_CHAT_MESSAGE_CHARS = 4000;

export type ChatRole = "user" | "assistant";

export type ChatMessage = {
  id: number;
  threadId: number;
  role: ChatRole;
  content: string;
  createdAt: string;
};

export type ChatThread = {
  id: number;
  title: string;
  createdAt: string;
  updatedAt: string;
  /** Extrait du dernier message, ou null si la discussion est vide. */
  preview: string | null;
  messageCount: number;
};

export type ChatMode = "ia" | "demo";

export type ChatSendResponse = {
  thread: ChatThread;
  userMessage: ChatMessage;
  assistantMessage: ChatMessage;
  mode: ChatMode;
  /** Explication affichée si la réponse provient du mode démo (ex. échec de l'IA). */
  notice: string | null;
};

/* ------------------------------ Fournisseur IA ----------------------------- */

export type AiBackend = "freemodel" | "arena" | "demo";

export type AiStatusPublic = {
  configured: boolean;
  model: string;
  provider: AiBackend;
};

export type AiModelSource = "user" | "env" | "default";

export type AiModelRef = {
  providerID: string;
  id: string;
};

export type AiModelPreference = AiModelRef & {
  name: string;
};

export type AiModelOption = AiModelRef & {
  name: string;
  free: boolean;
  context: number | null;
};

export type AiModelGroup = {
  providerID: string;
  label: string;
  models: AiModelOption[];
};

export type AiModelSelection = AiModelRef & {
  name: string;
  source: AiModelSource;
};

/** Réponse publique de GET /api/ai/models (aucun secret fournisseur). */
export type AiModelsResponse = {
  provider: AiBackend;
  available: boolean;
  message: string | null;
  groups: AiModelGroup[];
  defaultModel: AiModelPreference | null;
  envModel: AiModelPreference | null;
  selected: AiModelSelection | null;
};

/** Réponse de PUT /api/ai/models après enregistrement du choix. */
export type AiModelUpdateResponse = {
  selected: AiModelSelection | null;
  status: AiStatusPublic;
};

/* ------------------------- Recherche de prospects (Apify) ------------------ */

export const RESEARCH_SOURCES = ["google_maps", "web", "facebook", "linkedin"] as const;

export type ResearchSource = (typeof RESEARCH_SOURCES)[number];

export const RESEARCH_SOURCE_LABELS: Record<ResearchSource, string> = {
  google_maps: "Google Maps",
  web: "Recherche web",
  facebook: "Facebook",
  linkedin: "LinkedIn",
};

export type ResearchBrief = {
  /** Secteur ou type d'établissement cible (ex. boulangeries). */
  sector: string;
  /** Mots-clés ou requêtes additionnels. */
  keywords: string[];
  /** Zone géographique (ville, département, région, pays). */
  location: string;
  /** Fonctions à contacter (ex. gérant, responsable marketing). */
  targetRoles: string[];
  /** Critères de qualification (libellés). */
  criteria: string[];
  /** Exclusions (ex. franchises, chaînes). */
  exclusions: string[];
  /** Sources Apify à interroger. */
  sources: ResearchSource[];
  /** Nombre maximal de résultats conservés par source (1 à 100). */
  maxResultsPerSource: number;
};

export type ResearchReadiness = {
  ready: boolean;
  missing: string[];
};

export type ResearchRunStatus = "framing" | "ready" | "running" | "completed" | "failed";
export type ResearchSourceStatus = "pending" | "running" | "succeeded" | "failed";
export type ResearchQualificationStatus = "none" | "pending" | "done";
export type ResearchCandidateLevel = "qualified" | "review" | "low";
export type ResearchMode = "ia" | "local";

export type ResearchMessage = {
  id: number;
  runId: number;
  role: "user" | "assistant";
  content: string;
  createdAt: string;
};

export type ResearchSourceRun = {
  id: number;
  runId: number;
  source: ResearchSource;
  actorId: string;
  apifyRunId: string | null;
  datasetId: string | null;
  status: ResearchSourceStatus;
  error: string | null;
  itemCount: number;
  startedAt: string | null;
  finishedAt: string | null;
};

export type ResearchEmailStatus = "valid" | "role" | "no_mx" | "invalid" | "unverified";
export type ResearchPhoneStatus = "valid" | "invalid" | "unverified";
export type ResearchSiteStatus = "active" | "unreachable" | "none";

export type ResearchCandidateEnrichment = {
  emailStatus: ResearchEmailStatus;
  emailDomain: string;
  emailMx: boolean;
  phoneStatus: ResearchPhoneStatus;
  phoneNormalized: string;
  siteStatus: ResearchSiteStatus;
  siteStatusCode: number | null;
  siteTitle: string;
  siteDescription: string;
  siteEmails: string[];
  sitePhones: string[];
  siteHasContactForm: boolean;
  checkedAt: string;
};

export type ResearchScoreCriterion = {
  key: "contact" | "sector" | "zone" | "web" | "signals" | "site";
  label: string;
  score: number;
  max: number;
  detail: string;
};

export type ResearchScoreBreakdown = {
  total: number;
  criteria: ResearchScoreCriterion[];
  disqualifiers: string[];
  strengths: string[];
  weaknesses: string[];
  aiAdjustment?: number;
};

export type ResearchCandidate = {
  id: number;
  runId: number;
  source: ResearchSource;
  name: string;
  sector: string;
  city: string;
  address: string;
  phone: string;
  email: string;
  website: string;
  facebook: string;
  linkedin: string;
  instagram: string;
  rating: number | null;
  reviewsCount: number | null;
  followers: number | null;
  description: string;
  sourceUrl: string;
  score: number;
  level: ResearchCandidateLevel;
  scoreReason: string;
  scoreBy: "ia" | "rules";
  scoreBreakdown: ResearchScoreBreakdown | null;
  enrichment: ResearchCandidateEnrichment | null;
  existingProspectId: number | null;
  importedProspectId: number | null;
  createdAt: string;
};

export type ResearchRunDetail = {
  id: number;
  title: string;
  status: ResearchRunStatus;
  brief: ResearchBrief;
  readiness: ResearchReadiness;
  mode: ResearchMode;
  qualification: ResearchQualificationStatus;
  qualificationBy: "ia" | "rules" | "";
  qualificationNotice: string | null;
  createdAt: string;
  updatedAt: string;
  messages: ResearchMessage[];
  sources: ResearchSourceRun[];
  candidates: ResearchCandidate[];
};

export type ResearchRunSummary = {
  id: number;
  title: string;
  status: ResearchRunStatus;
  sector: string;
  location: string;
  createdAt: string;
  updatedAt: string;
  candidateCount: number;
};

export type ResearchStatusResponse = {
  configured: boolean;
  actors: Record<ResearchSource, string>;
  defaultMaxResults: number;
  maxResultsCap: number;
  probe?: { ok: boolean; message: string };
};

export type ResearchMessageResponse = {
  run: ResearchRunDetail;
  mode: ResearchMode;
  notice: string | null;
};

export type ResearchImportResponse = {
  imported: number;
  skipped: number;
  run: ResearchRunDetail;
};

/* ----------------------------- Agent WhatsApp IA --------------------------- */

export const WA_TEMPERATURES = ["cold", "warm", "hot"] as const;
export type WhatsAppTemperature = (typeof WA_TEMPERATURES)[number];

export const WA_TEMPERATURE_LABELS: Record<WhatsAppTemperature, string> = {
  cold: "Froid",
  warm: "Tiède",
  hot: "Lead chaud",
};

export const WA_CONVERSATION_STATUSES = [
  "active",
  "paused",
  "needs_human",
  "opted_out",
  "closed",
] as const;
export type WhatsAppConversationStatus = (typeof WA_CONVERSATION_STATUSES)[number];

export const WA_STATUS_LABELS: Record<WhatsAppConversationStatus, string> = {
  active: "Agent actif",
  paused: "En pause",
  needs_human: "Intervention requise",
  opted_out: "Désinscrit",
  closed: "Clôturée",
};

export type WhatsAppSessionState =
  | "UNKNOWN"
  | "DISCONNECTED"
  | "CONNECTING"
  | "QR_READY"
  | "CONNECTED"
  | "PAUSED"
  | "ERROR";

export const WHATSAPP_PROVIDERS = ["waaconnect", "evolution"] as const;
export type WhatsAppProvider = (typeof WHATSAPP_PROVIDERS)[number];

export const WHATSAPP_PROVIDER_LABELS: Record<WhatsAppProvider, string> = {
  waaconnect: "WaaConnect",
  evolution: "WhatsApp",
};

export type WhatsAppSettings = {
  /** Fournisseur actif pour ce compte (WaaConnect pour l'admin, Evolution pour les clients). */
  provider: WhatsAppProvider;
  /** Accès administrateur (les deux fournisseurs + plafonds ignorés). */
  isAdmin: boolean;
  enabled: boolean;
  sessionId: string;
  sessionName: string;
  sessionPhone: string;
  ownerPhone: string;
  customPrompt: string;
  appointmentsEnabled: boolean;
  availabilityDays: number[];
  availabilityStartHour: number;
  availabilityEndHour: number;
  timezone: string;
  dailyNewLimit: number;
  dailyMessageLimit: number;
  followupsEnabled: boolean;
  maxFollowups: number;
  followupDelayHours: number;
  quietStartHour: number;
  quietEndHour: number;
  updatedAt: string;
};

export type WhatsAppSessionInfo = {
  id: string;
  name: string;
  phone: string;
  status: WhatsAppSessionState;
  error: string | null;
  checkedAt: string | null;
};

export type WhatsAppWorkerInfo = {
  /** Le processus d'arrière-plan tourne et a émis un battement récent. */
  active: boolean;
  lastHeartbeat: string | null;
  /** L'agent est autorisé et une session est configurée. */
  listening: boolean;
};

export type WhatsAppAiInfo = {
  configured: boolean;
  model: string;
};

export type WhatsAppStatusResponse = {
  /** Le fournisseur actif est configuré côté serveur. */
  configured: boolean;
  provider: WhatsAppProvider;
  isAdmin: boolean;
  availableProviders: WhatsAppProvider[];
  configuredProviders: Record<WhatsAppProvider, boolean>;
  session: WhatsAppSessionInfo | null;
  settings: WhatsAppSettings;
  worker: WhatsAppWorkerInfo;
  ai: WhatsAppAiInfo;
  /** Canaux d'alerte disponibles pour le responsable (in-app toujours actif). */
  alerts: {
    emailConfigured: boolean;
    accountEmail: string;
  };
  probe?: { ok: boolean; message: string };
};

export type WhatsAppSessionCreateResponse = {
  session: WhatsAppSessionInfo;
  qrCode: string | null;
};

/** Session WhatsApp déjà présente dans le compte WaaConnect (réutilisable dans l'application). */
export type WhatsAppAvailableSession = {
  id: string;
  name: string;
  status: WhatsAppSessionState;
  phone: string;
  lastError: string | null;
};

export type WhatsAppQrResponse = {
  status: WhatsAppSessionState;
  qrCode: string | null;
  phone: string;
  error: string | null;
};

/** Code de pairing WaaConnect (alternative au scan du QR code). */
export type WhatsAppPairingCodeResponse = {
  pairingCode: string;
};

export type WhatsAppProspectCandidate = {
  id: number;
  name: string;
  sector: string;
  city: string;
  phone: string;
  phoneNormalized: string | null;
  prospectStatus: ProspectStatus;
  eligible: boolean;
  reason: string | null;
  conversationId: number | null;
  conversationStatus: WhatsAppConversationStatus | null;
};

export type WhatsAppConversationSummary = {
  id: number;
  prospectId: number | null;
  phone: string;
  name: string;
  status: WhatsAppConversationStatus;
  statusReason: string | null;
  temperature: WhatsAppTemperature;
  summary: string;
  aiEnabled: boolean;
  followupsSent: number;
  lastInboundAt: string | null;
  lastOutboundAt: string | null;
  lastMessage: string | null;
  lastMessageAt: string | null;
  /** Date d'envoi prévue de la prochaine tâche automatique (message initial, réponse ou relance). */
  scheduledAt: string | null;
  scheduledKind: "initial" | "reply" | "followup" | null;
  hasAppointment: boolean;
  needsAttention: boolean;
  createdAt: string;
  updatedAt: string;
};

export type WhatsAppMessage = {
  id: number;
  conversationId: number;
  direction: "in" | "out";
  sender: "prospect" | "agent" | "owner" | "system";
  content: string;
  status: string;
  error: string | null;
  createdAt: string;
};

export type WhatsAppAppointment = {
  id: number;
  conversationId: number;
  prospectId: number | null;
  startsAt: string;
  endsAt: string;
  status: "confirmed" | "cancelled";
  notes: string;
  createdAt: string;
};

export type WhatsAppAlertDeliveryStatus = "pending" | "sent" | "failed" | "skipped";

export type WhatsAppAlert = {
  id: number;
  conversationId: number | null;
  prospectId: number | null;
  reason: string;
  summary: string;
  /** Statut de l'envoi WhatsApp optionnel au responsable. */
  status: WhatsAppAlertDeliveryStatus;
  error: string | null;
  /** Statut de l'envoi de l'e-mail d'alerte. */
  emailStatus: WhatsAppAlertDeliveryStatus;
  emailError: string | null;
  acknowledgedAt: string | null;
  createdAt: string;
  sentAt: string | null;
  emailSentAt: string | null;
};

export type WhatsAppConversationDetail = WhatsAppConversationSummary & {
  messages: WhatsAppMessage[];
  appointments: WhatsAppAppointment[];
  alerts: WhatsAppAlert[];
};

export type WhatsAppConversationListResponse = {
  conversations: WhatsAppConversationSummary[];
  alerts: WhatsAppAlert[];
};

export type WhatsAppLaunchSchedule = {
  /** Heure estimée du premier envoi (heures calmes, plafond quotidien et cadence compris). */
  firstSendAt: string | null;
  /** Des heures calmes sont en cours : aucun message proactif ne part avant quietEndsAt. */
  quietHoursActive: boolean;
  quietEndsAt: string | null;
  /** Espacement minimal / maximal entre deux messages proactifs (minutes). */
  minGapMinutes: number;
  maxGapMinutes: number;
};

export type WhatsAppLaunchResponse = {
  launched: Array<{ prospectId: number; conversationId: number; name: string }>;
  skipped: Array<{ prospectId: number; name: string; reason: string }>;
  schedule: WhatsAppLaunchSchedule;
};
