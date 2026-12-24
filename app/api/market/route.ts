import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";
export const revalidate = 0;

type Candle = { time: number; open: number; high: number; low: number; close: number };

function ema(values: number[], period: number) {
  if (!values.length) return 0;
  const k = 2 / (period + 1);
  let result = values[0];
  for (let i = 1; i < values.length; i++) result = values[i] * k + result * (1 - k);
  return result;
}

function rsi(values: number[], period = 14) {
  if (values.length <= period) return 50;
  let gains = 0, losses = 0;
  for (let i = values.length - period; i < values.length; i++) {
    const change = values[i] - values[i - 1];
    if (change > 0) gains += change;
    else losses -= change;
  }
  if (losses === 0) return 100;
  const rs = (gains / period) / (losses / period);
  return 100 - 100 / (1 + rs);
}

async function providerJson(url: string) {
  const response = await fetch(url, {
    cache: "no-store",
    headers: { Accept: "application/json" },
    signal: AbortSignal.timeout(10000)
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    const message = payload?.message || payload?.error || "Biquote market feed unavailable";
    throw new Error(message);
  }
  return payload;
}

export async function GET() {
  try {
    const [tick, candleData] = await Promise.all([
      providerJson("https://biquote.io/api/XAUUSD?allowStale=false"),
      providerJson("https://biquote.io/api/XAUUSD/ohlc?interval=5m&limit=100")
    ]);

    const bars = Array.isArray(candleData?.bars) ? candleData.bars : [];
    const candles: Candle[] = bars.map((bar: any) => ({
      time: Math.floor(new Date(bar.openTime).getTime() / 1000),
      open: Number(bar.open),
      high: Number(bar.high),
      low: Number(bar.low),
      close: Number(bar.close)
    })).filter((c: Candle) =>
      Number.isFinite(c.time) && Number.isFinite(c.open) &&
      Number.isFinite(c.high) && Number.isFinite(c.low) && Number.isFinite(c.close)
    ).sort((a: Candle, b: Candle) => a.time - b.time);

    if (candles.length < 30) throw new Error("Biquote has not supplied enough 5-minute candles yet");
    const price = Number(tick.mid);
    if (!Number.isFinite(price) || price <= 0) throw new Error("Biquote returned an invalid XAUUSD price");

    const closes = candles.map(c => c.close);
    const fast = ema(closes.slice(-80), 9);
    const medium = ema(closes.slice(-100), 21);
    const slow = ema(closes.slice(-100), 50);
    const momentum = rsi(closes);
    const bullish = fast > medium && price > slow && momentum >= 52 && momentum < 72;
    const bearish = fast < medium && price < slow && momentum <= 48 && momentum > 28;
    const signal = bullish ? "BUY" : bearish ? "SELL" : "WAIT";
    const confidence = signal === "WAIT" ? 0 : Math.min(92, Math.round(58 + Math.abs(momentum - 50) * 0.8 + 5));
    const recent = candles.slice(-60);
    const range = recent.slice(-12);
    const support = Math.min(...range.map(c => c.low));
    const resistance = Math.max(...range.map(c => c.high));
    const risk = Math.max(price * 0.0015, Math.abs(resistance - support) * 0.8);
    const entry = price;
    const stopLoss = signal === "BUY" ? entry - risk : signal === "SELL" ? entry + risk : null;
    const takeProfit = signal === "BUY" ? entry + risk * 1.5 : signal === "SELL" ? entry - risk * 1.5 : null;
    const dayDiffPercent = Number(tick.dayDiffPercent ?? 0);
    const quoteAgeSeconds = Number(tick.quoteAgeSeconds ?? 0);

    return NextResponse.json({
      symbol: "XAUUSD",
      price,
      bid: Number(tick.bid),
      ask: Number(tick.ask),
      spread: Number(tick.spread),
      change: price * dayDiffPercent / 100,
      changePercent: dayDiffPercent,
      signal,
      confidence,
      indicators: { ema9: fast, ema21: medium, ema50: slow, rsi14: momentum },
      levels: { support, resistance, entry: signal === "WAIT" ? null : entry, stopLoss, takeProfit },
      candles: recent,
      updatedAt: tick.timestamp || new Date().toISOString(),
      quoteAgeSeconds,
      marketState: tick.marketState || "unknown",
      source: tick.source ? `Biquote · ${tick.source}` : "Biquote MT5 market feed"
    }, { headers: { "Cache-Control": "no-store, max-age=0" } });
  } catch (error) {
    return NextResponse.json({
      error: error instanceof Error ? error.message : "Unable to load Biquote market data",
      symbol: "XAUUSD",
      source: "Biquote"
    }, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
}
