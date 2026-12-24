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

export async function GET() {
  try {
    const url = "https://query1.finance.yahoo.com/v8/finance/chart/XAUUSD=X?range=1d&interval=5m";
    const response = await fetch(url, {
      cache: "no-store",
      headers: { "User-Agent": "Mozilla/5.0", "Accept": "application/json" }
    });
    if (!response.ok) throw new Error("Market data provider unavailable");
    const payload = await response.json();
    const result = payload?.chart?.result?.[0];
    const quote = result?.indicators?.quote?.[0];
    const times: number[] = result?.timestamp ?? [];
    if (!quote || !times.length) throw new Error("No gold market data returned");

    const candles: Candle[] = times.map((time, i) => ({
      time,
      open: quote.open?.[i],
      high: quote.high?.[i],
      low: quote.low?.[i],
      close: quote.close?.[i]
    })).filter((c: Candle) =>
      Number.isFinite(c.open) && Number.isFinite(c.high) &&
      Number.isFinite(c.low) && Number.isFinite(c.close)
    );

    if (candles.length < 30) throw new Error("Not enough candles for analysis");
    const closes = candles.map(c => c.close);
    const price = closes[closes.length - 1];
    const fast = ema(closes.slice(-80), 9);
    const medium = ema(closes.slice(-120), 21);
    const slow = ema(closes.slice(-Math.min(200, closes.length)), 50);
    const momentum = rsi(closes);
    const bullish = fast > medium && price > slow && momentum >= 52 && momentum < 72;
    const bearish = fast < medium && price < slow && momentum <= 48 && momentum > 28;
    const signal = bullish ? "BUY" : bearish ? "SELL" : "WAIT";
    const confidence = signal === "WAIT" ? 0 : Math.min(92, Math.round(58 + Math.abs(momentum - 50) * 0.8 + (fast > medium === bullish ? 5 : 0)));
    const recent = candles.slice(-60);
    const range = recent.slice(-12);
    const support = Math.min(...range.map(c => c.low));
    const resistance = Math.max(...range.map(c => c.high));
    const risk = Math.max(price * 0.0015, Math.abs(resistance - support) * 0.8);
    const entry = price;
    const stopLoss = signal === "BUY" ? entry - risk : signal === "SELL" ? entry + risk : null;
    const takeProfit = signal === "BUY" ? entry + risk * 1.5 : signal === "SELL" ? entry - risk * 1.5 : null;

    return NextResponse.json({
      symbol: "XAUUSD",
      price,
      change: price - candles[0].open,
      changePercent: ((price - candles[0].open) / candles[0].open) * 100,
      signal,
      confidence,
      indicators: { ema9: fast, ema21: medium, ema50: slow, rsi14: momentum },
      levels: { support, resistance, entry: signal === "WAIT" ? null : entry, stopLoss, takeProfit },
      candles: recent,
      updatedAt: new Date().toISOString(),
      source: "Yahoo Finance · XAUUSD spot feed"
    }, { headers: { "Cache-Control": "no-store, max-age=0" } });
  } catch (error) {
    return NextResponse.json({
      error: error instanceof Error ? error.message : "Unable to load market data",
      symbol: "XAUUSD"
    }, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
}