import { NextResponse } from "next/server";

const FASTAPI_BASE = process.env.FASTAPI_BASE_URL ?? "http://localhost:8001";

export async function GET() {
  try {
    const res = await fetch(`${FASTAPI_BASE}/clients`, { cache: "no-store" });
    if (!res.ok) {
      return NextResponse.json(
        { error: `FastAPI error: ${res.status}` },
        { status: res.status }
      );
    }
    const data = await res.json();
    return NextResponse.json(data);
  } catch (err) {
    return NextResponse.json(
      { error: `Could not reach FastAPI: ${(err as Error).message}` },
      { status: 502 }
    );
  }
}

/** A new client from the intake form. */
export async function POST(req: Request) {
  try {
    const res = await fetch(`${FASTAPI_BASE}/clients`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(await req.json()),
      cache: "no-store",
    });
    const data = await res.json();
    if (!res.ok) {
      return NextResponse.json({ error: data.detail ?? `FastAPI error: ${res.status}` }, { status: res.status });
    }
    return NextResponse.json(data, { status: res.status });
  } catch (err) {
    return NextResponse.json({ error: `Could not reach FastAPI: ${(err as Error).message}` }, { status: 502 });
  }
}
