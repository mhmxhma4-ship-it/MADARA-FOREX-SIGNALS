import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export async function GET() {
  try {
    const response = await fetch("https://biquote.io/api/XAUUSD?allowStale=false", {
      cache: "no-store",
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(5000)
    });
    const quote = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(quote?.message || quote?.error || "Biquote quote unavailable");

    const mid = Number(quote.mid);
    const bid = Number(quote.bid);
    const ask = Number(quote.ask);
    const quoteAgeSeconds = Number(quote.quoteAgeSeconds);
    if (!Number.isFinite(mid) || mid <= 0 || !Number.isFinite(bid) || bid <= 0 ||
        !Number.isFinite(ask) || ask <= bid || !Number.isFinite(quoteAgeSeconds) ||
        quoteAgeSeconds < 0 || quoteAgeSeconds > 30) {
      throw new Error("Biquote returned an invalid or stale XAUUSD quote");
    }

    return NextResponse.json({
      symbol: "XAUUSD", mid, bid, ask,
      dayDiffPercent: Number(quote.dayDiffPercent ?? 0),
      timestamp: quote.timestamp || new Date().toISOString(),
      quoteAgeSeconds, marketState: quote.marketState || "unknown",
      source: quote.source || "Biquote MT5 market feed"
    }, { headers: { "Cache-Control": "no-store, max-age=0" } });
  } catch (error) {
    return NextResponse.json({
      error: error instanceof Error ? error.message : "Unable to load live XAUUSD quote",
      symbol: "XAUUSD", source: "Biquote"
    }, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
}
