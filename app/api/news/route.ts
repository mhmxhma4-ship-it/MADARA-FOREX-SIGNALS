import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export async function GET() {
  try {
    const response = await fetch(
      "https://showmytrades.com/api/public/calendar/v1?currency=USD&impact=high,medium&days=7&format=json",
      { headers: { Accept: "application/json" }, next: { revalidate: 900 }, signal: AbortSignal.timeout(10000) }
    );
    if (!response.ok) throw new Error(`Economic calendar returned HTTP ${response.status}`);
    const data = await response.json();
    if (!Array.isArray(data?.events) || !Number.isFinite(Number(data?.server_time))) {
      throw new Error("Economic calendar returned an invalid response");
    }
    const now = Number(data.server_time);
    const events = data.events
      .filter((event: any) => event?.currency === "USD" && ["high", "medium"].includes(event?.impact) && Number.isFinite(Number(event?.ts)))
      .sort((a: any, b: any) => Number(a.ts) - Number(b.ts))
      .slice(0, 40);
    return NextResponse.json({
      serverTime: now,
      generatedAt: data.generated_at ?? null,
      events,
      attribution: data.attribution ?? { text: "Economic calendar by ShowMyTrades", url: "https://showmytrades.com/tools/economic-calendar" }
    }, { headers: { "Cache-Control": "s-maxage=900, stale-while-revalidate=300" } });
  } catch (error) {
    return NextResponse.json({
      error: error instanceof Error ? error.message : "Economic calendar unavailable"
    }, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
}
