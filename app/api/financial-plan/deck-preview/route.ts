import { NextResponse } from "next/server";
import { fetchFastApi } from "@/lib/fastapi-proxy";

/** Figures of the deck's first five slides (cover to allocation), for the plan review. */
export async function POST(req: Request) {
  let body: { workflow_state?: unknown } = {};
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ detail: "Invalid JSON body" }, { status: 400 });
  }
  const workflow_state = body?.workflow_state;
  if (!workflow_state || typeof workflow_state !== "object") {
    return NextResponse.json({ detail: "workflow_state is required" }, { status: 400 });
  }
  const { ok, status, data } = await fetchFastApi("/financial-plan/deck-preview", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ workflow_state }),
  });
  return NextResponse.json(data, { status: ok ? 200 : status || 502 });
}
