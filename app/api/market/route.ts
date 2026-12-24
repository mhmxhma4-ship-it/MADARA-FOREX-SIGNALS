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

function atr(candles: Candle[], period = 14) {
  if (candles.length < period + 1) return 0;
  const ranges = candles.slice(-period).map((c, i) => {
    const previous = candles[candles.length - period + i - 1].close;
    return Math.max(c.high - c.low, Math.abs(c.high - previous), Math.abs(c.low - previous));
  });
  return ranges.reduce((sum, value) => sum + value, 0) / ranges.length;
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
    const bid = Number(tick.bid);
    const ask = Number(tick.ask);
    if (!Number.isFinite(price) || price <= 0) throw new Error("Biquote returned an invalid XAUUSD price");

    const closes = candles.map(c => c.close);
    const fast = ema(closes.slice(-80), 9);
    const medium = ema(closes.slice(-100), 21);
    const slow = ema(closes.slice(-100), 50);
    const momentum = rsi(closes);
    const volatility = atr(candles);
    const spread = Number.isFinite(bid) && Number.isFinite(ask) ? ask - bid : Number(tick.spread);
    const spreadTooHigh = Number.isFinite(spread) && volatility > 0 && spread > volatility * 0.2;
    const bullish = !spreadTooHigh && fast > medium && price > slow && momentum >= 52 && momentum < 70;
    const bearish = !spreadTooHigh && fast < medium && price < slow && momentum <= 48 && momentum > 30;
    const signal = bullish ? "BUY" : bearish ? "SELL" : "WAIT";
    const confidence = signal === "WAIT" ? 0 : Math.min(90, Math.round(60 + Math.min(20, Math.abs(fast - medium) / Math.max(volatility, 0.01) * 5) + Math.abs(momentum - 50) * 0.4));
    const recent = candles.slice(-60);
    const range = recent.slice(-12);
    const support = Math.min(...range.map(c => c.low));
    const resistance = Math.max(...range.map(c => c.high));
    const risk = Math.max(volatility * 1.5, Number.isFinite(spread) ? spread * 3 : 0);
    const entry = signal === "WAIT" ? null : price;
    const stopLoss = signal === "BUY" ? entry! - risk : signal === "SELL" ? entry! + risk : null;
    const takeProfit = signal === "BUY" ? entry! + risk * 2 : signal === "SELL" ? entry! - risk * 2 : null;
    const dayDiffPercent = Number(tick.dayDiffPercent ?? 0);
    const quoteAgeSeconds = Number(tick.quoteAgeSeconds ?? 0);
    if (quoteAgeSeconds > 30) throw new Error("Biquote quote is stale; waiting for a fresh XAUUSD price");

    return NextResponse.json({
      symbol: "XAUUSD", price, bid, ask, spread,
      change: price * dayDiffPercent / 100,
      changePercent: dayDiffPercent, signal, confidence,
      indicators: { ema9: fast, ema21: medium, ema50: slow, rsi14: momentum, atr14: volatility },
      levels: { support, resistance, entry, stopLoss, takeProfit },
      candles: recent,
      updatedAt: tick.timestamp || new Date().toISOString(),
      quoteAgeSeconds, marketState: tick.marketState || "unknown",
      source: tick.source ? `Biquote · ${tick.source}` : "Biquote MT5 market feed"
    }, { headers: { "Cache-Control": "no-store, max-age=0" } });
  } catch (error) {
    return NextResponse.json({
      error: error instanceof Error ? error.message : "Unable to load Biquote market data",
      symbol: "XAUUSD", source: "Biquote"
    }, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
}
