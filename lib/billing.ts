export type PlanSlug = "trial" | "solo" | "pro" | "business";

export type PlanLimits = {
  prospects: number;
  drafts: number;
  enrichments: number;
  apifyRuns: number;
  j360Searches: number;
  j360MaxPages: number;
  aiCredits: number;
  whatsappEnabled: boolean;
};

export class BillingError extends Error {
  status: number;
  code: string;
  constructor(message: string, status = 402, code = "billing_error") {
    super(message);
    this.name = "BillingError";
    this.status = status;
    this.code = code;
  }
}

export type PlanDefinition = PlanLimits & {
  slug: PlanSlug;
  name: string;
  periodDays: number;
  amountXaf: string;
  annualAmountXaf: string | null;
};

export const PLANS: Record<PlanSlug, PlanDefinition> = {
  trial: {
    slug: "trial",
    name: "Essai Découverte",
    periodDays: 7,
    amountXaf: "0.00",
    annualAmountXaf: null,
    prospects: 30,
    drafts: 15,
    enrichments: 20,
    apifyRuns: 3,
    j360Searches: 10,
    j360MaxPages: 2,
    aiCredits: 20,
    whatsappEnabled: false,
  },
  solo: {
    slug: "solo",
    name: "Solo",
    periodDays: 30,
    amountXaf: "9900.00",
    annualAmountXaf: "99000.00",
    prospects: 500,
    drafts: 150,
    enrichments: 30,
    apifyRuns: 10,
    j360Searches: 100,
    j360MaxPages: 5,
    aiCredits: 250,
    whatsappEnabled: false,
  },
  pro: {
    slug: "pro",
    name: "Pro",
    periodDays: 30,
    amountXaf: "24900.00",
    annualAmountXaf: "249000.00",
    prospects: 2500,
    drafts: 600,
    enrichments: 150,
    apifyRuns: 50,
    j360Searches: 300,
    j360MaxPages: 10,
    aiCredits: 1000,
    whatsappEnabled: true,
  },
  business: {
    slug: "business",
    name: "Business",
    periodDays: 30,
    amountXaf: "59900.00",
    annualAmountXaf: "599000.00",
    prospects: 10000,
    drafts: 2000,
    enrichments: 500,
    apifyRuns: 200,
    j360Searches: 1000,
    j360MaxPages: 20,
    aiCredits: 3000,
    whatsappEnabled: true,
  },
};

export const PLAN_SLUGS = Object.keys(PLANS) as PlanSlug[];

export function isPlanSlug(value: unknown): value is PlanSlug {
  return typeof value === "string" && PLAN_SLUGS.includes(value as PlanSlug);
}

export function getPlanAmount(plan: "solo" | "pro" | "business", annual: boolean): string {
  const definition = PLANS[plan];
  return annual ? (definition.annualAmountXaf ?? definition.amountXaf) : definition.amountXaf;
}
