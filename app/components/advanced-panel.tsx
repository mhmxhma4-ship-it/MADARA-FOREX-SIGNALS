"use client";

import { useEffect, useMemo, useState } from "react";
import { Activity, AlertTriangle, BookOpen, BrainCircuit, CalendarClock, ShieldCheck, Waves } from "lucide-react";

type Candle = { time: number; open: number; high: number; low: number; close: number };
type Props = {
  market: {
    signal: "BUY" | "SELL" | "WAIT";
    confidence: number;
    price: number;
    spread?: number;
    indicators: { ema9: number; ema21: number; ema50: number; ema200?: number; rsi14: number; atr14: number; trend15m: string; trend1h: string };
    levels: { entry: number | null; stopLoss: number | null; takeProfit1: number | null; takeProfit2: number | null; takeProfit3: number | null; support: number; resistance: number };
    candles: Candle[];
    updatedAt: string;
    marketState?: string;
    quoteAgeSeconds?: number;
    newsGuard?: { status: "CLEAR" | "BLOCKED" | "UNAVAILABLE"; reason: string; blocked: boolean; activeEvent?: { title: string; impact: string; ts: number; minutesUntil: number } | null; error?: string | null };
  } | null;
};

type JournalEntry = { key: string; signal: string; price: number; time: string; confidence: number };
type NewsEvent = { ts: number; time: string; currency: string; impact: "high" | "medium"; title: string; forecast?: string; previous?: string; actual?: string; status?: string; confidence?: string };

const fmt = (v?: number | null) => v == null || !Number.isFinite(v) ? "—" : v.toFixed(2);

export default function AdvancedPanel({ market }: Props) {
  const [journal, setJournal] = useState<JournalEntry[]>([]);
  const [maxSpread, setMaxSpread] = useState("0.50");
  const [dailyLoss, setDailyLoss] = useState("2");
  const [protectionOn, setProtectionOn] = useState(true);
  const [news, setNews] = useState<NewsEvent[]>([]);
  const [newsError, setNewsError] = useState("");
  const [newsUpdated, setNewsUpdated] = useState("");
  const [newsLoading, setNewsLoading] = useState(true);

  useEffect(() => {
    let active = true;
    const loadNews = async () => {
      try {
        const response = await fetch("/api/news", { cache: "no-store" });
        const data = await response.json();
        if (!response.ok) throw new Error(data?.error || "Economic calendar unavailable");
        if (active) {
          setNews(Array.isArray(data.events) ? data.events : []);
          setNewsError("");
          setNewsUpdated(new Date().toLocaleTimeString());
        }
      } catch (error) {
        if (active) setNewsError(error instanceof Error ? error.message : "Economic calendar unavailable");
      } finally {
        if (active) setNewsLoading(false);
      }
    };
    loadNews();
    const timer = window.setInterval(loadNews, 2 * 60 * 1000);
    return () => { active = false; window.clearInterval(timer); };
  }, []);

  useEffect(() => {
    try { setJournal(JSON.parse(localStorage.getItem("madara-gold-journal") || "[]")); } catch { setJournal([]); }
  }, []);

  useEffect(() => {
    if (!market || market.signal === "WAIT" || !market.price) return;
    const key = `${market.signal}-${market.levels.entry?.toFixed(2) ?? market.price.toFixed(2)}`;
    setJournal(previous => {
      if (previous.some(item => item.key === key)) return previous;
      const next = [{ key, signal: market.signal, price: market.price, time: market.updatedAt, confidence: market.confidence }, ...previous].slice(0, 50);
      try { localStorage.setItem("madara-gold-journal", JSON.stringify(next)); } catch {}
      return next;
    });
  }, [market?.signal, market?.levels.entry, market?.price, market?.updatedAt, market?.confidence]);

  const patterns = useMemo(() => {
    if (!market || market.candles.length < 15) return { sweep: "WAITING FOR DATA", breakout: "WAITING FOR DATA", pullback: "WAITING FOR DATA", score: 0, reasons: ["Nevojiten me shume qirinj per analize."] };
    const bars = market.candles;
    const last = bars[bars.length - 1];
    const prior = bars.slice(-13, -1);
    const priorHigh = Math.max(...prior.map(c => c.high));
    const priorLow = Math.min(...prior.map(c => c.low));
    const sweptLow = last.low < priorLow && last.close > priorLow;
    const sweptHigh = last.high > priorHigh && last.close < priorHigh;
    const sweep = sweptLow ? "BULLISH LIQUIDITY SWEEP" : sweptHigh ? "BEARISH LIQUIDITY SWEEP" : "NO SWEEP";
    const breakout = last.close > priorHigh ? "UPSIDE BREAKOUT" : last.close < priorLow ? "DOWNSIDE BREAKOUT" : "NO BREAKOUT";
    const { ema9, ema21, ema200, rsi14, atr14, trend15m, trend1h } = market.indicators;
    const pullback = market.price > ema21 && last.low <= ema21 && last.close > ema9 ? "BULLISH PULLBACK" : market.price < ema21 && last.high >= ema21 && last.close < ema9 ? "BEARISH PULLBACK" : "NO PULLBACK";
    const bullish = market.signal === "BUY";
    const bearish = market.signal === "SELL";
    const reasons = [
      `EMA 9/21: ${ema9 > ema21 ? "bullish" : ema9 < ema21 ? "bearish" : "neutral"}`,
      `EMA 200: ${ema200 ? (market.price > ema200 ? "price above" : "price below") : "not available"}`,
      `RSI 14: ${rsi14.toFixed(1)}`,
      `15M / 1H: ${trend15m} / ${trend1h}`,
      `ATR 14: ${fmt(atr14)}`,
      `Liquidity: ${sweep}`,
      `Structure: ${breakout}`
    ];
    const checks = [ema9 > ema21 && bullish || ema9 < ema21 && bearish, ema200 ? (bullish ? market.price > ema200 : bearish ? market.price < ema200 : false) : false, bullish ? rsi14 >= 52 && rsi14 < 70 : bearish ? rsi14 <= 48 && rsi14 > 30 : false, bullish ? trend15m === "BULLISH" && trend1h === "BULLISH" : bearish ? trend15m === "BEARISH" && trend1h === "BEARISH" : false, bullish ? sweptLow || breakout === "UPSIDE BREAKOUT" || pullback === "BULLISH PULLBACK" : bearish ? sweptHigh || breakout === "DOWNSIDE BREAKOUT" || pullback === "BEARISH PULLBACK" : false];
    const score = market.signal === "WAIT" ? 0 : Math.round(checks.filter(Boolean).length / checks.length * 100);
    return { sweep, breakout, pullback, score, reasons };
  }, [market]);

  const spreadTooHigh = market?.spread != null && market.spread > Number(maxSpread);
  const stale = market?.quoteAgeSeconds != null && market.quoteAgeSeconds > 30;
  const safety = !market ? "WAITING FOR MARKET" : market.newsGuard?.status === "UNAVAILABLE" ? "NEWS DATA UNAVAILABLE · SIGNALS BLOCKED" : market.newsGuard?.status === "BLOCKED" ? "USD NEWS WINDOW · SIGNALS BLOCKED" : stale ? "STALE PRICE · BLOCK SIGNAL" : spreadTooHigh ? "SPREAD TOO HIGH · BLOCK SIGNAL" : market.signal === "WAIT" ? "NO CONFIRMED SETUP" : protectionOn ? "PROTECTIONS ENABLED" : "SIGNAL READY · REVIEW RISK";

  return <section className="advanced-wrap">
    <div className="advanced-heading"><div><div className="panel-label">MADARA INTELLIGENCE ENGINE</div><h2>Advanced market analysis</h2></div><span className="chart-tag"><BrainCircuit size={15}/> RULE-BASED AI</span></div>
    <div className="advanced-grid">
      <article className="panel advanced-card">
        <div className="advanced-card-title"><Waves size={16}/> MARKET STRUCTURE</div>
        <div className="advanced-row"><span>Liquidity sweep</span><strong>{patterns.sweep}</strong></div>
        <div className="advanced-row"><span>Breakout detection</span><strong>{patterns.breakout}</strong></div>
        <div className="advanced-row"><span>Pullback detection</span><strong>{patterns.pullback}</strong></div>
        <div className="advanced-row"><span>Support / Resistance</span><strong>{fmt(market?.levels.support)} / {fmt(market?.levels.resistance)}</strong></div>
        <div className="advanced-row"><span>Setup quality score</span><strong className={patterns.score >= 80 ? "positive" : "gold-text"}>{patterns.score}/100</strong></div>
        <p className="advanced-note">Ky eshte vleresim teknik i kushteve, jo probabilitet fitimi dhe jo AI qe parashikon tregun.</p>
      </article>
      <article className="panel advanced-card">
        <div className="advanced-card-title"><ShieldCheck size={16}/> RISK & EXECUTION GUARD</div>
        <div className="advanced-row"><span>Signal status</span><strong>{safety}</strong></div>
        <label className="advanced-field">Maximum spread (USD)<input value={maxSpread} onChange={e => setMaxSpread(e.target.value)} inputMode="decimal"/></label>
        <label className="advanced-field">Daily loss limit (%)<input value={dailyLoss} onChange={e => setDailyLoss(e.target.value)} inputMode="decimal"/></label>
        <label className="advanced-toggle"><input type="checkbox" checked={protectionOn} onChange={e => setProtectionOn(e.target.checked)}/> Enable dashboard risk reminders</label>
        <p className="advanced-note">Keto jane kontrolle informuese ne dashboard. Nuk bllokojne urdhra ne MT5 dhe nuk menaxhojne llogarine e brokerit.</p>
      </article>
      <article className="panel advanced-card">
        <div className="advanced-card-title"><CalendarClock size={16}/> USD ECONOMIC CALENDAR <span className="journal-count">{news.length} events</span></div>
        {newsError || market?.newsGuard?.status === "UNAVAILABLE" ? <div className="news-status"><AlertTriangle size={18}/><strong>NEWS DATA UNAVAILABLE · SIGNALS BLOCKED</strong></div> : newsLoading ? <div className="news-status">LOADING ECONOMIC EVENTS...</div> : market?.newsGuard?.status === "BLOCKED" ? <div className="news-status"><AlertTriangle size={18}/><strong>USD NEWS WINDOW · BUY/SELL BLOCKED</strong></div> : <div className="news-status"><ShieldCheck size={18}/><strong>NEWS FILTER ACTIVE · NO BLOCKING EVENT</strong></div>}
        {(newsError || market?.newsGuard?.error) && <p className="advanced-note">{newsError || market?.newsGuard?.error}. Per siguri, sistemi mban WAIT derisa kalendari te verifikohet.</p>}
        {market?.newsGuard?.activeEvent && <div className="advanced-row"><span>ACTIVE PROTECTION</span><strong>{market.newsGuard.activeEvent.title} · {market.newsGuard.activeEvent.minutesUntil >= 0 ? `in ${market.newsGuard.activeEvent.minutesUntil} min` : `${Math.abs(market.newsGuard.activeEvent.minutesUntil)} min ago`}</strong></div>}
        {!newsError && news.slice(0, 7).map((event) => {
          const minutes = Math.round((event.ts * 1000 - Date.now()) / 60000);
          const activeWindow = minutes >= -15 && minutes <= 30;
          return <div className="advanced-row" key={event.ts + event.title}>
            <span>{event.impact.toUpperCase()} · {new Date(event.ts * 1000).toLocaleString()}</span>
            <strong style={{ color: activeWindow ? "#ff6878" : event.impact === "high" ? "#e5bd70" : undefined }}>{event.title}{activeWindow ? " · NEWS WINDOW" : ""}</strong>
          </div>;
        })}
        {!newsError && !newsLoading && news.length === 0 && <p className="advanced-note">Nuk ka lajme USD ne periudhen e zgjedhur.</p>}
        <div className="advanced-row"><span>Last refresh</span><strong>{newsUpdated || "—"} · every 2 min</strong></div>
        <div className="advanced-row"><span>Market quote</span><strong>{market?.marketState?.toUpperCase() ?? "UNKNOWN"}</strong></div>
        <div className="advanced-row"><span>Quote age</span><strong>{market?.quoteAgeSeconds != null ? `${market.quoteAgeSeconds}s` : "—"}</strong></div>
        <p className="advanced-note">Burimi: ShowMyTrades Economic Calendar. Filtri bllokon BUY/SELL 30 minuta para dhe 15 minuta pas lajmeve USD HIGH/MEDIUM. Nese kalendari nuk verifikohet, sinjali mbahet WAIT. Kohet shfaqen sipas ores lokale te pajisjes.</p>
      </article>
      <article className="panel advanced-card">
        <div className="advanced-card-title"><Activity size={16}/> WHY THIS SIGNAL?</div>
        {patterns.reasons.map((reason, i) => <div className="reason-row" key={i}><span>{i + 1}</span>{reason}</div>)}
        <p className="advanced-note">BUY/SELL kerkon konfirmimin e trendit ne timeframe me te larta. Kur kushtet nuk perputhen, rezultati mbetet WAIT.</p>
      </article>
      <article className="panel advanced-card journal-card">
        <div className="advanced-card-title"><BookOpen size={16}/> SIGNAL JOURNAL <span className="journal-count">{journal.length} entries</span></div>
        {journal.length ? journal.slice(0, 8).map(item => <div className="journal-row" key={item.key}><strong className={item.signal === "BUY" ? "positive" : "negative"}>{item.signal}</strong><span>{fmt(item.price)}</span><span>{item.confidence}%</span><time>{new Date(item.time).toLocaleString()}</time></div>) : <p className="advanced-note">Journal do te regjistroje sinjalet e konfirmuara kur te kete te dhena live.</p>}
        <button className="journal-clear" onClick={() => { setJournal([]); try { localStorage.removeItem("madara-gold-journal"); } catch {} }}>Clear journal</button>
      </article>
    </div>
  </section>;
}
