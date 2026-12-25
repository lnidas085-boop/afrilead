import { connection } from "next/server";
import { getPublicAiStatus } from "@/lib/ai";
import { serverError } from "@/lib/api";
import { requireUserId } from "@/lib/auth/current-user";

export async function GET() {
  await connection();
  try {
    await requireUserId();
    return Response.json(await getPublicAiStatus());
  } catch (error) {
    return serverError(error);
  }
}
