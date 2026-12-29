export type VitrineSettings = {
  slug: string;
  published: boolean;
  companyName: string;
  activity: string;
  offer: string;
  valueProps: string;
  headline: string;
  description: string;
  hours: string;
  zone: string;
  contactEmail: string;
  contactPhone: string;
  whatsapp: string;
  chatbotEnabled: boolean;
  createdAt: string;
  updatedAt: string;
};

export type VitrineService = {
  id: number;
  name: string;
  description: string;
  price: string;
  duration: string;
  imageUrl: string;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
};

export type VitrineDocument = {
  id: number;
  title: string;
  sourceType: "pdf" | "docx" | "txt" | "md" | "csv" | "json" | "url";
  sourceUrl: string;
  filename: string;
  status: "ready" | "error";
  charCount: number;
  chunkCount: number;
  error: string;
  createdAt: string;
  updatedAt: string;
};

export type VitrineDocumentPreview = {
  document: VitrineDocument;
  chunks: { position: number; content: string }[];
};

export type VitrineRequestStatus = "nouveau" | "en_cours" | "traite";

export type VitrineRequest = {
  id: number;
  name: string;
  email: string;
  phone: string;
  message: string;
  status: VitrineRequestStatus;
  createdAt: string;
  updatedAt: string;
};

export type VitrineStats = {
  views: number;
  whatsappClicks: number;
  questions: number;
  unanswered: number;
  requests: number;
  newRequests: number;
};

export type VitrineLimits = {
  services: number;
  documents: number;
  questions: number;
  usedServices: number;
  usedDocuments: number;
  usedQuestions: number;
};

export type VitrineDashboard = {
  settings: VitrineSettings;
  services: VitrineService[];
  documents: VitrineDocument[];
  requests: VitrineRequest[];
  stats: VitrineStats;
  limits: VitrineLimits;
  company: {
    name: string;
    activity: string;
    offer: string;
    valueProps: string;
    zone: string;
    website: string;
    email: string;
    phone: string;
  };
  publicPath: string | null;
};

export type PublicVitrine = {
  slug: string;
  settings: VitrineSettings;
  company: {
    name: string;
    activity: string;
    offer: string;
    valueProps: string;
    zone: string;
    website: string;
    email: string;
    phone: string;
  };
  services: VitrineService[];
  chatbotReady: boolean;
};

export type PublicChatSource = {
  title: string;
  kind: "service" | "document" | "entreprise";
};

export type PublicChatResponse = {
  answer: string;
  sources: PublicChatSource[];
  grounded: boolean;
  suggestion: string | null;
};

export type VitrineChatMessage = {
  id: number;
  role: "user" | "assistant";
  content: string;
  sources: PublicChatSource[];
  createdAt: string;
};
