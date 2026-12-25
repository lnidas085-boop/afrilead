import { jsonError, serverError } from "../api";
import { WhatsAppError } from "./client";
import { WhatsAppServiceError } from "./service";

/** Convertit une erreur métier WhatsApp en réponse JSON française. */
export function whatsappError(error: unknown) {
  if (error instanceof WhatsAppServiceError) return jsonError(error.message, error.status);
  if (error instanceof WhatsAppError) {
    const status = error.status === 401 || error.status === 403 ? 400 : 502;
    return jsonError(error.message, status);
  }
  return serverError(error);
}
