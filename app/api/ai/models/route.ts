import { connection } from "next/server";
import { getAiBackend, getPublicAiStatus } from "@/lib/ai";
import { jsonError, serverError } from "@/lib/api";
import { requireUserId } from "@/lib/auth/current-user";
import type { AiModelsResponse } from "@/lib/types";

const PROVIDER_LABELS: Record<string, string> = {
  freemodel: "FreeModel",
  arena: "Arena",
  demo: "Mode démo",
};

async function buildModelsResponse(): Promise<AiModelsResponse> {
  const backend = getAiBackend();
  const status = await getPublicAiStatus();
  if (backend === "demo") {
    return {
      provider: backend,
      available: false,
      message:
        "Aucun fournisseur d'IA n'est configuré. Ajoutez FREEMODEL_API_KEY ou ARENA_API_KEY côté serveur (Netlify) puis redéployez.",
      groups: [],
      defaultModel: null,
      envModel: null,
      selected: null,
    };
  }
  const label = PROVIDER_LABELS[backend] ?? backend;
  const model = {
    providerID: backend,
    id: status.model,
    name: status.model,
    free: true,
    context: null,
  };
  const selection = {
    providerID: backend,
    id: status.model,
    name: status.model,
    source: "default" as const,
  };
  return {
    provider: backend,
    available: true,
    message: null,
    groups: [{ providerID: backend, label, models: [model] }],
    defaultModel: { providerID: backend, id: status.model, name: status.model },
    envModel: { providerID: backend, id: status.model, name: status.model },
    selected: selection,
  };
}

/** Liste le modèle actif (configuré côté serveur via FREEMODEL_MODEL / ARENA_MODEL). */
export async function GET() {
  await connection();
  try {
    await requireUserId();
    return Response.json(await buildModelsResponse());
  } catch (error) {
    return serverError(error);
  }
}

/** Le choix du modèle se fait par variables d'environnement côté serveur. */
export async function PUT() {
  try {
    await requireUserId();
    return jsonError(
      "Le modèle IA est configuré côté serveur par les variables FREEMODEL_MODEL et ARENA_MODEL. Modifiez-les dans Netlify puis redéployez.",
      409,
    );
  } catch (error) {
    return serverError(error);
  }
}
