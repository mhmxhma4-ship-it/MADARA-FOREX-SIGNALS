"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Activity, ArrowDownRight, ArrowUpRight, CandlestickChart, CircleDot, Clock3, Gauge, RefreshCw, ShieldCheck, Signal, Wifi } from "lucide-react";
import { HubConnectionBuilder, LogLevel } from "@microsoft/signalr";
import AdvancedPanel from "./components/advanced-panel";
import MatrixRain from "./components/matrix-rain";
import TouchFx from "./components/touch-fx";

type Candle = { time: number; open: number; high: number; low: number; close: number };
type Market = {
  symbol: string; price: number; change: number; changePercent: number;
  signal: "BUY" | "SELL" | "WAIT"; confidence: number;
  indicators: { ema9: number; ema21: number; ema50: number; ema200?: number; rsi14: number; atr14: number; ema21_15m: number; ema21_1h: number; ema50_1h: number; trend15m: "BULLISH" | "BEARISH" | "NEUTRAL"; trend1h: "BULLISH" | "BEARISH" | "NEUTRAL" };
  levels: { support: number; resistance: number; entry: number | null; stopLoss: number | null; takeProfit1: number | null; takeProfit2: number | null; takeProfit3: number | null };
  candles: Candle[]; updatedAt: string; source: string; bid?: number; ask?: number; spread?: number; quoteAgeSeconds?: number; marketState?: string;
  newsGuard?: { status: "CLEAR" | "BLOCKED" | "UNAVAILABLE"; reason: string; blocked: boolean; activeEvent?: { title: string; impact: string; ts: number; minutesUntil: number } | null; error?: string | null };
};

function evaluateLiveSignal(market: Market, price: number, bid: number, ask: number) {
  const { ema9, ema21, ema50, ema200, rsi14, atr14, trend15m, trend1h } = market.indicators;
  const longTermEma = ema200 ?? ema50;
  const spread = Number.isFinite(bid) && Number.isFinite(ask) ? ask - bid : market.spread ?? 0;
  const spreadTooHigh = atr14 > 0 && spread > atr14 * 0.2;
  // Keep the long-term direction and spread guard, but do not require BOTH
  // higher timeframes or a narrow RSI window: those gates can miss strong trends.
  const bullishAlignment = trend15m === "BULLISH" || trend1h === "BULLISH";
  const bearishAlignment = trend15m === "BEARISH" || trend1h === "BEARISH";
  const bullishContinuation = price > longTermEma && ema9 > ema21 && bullishAlignment && rsi14 >= 48 && rsi14 <= 85;
  const bearishContinuation = price < longTermEma && ema9 < ema21 && bearishAlignment && rsi14 >= 15 && rsi14 <= 52;
  const bullishBreakout = market.levels.resistance > 0 && price > market.levels.resistance && price > longTermEma && ema9 >= ema21 && bullishAlignment && rsi14 >= 50 && rsi14 <= 85;
  const bearishBreakout = market.levels.support > 0 && price < market.levels.support && price < longTermEma && ema9 <= ema21 && bearishAlignment && rsi14 >= 15 && rsi14 <= 50;
  const bullish = !spreadTooHigh && (bullishContinuation || bullishBreakout);
  const bearish = !spreadTooHigh && (bearishContinuation || bearishBreakout);
  const technicalSignal: Market["signal"] = bullish ? "BUY" : bearish ? "SELL" : "WAIT";
  const signal: Market["signal"] = market.newsGuard?.blocked ? "WAIT" : technicalSignal;
  const confidence = signal === "WAIT" ? 0 : Math.min(90, Math.round(60 + Math.min(20, Math.abs(ema9 - ema21) / Math.max(atr14, 0.01) * 5) + Math.abs(rsi14 - 50) * 0.4));

  // Keep the original trade plan stable while the same setup remains active.
  if (signal !== "WAIT" && signal === market.signal && market.levels.entry != null) {
    return { signal, confidence, levels: market.levels };
  }

  const risk = Math.max(atr14 * 1.5, spread * 3);
  return {
    signal,
    confidence,
    levels: {
      ...market.levels,
      entry: signal === "WAIT" ? null : price,
      stopLoss: signal === "BUY" ? price - risk : signal === "SELL" ? price + risk : null,
      takeProfit1: signal === "BUY" ? price + risk : signal === "SELL" ? price - risk : null,
      takeProfit2: signal === "BUY" ? price + risk * 1.5 : signal === "SELL" ? price - risk * 1.5 : null,
      takeProfit3: signal === "BUY" ? price + risk * 2 : signal === "SELL" ? price - risk * 2 : null
    }
  };
}

function money(value: number | null | undefined) {
  return value == null ? "—" : value.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

// XAUUSD pip convention used by this dashboard: 1 pip = 0.01 USD.
function goldPips(from: number | null | undefined, to: number | null | undefined) {
  if (from == null || to == null || !Number.isFinite(from) || !Number.isFinite(to)) return null;
  return Math.round(Math.abs(to - from) / 0.01);
}
function pipLabel(from: number | null | undefined, to: number | null | undefined) {
  const value = goldPips(from, to);
  return value == null ? "—" : `${value.toLocaleString("en-US")} pips`;
}

function GoldChart({ candles }: { candles: Candle[] }) {
  const width = 900, height = 300, pad = 12;
  const min = Math.min(...candles.map(c => c.low));
  const max = Math.max(...candles.map(c => c.high));
  const span = max - min || 1;
  const slot = (width - pad * 2) / Math.max(candles.length, 1);
  return <svg viewBox={`0 0 ${width} ${height}`} className="chart" role="img" aria-label="XAUUSD five minute candlestick chart">
    {[0, 1, 2, 3].map(i => <line key={i} x1={0} x2={width} y1={pad + i * (height - pad * 2) / 3} y2={pad + i * (height - pad * 2) / 3} className="gridline" />)}
    {candles.map((c, i) => {
      const x = pad + i * slot + slot / 2;
      const y = (v: number) => height - pad - ((v - min) / span) * (height - pad * 2);
      const up = c.close >= c.open;
      const top = Math.min(y(c.open), y(c.close));
      const body = Math.max(2, Math.abs(y(c.open) - y(c.close)));
      return <g key={c.time} className={up ? "candle-up" : "candle-down"}>
        <line x1={x} x2={x} y1={y(c.high)} y2={y(c.low)} stroke="currentColor" strokeWidth="1.5" />
        <rect x={x - Math.max(2, slot * .29)} y={top} width={Math.max(3, slot * .58)} height={body} rx="1" fill="currentColor" />
      </g>;
    })}
  </svg>;
}

export default function Home() {
  const [market, setMarket] = useState<Market | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [lastRefresh, setLastRefresh] = useState("");
  const [streamStatus, setStreamStatus] = useState("CONNECTING");
  const [liveTick, setLiveTick] = useState<{ mid: number; bid: number; ask: number; dayDiffPercent: number; timestamp: string } | null>(null);
  const lastStreamTickAt = useRef(0);
  const fallbackInFlight = useRef(false);

  const refresh = useCallback(async () => {
    try {
      const response = await fetch("/api/market", { cache: "no-store" });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Market feed unavailable");
      setMarket(data);
      setError("");
      setLastRefresh(new Date().toLocaleTimeString());
    } catch (e) {
      setError(e instanceof Error ? e.message : "Market feed unavailable");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    const connection = new HubConnectionBuilder()
      .withUrl("https://biquote.io/hubs/tick")
      .withAutomaticReconnect()
      .configureLogging(LogLevel.Warning)
      .build();

    const subscribe = async () => {
      await connection.invoke("Subscribe", ["XAUUSD"]);
      await connection.invoke("SubscribeCandles", ["XAUUSD"], "5m");
    };

    connection.on("ReceiveTick", (tick: any) => {
      if (!active || tick?.symbol !== "XAUUSD" || !Number.isFinite(Number(tick.mid))) return;
      lastStreamTickAt.current = Date.now();
      const price = Number(tick.mid);
      const bid = Number(tick.bid);
      const ask = Number(tick.ask);
      const receivedAt = tick.timestamp || new Date().toISOString();
      setLiveTick({
        mid: price, bid, ask,
        dayDiffPercent: Number(tick.dayDiffPercent ?? 0),
        timestamp: receivedAt
      });
      setMarket(current => current ? {
        ...current,
        // Live ticks update execution prices only; signal decisions come from
        // the server's freshly validated completed-candle analysis.
        signal: current.signal, confidence: current.confidence, levels: current.levels,
        price, bid, ask,
        spread: Number.isFinite(bid) && Number.isFinite(ask) ? ask - bid : Number(tick.spread),
        change: price * Number(tick.dayDiffPercent ?? current.changePercent) / 100,
        changePercent: Number(tick.dayDiffPercent ?? current.changePercent),
        updatedAt: receivedAt,
        quoteAgeSeconds: 0,
        marketState: "open",
        source: tick.source ? `Biquote · ${tick.source}` : "Biquote MT5 market feed"
      } : current);
      setStreamStatus("LIVE");
      setLastRefresh(new Date().toLocaleTimeString());
      setError("");
    });

    connection.on("ReceiveCandle", (candle: any) => {
      if (active && candle?.symbol === "XAUUSD" && candle?.interval === "5m") refresh();
    });

    connection.onreconnected(async () => {
      if (!active) return;
      setStreamStatus("RECONNECTING");
      try {
        await subscribe();
        await refresh();
        setStreamStatus("CONNECTED · WAITING TICK");
      } catch {
        setStreamStatus("DISCONNECTED");
      }
    });

    refresh();
    const refreshTimer = window.setInterval(refresh, 60_000);

    // SignalR ticks update the price immediately. If no tick arrives for 1.5s,
    // use a lightweight no-cache quote request once per second as a fallback.
    lastStreamTickAt.current = Date.now() - 1500;
    const quoteFallbackTimer = window.setInterval(async () => {
      if (Date.now() - lastStreamTickAt.current < 1500 || fallbackInFlight.current) return;
      fallbackInFlight.current = true;
      try {
        const response = await fetch("/api/quote", { cache: "no-store" });
        const quote = await response.json();
        if (!response.ok) throw new Error(quote.error || "Live quote fallback unavailable");
        const price = Number(quote.mid);
        const bid = Number(quote.bid);
        const ask = Number(quote.ask);
        if (!Number.isFinite(price) || !Number.isFinite(bid) || !Number.isFinite(ask)) return;
        const receivedAt = quote.timestamp || new Date().toISOString();
        const dayDiffPercent = Number(quote.dayDiffPercent ?? 0);
        setLiveTick({ mid: price, bid, ask, dayDiffPercent, timestamp: receivedAt });
        setMarket(current => current ? {
          ...current,
          // Live ticks update execution prices only; signal decisions come from
        // the server's freshly validated completed-candle analysis.
        signal: current.signal, confidence: current.confidence, levels: current.levels,
          price, bid, ask, spread: ask - bid,
          change: price * dayDiffPercent / 100,
          changePercent: dayDiffPercent,
          updatedAt: receivedAt,
          quoteAgeSeconds: Number(quote.quoteAgeSeconds ?? 0),
          marketState: quote.marketState || "unknown",
          source: "Biquote · REST live fallback"
        } : current);
        setStreamStatus("REST FALLBACK");
        setLastRefresh(new Date().toLocaleTimeString());
        setError("");
      } catch {
        // Keep the last verified quote visible while SignalR reconnects.
      } finally {
        fallbackInFlight.current = false;
      }
    }, 500);
    connection.start()
      .then(async () => {
        if (!active) return;
        await subscribe();
        setStreamStatus("CONNECTED · WAITING TICK");
      })
      .catch(() => {
        if (active) {
          setStreamStatus("DISCONNECTED");
          setError("Nuk u lidh dot me transmetimin live te Biquote.");
        }
      });

    connection.onclose(() => {
      if (active) setStreamStatus("DISCONNECTED");
    });

    return () => {
      active = false;
      window.clearInterval(refreshTimer);
      window.clearInterval(quoteFallbackTimer);
      connection.stop();
    };
  }, [refresh]);

  const shownPrice = liveTick?.mid ?? market?.price;
  const shownBid = liveTick?.bid ?? market?.bid;
  const shownAsk = liveTick?.ask ?? market?.ask;
  const trend = liveTick?.dayDiffPercent ?? market?.changePercent ?? 0;
  const signalTone = market?.signal === "BUY" ? "buy" : market?.signal === "SELL" ? "sell" : "wait";
  const updated = useMemo(() => market ? new Date(market.updatedAt).toLocaleTimeString() : "—", [market]);

  return <main className="shell matrix-theme"><MatrixRain /><TouchFx />
    <header className="topbar">
      <a className="brand" href="#"><span className="brand-mark">M</span><span>MADARA<span className="gold-text"> GOLD</span><small>PRECISION MARKET INTELLIGENCE</small></span></a>
      <div className="top-right"><span className="market-status"><i /> {streamStatus === "LIVE" ? "BIQUOTE LIVE" : streamStatus}</span><button className="icon-btn" onClick={refresh} aria-label="Refresh market"><RefreshCw size={17} /></button><div className="avatar">MG</div></div>
    </header>

    <section className="hero">
      <div><div className="eyebrow"><span className="eyebrow-line" /> GOLD MARKET TERMINAL <span className="live-pill"><i /> LIVE</span></div>
        <h1>Gold, in <em>focus.</em></h1><p>Real-time XAUUSD monitoring and rule-based technical signals.</p></div>
      <div className="hero-meta"><span><Clock3 size={14} /> LIVE STREAM · WEBSOCKET</span><span><Wifi size={14} /> {lastRefresh ? `UPDATED ${lastRefresh}` : "CONNECTING..."}</span></div>
    </section>

    {error && <div className="error-banner"><CircleDot size={16} /> {error} <button onClick={refresh}>Retry</button></div>}

    <section className="stats-grid">
      <article className="panel price-panel"><div className="panel-label">GOLD SPOT PRICE <span className="muted">XAU / USD</span></div><div className="price-line"><strong>{shownPrice != null ? money(shownPrice) : loading ? "Loading..." : "Unavailable"}</strong><span className={trend >= 0 ? "positive" : "negative"}>{trend >= 0 ? <ArrowUpRight size={16} /> : <ArrowDownRight size={16} />}{market ? `${trend >= 0 ? "+" : ""}${trend.toFixed(2)}%` : "—"}</span></div><div className="price-foot"><span>USD per troy ounce · Bid {money(shownBid)} / Ask {money(shownAsk)}</span><span>{liveTick ? `Tick ${new Date(liveTick.timestamp).toLocaleTimeString()}` : market ? `Updated ${updated}` : "Waiting for feed"}</span></div></article>
      <article className="panel signal-panel"><div className="panel-label">CURRENT SIGNAL <span className="muted">5M + 15M + 1H</span></div><div className={`signal-value ${signalTone}`}>{market?.signal ?? "—"}</div><div className="signal-foot"><span>{market?.signal === "WAIT" ? "No confirmed setup" : market ? "Technical conditions aligned" : "Awaiting analysis"}</span><span className="signal-icon"><Signal size={19} /></span></div></article>
      <article className="panel confidence-panel"><div className="panel-label">SETUP STRENGTH <span className="muted">RULE SCORE</span></div><div className="confidence-number">{market?.signal === "BUY" || market?.signal === "SELL" ? "PASS" : market ? "WAIT" : "—"}</div><div className="meter"><i style={{ width: `${market?.signal === "BUY" || market?.signal === "SELL" ? 100 : 0}%` }} /></div><div className="price-foot"><span>All rule checks passed · not win probability</span><span>{market?.signal === "WAIT" ? "No setup" : market ? "Confirmed rules" : "Waiting"}</span></div></article>
    </section>

    <section className="content-grid">
      <article className="panel chart-panel"><div className="section-head"><div><div className="panel-label">PRICE ACTION</div><h2>XAUUSD <span>· 5 MIN</span></h2></div><div className="chart-tag"><CandlestickChart size={15} /> CANDLESTICK</div></div>
        {market?.candles?.length ? <GoldChart candles={market.candles} /> : <div className="chart-empty">{loading ? "Connecting to gold market feed..." : "Chart data is temporarily unavailable."}</div>}
        <div className="chart-axis"><span>EARLIER</span><span>5M CANDLES</span><span>LATEST</span></div>
      </article>
      <article className="panel levels-panel"><div className="panel-label">TRADE PLAN <span className="muted">ATR-BASED · 3 TARGETS</span></div><div className="levels-list">
        <div><span>ENTRY PRICE</span><strong>{money(market?.levels.entry)}</strong></div>
        <div><span>STOP LOSS</span><strong className="negative">{money(market?.levels.stopLoss)} <small>· {pipLabel(market?.levels.entry, market?.levels.stopLoss)}</small></strong></div>
        <div><span>TAKE PROFIT 1 · 1R</span><strong className="positive">{money(market?.levels.takeProfit1)} <small>· +{pipLabel(market?.levels.entry, market?.levels.takeProfit1)}</small></strong></div>
        <div><span>TAKE PROFIT 2 · 1.5R</span><strong className="positive">{money(market?.levels.takeProfit2)} <small>· +{pipLabel(market?.levels.entry, market?.levels.takeProfit2)}</small></strong></div>
        <div><span>TAKE PROFIT 3 · 2R</span><strong className="positive">{money(market?.levels.takeProfit3)} <small>· +{pipLabel(market?.levels.entry, market?.levels.takeProfit3)}</small></strong></div>
        <div><span>EXPECTED MOVE · TO TP3</span><strong className="positive">+{pipLabel(market?.levels.entry, market?.levels.takeProfit3)}</strong></div>
        <div><span>SUPPORT</span><strong>{money(market?.levels.support)}</strong></div>
        <div><span>RESISTANCE</span><strong>{money(market?.levels.resistance)}</strong></div>
      </div><div className="risk-note"><ShieldCheck size={16} /> SL/TP use 5M ATR; the plan stays fixed while the same signal remains active. Not guaranteed.</div></article>
    </section>

    <section className="panel indicators-panel"><div className="section-head"><div><div className="panel-label">TECHNICAL INDICATORS</div><h2>Market conditions</h2></div><span className="chart-tag"><Activity size={15} /> LIVE CALCULATION</span></div>
      <div className="indicator-grid">
        <div className="indicator"><span>EMA 9</span><strong>{money(market?.indicators.ema9)}</strong><small>Short trend</small></div>
        <div className="indicator"><span>EMA 21</span><strong>{money(market?.indicators.ema21)}</strong><small>Medium trend</small></div>
        <div className="indicator"><span>EMA 50</span><strong>{money(market?.indicators.ema50)}</strong><small>Trend filter</small></div>\n        <div className="indicator"><span>EMA 200</span><strong>{money(market?.indicators.ema200)}</strong><small>Long-term trend filter</small></div>
        <div className="indicator"><span>RSI 14</span><strong>{market ? market.indicators.rsi14.toFixed(1) : "—"}</strong><small>{market ? market.indicators.rsi14 > 70 ? "Overbought" : market.indicators.rsi14 < 30 ? "Oversold" : "Neutral zone" : "Momentum"}</small></div>
        <div className="indicator"><span>ATR 14</span><strong>{money(market?.indicators.atr14)}</strong><small>5M volatility</small></div>
        <div className="indicator"><span>15M TREND</span><strong>{market?.indicators.trend15m ?? "—"}</strong><small>EMA 21 confirmation</small></div>
        <div className="indicator"><span>1H TREND</span><strong>{market?.indicators.trend1h ?? "—"}</strong><small>EMA 21 / 50 confirmation</small></div>
      </div>
    </section>

    <AdvancedPanel market={market} />

    <footer><span><b>MADARA GOLD</b> · XAUUSD ONLY</span><span><Gauge size={13} /> {market?.source ?? "Biquote feed connecting"}</span><span>FOR INFORMATIONAL USE · NOT FINANCIAL ADVICE</span></footer>
  </main>;
}
