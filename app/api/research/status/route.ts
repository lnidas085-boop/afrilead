import { connection } from "next/server";
import { serverError } from "@/lib/api";
import { requireUserId } from "@/lib/auth/current-user";
import { getResearchStatus } from "@/lib/research/service";

export async function GET(request: Request) {
  await connection();
  try {
    await requireUserId();
    const probe = new URL(request.url).searchParams.get("probe") === "1";
    return Response.json(await getResearchStatus(probe));
  } catch (error) {
    return serverError(error);
  }
}
