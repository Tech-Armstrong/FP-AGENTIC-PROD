import { NextResponse } from "next/server";
import { fetchFastApi } from "@/lib/fastapi-proxy";

/** Drop a plan paused for the advisor's goal order (plan 0012). */
export async function POST(req: Request) {
  let body: { thread_id?: unknown } = {};
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ detail: "Invalid JSON body" }, { status: 400 });
  }
  const thread_id = typeof body?.thread_id === "string" ? body.thread_id : "";
  if (!thread_id) {
    return NextResponse.json({ detail: "thread_id is required" }, { status: 400 });
  }
  const { ok, status, data } = await fetchFastApi("/financial-plan/cancel", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ thread_id }),
  });
  return NextResponse.json(data, { status: ok ? 200 : status });
}
