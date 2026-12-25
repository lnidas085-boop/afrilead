import { jsonError, serverError } from "../api";
import { ResearchError } from "./service";

/** Convertit une erreur métier de recherche en réponse JSON française. */
export function researchError(error: unknown) {
  if (error instanceof ResearchError) return jsonError(error.message, error.status);
  return serverError(error);
}
