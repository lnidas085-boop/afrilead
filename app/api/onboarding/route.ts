import { connection } from "next/server";
import { serverError } from "@/lib/api";
import { requireUserId } from "@/lib/auth/current-user";
import { completeOnboarding, isOnboardingComplete } from "@/lib/repo";
import { trackServerEvent } from "@/lib/analytics/server";

export async function GET() {
  await connection();
  try {
    const userId = await requireUserId();
    return Response.json({ completed: await isOnboardingComplete(userId) });
  } catch (error) {
    return serverError(error);
  }
}

export async function POST() {
  try {
    const userId = await requireUserId();
    await completeOnboarding(userId);
    await trackServerEvent(userId, "onboarding_completed", {}, { dedupeKey: `onboarding:${userId}` });
    return Response.json({ completed: true });
  } catch (error) {
    return serverError(error);
  }
}
