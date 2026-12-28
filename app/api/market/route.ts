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
    const [tick, candle5mData, candle15mData, candle1hData, newsResponse] = await Promise.all([
      providerJson("https://biquote.io/api/XAUUSD?allowStale=false"),
      providerJson("https://biquote.io/api/XAUUSD/ohlc?interval=5m&limit=250"),
      providerJson("https://biquote.io/api/XAUUSD/ohlc?interval=15m&limit=120"),
      providerJson("https://biquote.io/api/XAUUSD/ohlc?interval=1h&limit=120"),
      fetch("https://showmytrades.com/api/public/calendar/v1?currency=USD&impact=high,medium&days=7&format=json", {
        headers: { Accept: "application/json" },
        next: { revalidate: 120 },
        signal: AbortSignal.timeout(10000)
      }).then(async response => {
        if (!response.ok) throw new Error(`Economic calendar returned HTTP ${response.status}`);
        const payload = await response.json();
        if (!Array.isArray(payload?.events) || !Number.isFinite(Number(payload?.server_time))) {
          throw new Error("Economic calendar returned an invalid response");
        }
        return { payload, error: null as string | null };
      }).catch(error => ({ payload: null, error: error instanceof Error ? error.message : "Economic calendar unavailable" }))
    ]);
    const newsNow = newsResponse.payload ? Number(newsResponse.payload.server_time) : Math.floor(Date.now() / 1000);
    const newsEvents = newsResponse.payload ? newsResponse.payload.events
      .filter((event: any) => event?.currency === "USD" && ["high", "medium"].includes(event?.impact) && Number.isFinite(Number(event?.ts)))
      .sort((a: any, b: any) => Number(a.ts) - Number(b.ts))
      .slice(0, 40) : [];
    const activeNews = newsEvents.find((event: any) => {
      const minutesUntil = (Number(event.ts) - newsNow) / 60;
      return minutesUntil >= -15 && minutesUntil <= 30;
    });
    const newsUnavailable = Boolean(newsResponse.error);
    const newsGuard = {
      status: newsUnavailable ? "UNAVAILABLE" : activeNews ? "BLOCKED" : "CLEAR",
      reason: newsUnavailable ? "News data could not be verified" : activeNews ? "USD economic news window" : "No high/medium USD event within the protected window",
      error: newsResponse.error,
      activeEvent: activeNews ? { title: activeNews.title, impact: activeNews.impact, ts: Number(activeNews.ts), minutesUntil: Math.round((Number(activeNews.ts) - newsNow) / 60) } : null,
      blocked: Boolean(activeNews) || newsUnavailable,
      source: "ShowMyTrades Economic Calendar",
      serverTime: newsNow
    };

    const nowSeconds = Math.floor(Date.now() / 1000);
    const parseCandles = (data: any, intervalSeconds: number): Candle[] => {
      const bars = Array.isArray(data?.bars) ? data.bars : [];
      const parsed = bars.map((bar: any) => ({
        time: Math.floor(new Date(bar.openTime).getTime() / 1000),
        open: Number(bar.open), high: Number(bar.high),
        low: Number(bar.low), close: Number(bar.close)
      })).filter((c: Candle) =>
        Number.isFinite(c.time) && Number.isFinite(c.open) &&
        Number.isFinite(c.high) && Number.isFinite(c.low) && Number.isFinite(c.close) &&
        c.open > 0 && c.low > 0 && c.high >= Math.max(c.open, c.close, c.low) &&
        c.low <= Math.min(c.open, c.close, c.high)
      ).sort((a: Candle, b: Candle) => a.time - b.time);
      const unique = parsed.filter((c: Candle, i: number) => i === 0 || c.time > parsed[i - 1].time);
      // The active candle is not closed yet; indicators must use completed candles only.
      return unique.filter((c: Candle) => c.time + intervalSeconds <= nowSeconds);
    };
    const candles = parseCandles(candle5mData, 5 * 60);
    const candles15m = parseCandles(candle15mData, 15 * 60);
    const candles1h = parseCandles(candle1hData, 60 * 60);

    if (candles.length < 30) throw new Error("Biquote has not supplied enough completed 5-minute candles yet");
    if (candles15m.length < 30 || candles1h.length < 30) {
      throw new Error("Waiting for enough completed 15m and 1h candles for trend confirmation");
    }
    const assertFresh = (items: Candle[], intervalSeconds: number, label: string) => {
      const last = items[items.length - 1];
      const age = nowSeconds - (last.time + intervalSeconds);
      if (age < 0 || age > intervalSeconds * 2) {
        throw new Error(`The latest completed ${label} candle is stale; waiting for fresh market data`);
      }
    };
    assertFresh(candles, 5 * 60, "5m");
    assertFresh(candles15m, 15 * 60, "15m");
    assertFresh(candles1h, 60 * 60, "1h");
    const price = Number(tick.mid);
    const bid = Number(tick.bid);
    const ask = Number(tick.ask);
    const quoteAgeSeconds = Number(tick.quoteAgeSeconds);
    if (!Number.isFinite(price) || price <= 0) throw new Error("Biquote returned an invalid XAUUSD price");
    if (!Number.isFinite(quoteAgeSeconds) || quoteAgeSeconds < 0 || quoteAgeSeconds > 30) {
      throw new Error("Biquote quote is stale or has no verifiable timestamp");
    }
    if (!Number.isFinite(bid) || !Number.isFinite(ask) || bid <= 0 || ask <= bid) {
      throw new Error("Biquote did not provide a valid live BID/ASK spread");
    }

    const closes = candles.map(c => c.close);
    const fast = ema(closes.slice(-80), 9);
    const medium = ema(closes.slice(-100), 21);
    const slow = ema(closes.slice(-100), 50);
    const longTerm = ema(closes, 200);
    const momentum = rsi(closes);
    const volatility = atr(candles);
    if (!Number.isFinite(volatility) || volatility <= 0) {
      throw new Error("XAUUSD volatility data is invalid; refusing to generate a signal");
    }
    const closes15m = candles15m.map(c => c.close);
    const closes1h = candles1h.map(c => c.close);
    const trend15m = ema(closes15m.slice(-100), 21);
    const trend1hFast = ema(closes1h.slice(-100), 21);
    const trend1hSlow = ema(closes1h.slice(-100), 50);
    const bullish15m = closes15m[closes15m.length - 1] > trend15m;
    const bearish15m = closes15m[closes15m.length - 1] < trend15m;
    const bullish1h = trend1hFast > trend1hSlow;
    const bearish1h = trend1hFast < trend1hSlow;
    const spread = ask - bid;
    const spreadTooHigh = volatility > 0 && spread > volatility * 0.2;
    // Conservative confirmation: both higher timeframes must agree.
    // Require a complete EMA trend stack, directional momentum and avoid chasing an extended move.
    const bullishAlignment = bullish15m && bullish1h;
    const bearishAlignment = bearish15m && bearish1h;
    const priorRange = candles.slice(-13, -1);
    const priorResistance = priorRange.length ? Math.max(...priorRange.map(c => c.high)) : 0;
    const priorSupport = priorRange.length ? Math.min(...priorRange.map(c => c.low)) : 0;
    const lastClosed = candles[candles.length - 1];
    const previousClosed = candles[candles.length - 2];
    const signalPrice = lastClosed.close;
    const bullishTrend = signalPrice > longTerm && fast > medium && medium > slow && slow > longTerm;
    const bearishTrend = signalPrice < longTerm && fast < medium && medium < slow && slow < longTerm;
    // Require two completed 5m closes to hold the fast/medium trend direction.
    const candleConfirmBuy = lastClosed.close > lastClosed.open && previousClosed.close > previousClosed.open &&
      lastClosed.close > medium && previousClosed.close > medium;
    const candleConfirmSell = lastClosed.close < lastClosed.open && previousClosed.close < previousClosed.open &&
      lastClosed.close < medium && previousClosed.close < medium;
    const notOverextended = Math.abs(signalPrice - medium) <= volatility * 1.5;
    const bullishContinuation = bullishTrend && bullishAlignment && momentum >= 52 && momentum <= 66 && candleConfirmBuy && notOverextended;
    const bearishContinuation = bearishTrend && bearishAlignment && momentum >= 34 && momentum <= 48 && candleConfirmSell && notOverextended;
    const bullishBreakout = priorResistance > 0 && signalPrice > priorResistance && bullishTrend && bullishAlignment && momentum >= 52 && momentum <= 66 && candleConfirmBuy && notOverextended;
    const bearishBreakout = priorSupport > 0 && signalPrice < priorSupport && bearishTrend && bearishAlignment && momentum >= 34 && momentum <= 48 && candleConfirmSell && notOverextended;
    const bullish = !spreadTooHigh && (bullishContinuation || bullishBreakout);
    const bearish = !spreadTooHigh && (bearishContinuation || bearishBreakout);
    const technicalSignal = bullish ? "BUY" : bearish ? "SELL" : "WAIT";
    const signal = newsGuard.blocked ? "WAIT" : technicalSignal;
    // This is a rule-confluence score, NOT a probability of winning.
    const confidence = signal === "WAIT" ? 0 : 100;
    const recent = candles.slice(-60);
    const range = recent.slice(-12);
    const support = Math.min(...range.map(c => c.low));
    const resistance = Math.max(...range.map(c => c.high));
    const risk = Math.max(volatility * 1.5, Number.isFinite(spread) ? spread * 3 : 0);
    const entry = signal === "WAIT" ? null : price;
    const stopLoss = signal === "BUY" ? entry! - risk : signal === "SELL" ? entry! + risk : null;
    const takeProfit1 = signal === "BUY" ? entry! + risk : signal === "SELL" ? entry! - risk : null;
    const takeProfit2 = signal === "BUY" ? entry! + risk * 1.5 : signal === "SELL" ? entry! - risk * 1.5 : null;
    const takeProfit3 = signal === "BUY" ? entry! + risk * 2 : signal === "SELL" ? entry! - risk * 2 : null;
    const dayDiffPercent = Number(tick.dayDiffPercent ?? 0);
    return NextResponse.json({
      symbol: "XAUUSD", price, bid, ask, spread, newsGuard,
      change: price * dayDiffPercent / 100,
      changePercent: dayDiffPercent, signal, confidence,
      indicators: {
        ema9: fast, ema21: medium, ema50: slow, ema200: longTerm, rsi14: momentum, atr14: volatility,
        ema21_15m: trend15m, ema21_1h: trend1hFast, ema50_1h: trend1hSlow,
        trend15m: bullish15m ? "BULLISH" : bearish15m ? "BEARISH" : "NEUTRAL",
        trend1h: bullish1h ? "BULLISH" : bearish1h ? "BEARISH" : "NEUTRAL"
      },
      levels: { support, resistance, entry, stopLoss, takeProfit1, takeProfit2, takeProfit3 },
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
