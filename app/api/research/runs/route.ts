import { connection } from "next/server";
import { serverError } from "@/lib/api";
import { requireUserId } from "@/lib/auth/current-user";
import { createResearchRun, listResearchRuns } from "@/lib/research/service";

export async function GET() {
  await connection();
  try {
    const userId = await requireUserId();
    return Response.json({ runs: await listResearchRuns(userId) });
  } catch (error) {
    return serverError(error);
  }
}

export async function POST() {
  try {
    const userId = await requireUserId();
    return Response.json({ run: await createResearchRun(userId) }, { status: 201 });
  } catch (error) {
    return serverError(error);
  }
}
