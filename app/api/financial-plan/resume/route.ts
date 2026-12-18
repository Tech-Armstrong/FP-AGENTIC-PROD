import { NextResponse } from "next/server";
import { fetchFastApi } from "@/lib/fastapi-proxy";

/** Finish a plan paused for the advisor's goal order (plan 0012). */
export async function POST(req: Request) {
  let body: { thread_id?: unknown; goal_order?: unknown } = {};
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ detail: "Invalid JSON body" }, { status: 400 });
  }
  const thread_id = typeof body?.thread_id === "string" ? body.thread_id : "";
  const goal_order = Array.isArray(body?.goal_order)
    ? body.goal_order.filter((g): g is string => typeof g === "string")
    : null;
  if (!thread_id || !goal_order || goal_order.length === 0) {
    return NextResponse.json(
      { detail: "thread_id and goal_order are required" },
      { status: 400 },
    );
  }
  const { ok, status, data } = await fetchFastApi("/financial-plan/resume", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ thread_id, goal_order }),
  });
  return NextResponse.json(data, { status: ok ? 200 : status });
}
