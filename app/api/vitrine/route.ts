import { connection } from "next/server";
import { serverError } from "@/lib/api";
import { requireUserId } from "@/lib/auth/current-user";
import { getProfile } from "@/lib/repo";
import { getVitrineContext, getVitrineUsage } from "@/lib/vitrine/limits";
import {
  getVitrineSettings,
  getVitrineStats,
  listVitrineDocuments,
  listVitrineRequests,
  listVitrineServices,
} from "@/lib/vitrine/repo";
import type { VitrineDashboard } from "@/lib/vitrine/types";

export async function GET() {
  await connection();
  try {
    const userId = await requireUserId();
    const [settings, services, documents, requests, stats, ctx, usage, profile] =
      await Promise.all([
        getVitrineSettings(userId),
        listVitrineServices(userId),
        listVitrineDocuments(userId),
        listVitrineRequests(userId),
        getVitrineStats(userId),
        getVitrineContext(userId),
        getVitrineUsage(userId),
        getProfile(userId),
      ]);
    const dashboard: VitrineDashboard = {
      settings,
      services,
      documents,
      requests,
      stats,
      limits: {
        services: ctx.quota.services,
        documents: ctx.quota.documents,
        questions: ctx.quota.questions,
        usedServices: usage.services,
        usedDocuments: usage.documents,
        usedQuestions: usage.questions,
      },
      company: {
        name: profile.companyName,
        activity: profile.activity,
        offer: profile.offer,
        valueProps: profile.valueProps,
        zone: profile.zone,
        website: profile.website,
        email: profile.email,
        phone: profile.phone,
      },
      publicPath: settings.published ? `/v/${settings.slug}` : null,
    };
    return Response.json(dashboard);
  } catch (error) {
    return serverError(error);
  }
}
