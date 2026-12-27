import http from "node:http";

const TOKEN = process.env.TELEGRAM_BOT_TOKEN;
const CHAT_ID = process.env.TELEGRAM_CHAT_ID;
const PORT = Number(process.env.PORT || 3000);
if (!TOKEN || !CHAT_ID) {
  console.error("Missing TELEGRAM_BOT_TOKEN or TELEGRAM_CHAT_ID");
  process.exit(1);
}

let latestTick = null;
let previousSignal = null;
let candles = { "5m": [], "15m": [], "1h": [] };
let lastCandleRefresh = 0;
let lastTelegramAt = 0;
let connected = false;

const server = http.createServer((req, res) => {
  res.writeHead(200, { "content-type": "application/json" });
  res.end(JSON.stringify({ service: "MADARA GOLD signal worker", connected, hasTick: !!latestTick, signal: previousSignal || "INITIALIZING" }));
});
server.listen(PORT, "0.0.0.0", () => console.log("Health server listening on", PORT));

async function getJson(url) {
  const r = await fetch(url, { headers: { Accept: "application/json" }, signal: AbortSignal.timeout(12000) });
  if (!r.ok) throw new Error(`Market request failed: ${r.status}`);
  return r.json();
}
function parseBars(data) {
  return (Array.isArray(data?.bars) ? data.bars : []).map(b => ({
    time: Math.floor(new Date(b.openTime).getTime() / 1000),
    open: Number(b.open), high: Number(b.high), low: Number(b.low), close: Number(b.close)
  })).filter(c => Object.values(c).every(Number.isFinite)).sort((a,b)=>a.time-b.time);
}
async function refreshCandles(force=false) {
  if (!force && Date.now() - lastCandleRefresh < 30000) return;
  const [a,b,c] = await Promise.all([
    getJson("https://biquote.io/api/XAUUSD/ohlc?interval=5m&limit=250"),
    getJson("https://biquote.io/api/XAUUSD/ohlc?interval=15m&limit=120"),
    getJson("https://biquote.io/api/XAUUSD/ohlc?interval=1h&limit=120")
  ]);
  candles = { "5m": parseBars(a), "15m": parseBars(b), "1h": parseBars(c) };
  lastCandleRefresh = Date.now();
}
function ema(v,p) {
  if (!v.length) return 0;
  const k=2/(p+1); let out=v[0];
  for(let i=1;i<v.length;i++) out=v[i]*k+out*(1-k);
  return out;
}
function rsi(v,p=14) {
  if(v.length<=p) return 50;
  let g=0,l=0;
  for(let i=v.length-p;i<v.length;i++){const d=v[i]-v[i-1]; if(d>0)g+=d;else l-=d;}
  if(l===0)return 100;
  const rs=(g/p)/(l/p); return 100-100/(1+rs);
}
function atr(cs,p=14) {
  if(cs.length<p+1)return 0;
  const ranges=cs.slice(-p).map((c,i)=>{
    const prev=cs[cs.length-p+i-1].close;
    return Math.max(c.high-c.low,Math.abs(c.high-prev),Math.abs(c.low-prev));
  });
  return ranges.reduce((s,x)=>s+x,0)/ranges.length;
}
function getTickPrice(t) {
  const x=t?.data ?? t?.tick ?? t;
  const mid=Number(x?.mid ?? x?.price ?? x?.last);
  const bid=Number(x?.bid), ask=Number(x?.ask);
  if(!Number.isFinite(mid)||mid<=0)return null;
  return { mid, bid, ask, spread:Number.isFinite(bid)&&Number.isFinite(ask)?ask-bid:Number(x?.spread), timestamp:x?.timestamp||new Date().toISOString() };
}
function evaluate(t) {
  const c=candles["5m"], c15=candles["15m"], c1=candles["1h"];
  if(c.length<30||c15.length<30||c1.length<30)throw new Error("Waiting for enough market candles");
  const closes=c.map(x=>x.close), v15=c15.map(x=>x.close), v1=c1.map(x=>x.close);
  const fast=ema(closes.slice(-80),9), medium=ema(closes.slice(-100),21), long=ema(closes.slice(-200),200);
  const momentum=rsi(closes), volatility=atr(c);
  const trend15=ema(v15.slice(-100),21), trend1f=ema(v1.slice(-100),21), trend1s=ema(v1.slice(-100),50);
  const bull15=v15.at(-1)>trend15, bear15=v15.at(-1)<trend15, bull1=trend1f>trend1s, bear1=trend1f<trend1s;
  const spread=t.spread, spreadHigh=Number.isFinite(spread)&&volatility>0&&spread>volatility*.2;
  const buy=!spreadHigh&&fast>medium&&t.mid>long&&momentum>=52&&momentum<70&&bull15&&bull1;
  const sell=!spreadHigh&&fast<medium&&t.mid<long&&momentum<=48&&momentum>30&&bear15&&bear1;
  const signal=buy?"BUY":sell?"SELL":"WAIT";
  if(signal==="WAIT"||!Number.isFinite(volatility)||volatility<=0) return { signal, price:t.mid, rsi:momentum, spread, atr:volatility };
  // Volatility-based levels: a narrow pullback entry zone, protective stop, and four staged targets.
  const zoneWidth=Math.max(volatility*0.20, Number.isFinite(spread)?spread*2:0.01);
  const riskDistance=Math.max(volatility*1.20, Number.isFinite(spread)?spread*4:0.01);
  const entryLow=signal==="BUY"?t.mid-zoneWidth:t.mid;
  const entryHigh=signal==="BUY"?t.mid:t.mid+zoneWidth;
  const entry=(entryLow+entryHigh)/2;
  const stop=signal==="BUY"?entryLow-riskDistance:entryHigh+riskDistance;
  const risk=Math.abs(entry-stop);
  const targets=signal==="BUY"
    ? [0.8,1.2,1.6,2.2].map(r=>entry+risk*r)
    : [0.8,1.2,1.6,2.2].map(r=>entry-risk*r);
  return { signal, price:t.mid, rsi:momentum, spread, atr:volatility, entryLow, entryHigh, stop, targets };
}
function formatSignalMessage(result) {
  const side=result.signal;
  const icon=side==="BUY"?"🟢":"🔴";
  const fmt=n=>Number(n).toFixed(2);
  return [
    "👑 <b>MADARA GOLD | VIP PREMIUM</b>",
    "",
    `${icon} <b>GOLD ${side}</b>`,
    `<b>ENTRY ZONE:</b> ${fmt(result.entryLow)} – ${fmt(result.entryHigh)}`,
    "",
    `🛑 <b>STOP LOSS:</b> ${fmt(result.stop)}`,
    "",
    "<b>TAKE PROFIT</b>",
    `🎯 TP1 @ ${fmt(result.targets[0])}`,
    `🎯 TP2 @ ${fmt(result.targets[1])}`,
    `🎯 TP3 @ ${fmt(result.targets[2])}`,
    `🎯 TP4 @ ${fmt(result.targets[3])}`,
    "",
    `📊 RSI(14): ${result.rsi.toFixed(1)} | ATR(14): ${fmt(result.atr)}`,
    "⚠️ Enter slowly within the zone. Do not over-leverage.",
    "",
    "<i>MADARA GOLD • XAUUSD SIGNALS</i>"
  ].join("\n");
}
async function sendTelegram(message) {
  const r=await fetch(`https://api.telegram.org/bot${TOKEN}/sendMessage`,{
    method:"POST",headers:{"content-type":"application/json"},
    body:JSON.stringify({chat_id:CHAT_ID,text:message,parse_mode:"HTML",disable_web_page_preview:true}),
    signal:AbortSignal.timeout(10000)
  });
  const data=await r.json();
  if(!r.ok||!data.ok)throw new Error(data.description||"Telegram send failed");
}
async function telegramApi(method, body) {
  const r = await fetch(`https://api.telegram.org/bot${TOKEN}/${method}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(35000)
  });
  const data = await r.json();
  if (!r.ok || !data.ok) throw new Error(data.description || `Telegram ${method} failed`);
  return data.result;
}
const OWNER_TELEGRAM_ID = String(process.env.OWNER_TELEGRAM_ID || CHAT_ID);

async function showAdminMenu(chatId) {
  await telegramApi("sendMessage", {
    chat_id: chatId,
    text: "🟢 <b>MADARA GOLD ADMIN</b>\\nZgjidh drejtimin e test notification. Vetem pronari mund t'i dergoje; testet nuk jane sinjale reale.",
    parse_mode: "HTML",
    reply_markup: {
      inline_keyboard: [[
        { text: "🟢 TEST BUY", callback_data: "madara_test_buy" },
        { text: "🔴 TEST SELL", callback_data: "madara_test_sell" }
      ]]
    }
  });
}

async function runNotificationTest(chatId, side) {
  const isBuy = side === "BUY";
  const entryLow = isBuy ? 3620.0 : 3612.5;
  const entryHigh = isBuy ? 3627.0 : 3620.0;
  const stop = isBuy ? 3612.5 : 3627.0;
  const targets = isBuy ? [3630, 3632, 3635, 3639] : [3610, 3608, 3605, 3601];
  const fmt = value => Number(value).toFixed(1);
  const message = [
    "👑 <b>MADARA GOLD | VIP PREMIUM</b>",
    "",
    `🧪 ${isBuy ? "🟢" : "🔴"} <b>TEST GOLD ${side} — XAUUSD</b>`,
    "",
    `<b>ENTRY ZONE:</b> ${fmt(entryLow)} – ${fmt(entryHigh)}`,
    "",
    `🛑 <b>STOP LOSS:</b> ${fmt(stop)}`,
    "",
    "<b>TAKE PROFIT</b>",
    `🎯 TP1 @ ${fmt(targets[0])}`,
    `🎯 TP2 @ ${fmt(targets[1])}`,
    `🎯 TP3 @ ${fmt(targets[2])}`,
    `🎯 TP4 @ ${fmt(targets[3])}`,
    "",
    "⚠️ Enter slowly within the zones. Don't over-leverage.",
    "",
    "🧪 <b>TEST ONLY — NOT A REAL TRADING SIGNAL</b>"
  ].join("\\n");
  await telegramApi("sendMessage", { chat_id: chatId, text: message, parse_mode: "HTML", disable_web_page_preview: true });
}
async function pollTelegramCommands() {
  let offset = -1;
  let initialized = false;
  while (true) {
    try {
      const updates = await telegramApi("getUpdates", { offset, timeout: 25, allowed_updates: ["message", "callback_query"] });
      if (!initialized) { offset = updates.length ? updates[updates.length - 1].update_id + 1 : 0; initialized = true; continue; }
      for (const update of updates) {
        offset = update.update_id + 1;
        const chatId = String(update.message?.chat?.id ?? update.callback_query?.message?.chat?.id ?? "");
        const userId = String(update.message?.from?.id ?? update.callback_query?.from?.id ?? "");
        if (chatId !== String(CHAT_ID) || userId !== OWNER_TELEGRAM_ID) continue;
        const text = update.message?.text || "";
        if (text === "/start" || text === "/admin" || text === "/test") {
          await showAdminMenu(chatId);
        }
        if (update.callback_query?.data === "madara_test_buy" || update.callback_query?.data === "madara_test_sell") {
          const side = update.callback_query.data === "madara_test_buy" ? "BUY" : "SELL";
          await telegramApi("answerCallbackQuery", { callback_query_id: update.callback_query.id, text: `Po dergoj TEST ${side}...` });
          await runNotificationTest(chatId, side);
        }
      }
    } catch (e) {
      console.error("Telegram command polling:", e.message);
      await new Promise(resolve => setTimeout(resolve, 5000));
    }
  }
}
const DASHBOARD_API_URL = (process.env.DASHBOARD_API_URL || "https://madara-forex-signals-8kgjrqnrx-keli-leli.vercel.app").replace(/\/$/, "");
let dashboardPreviousSignal = null;
let dashboardPlan = null;

function evaluateDashboard(market) {
  const price=Number(market.price), bid=Number(market.bid), ask=Number(market.ask);
  const ind=market.indicators || {};
  const {ema9,ema21,ema50,ema200,rsi14,atr14,trend15m,trend1h}=ind;
  const longTermEma=Number(ema200 ?? ema50);
  const spread=Number.isFinite(bid)&&Number.isFinite(ask)?ask-bid:Number(market.spread ?? 0);
  const spreadTooHigh=Number(atr14)>0&&spread>Number(atr14)*0.2;
  const bullish=!spreadTooHigh&&Number(ema9)>Number(ema21)&&price>longTermEma&&Number(rsi14)>=52&&Number(rsi14)<70&&trend15m==="BULLISH"&&trend1h==="BULLISH";
  const bearish=!spreadTooHigh&&Number(ema9)<Number(ema21)&&price<longTermEma&&Number(rsi14)<=48&&Number(rsi14)>30&&trend15m==="BEARISH"&&trend1h==="BEARISH";
  const signal=bullish?"BUY":bearish?"SELL":"WAIT";
  const risk=Math.max(Number(atr14)*1.5,spread*3);
  if(signal==="WAIT"||!Number.isFinite(price)||!Number.isFinite(risk)||risk<=0) return {signal,price,rsi:Number(rsi14),atr:Number(atr14),spread};
  // Same entry/SL/TP1-TP3 calculation as the live dashboard.
  const entry=price;
  const stop=signal==="BUY"?price-risk:price+risk;
  const targets=signal==="BUY"
    ? [risk,risk*1.5,risk*2,risk*2.5].map(x=>price+x)
    : [risk,risk*1.5,risk*2,risk*2.5].map(x=>price-x);
  return {signal,price,entryLow:entry,entryHigh:entry,stop,targets,rsi:Number(rsi14),atr:Number(atr14),spread};
}

async function pollDashboard() {
  while(true) {
    try {
      const response=await fetch(`${DASHBOARD_API_URL}/api/market`, {
        headers:{Accept:"application/json","Cache-Control":"no-cache"},
        signal:AbortSignal.timeout(12000),
        cache:"no-store"
      });
      const market=await response.json();
      if(!response.ok) throw new Error(market.error || `Dashboard API returned ${response.status}`);
      if(market.symbol!=="XAUUSD" || !market.indicators) throw new Error("Dashboard API returned incomplete XAUUSD data");
      const result=evaluateDashboard(market);
      if(dashboardPreviousSignal===null) {
        dashboardPreviousSignal=result.signal;
        console.log("Dashboard signal baseline:",result.signal,"price:",result.price);
      } else if(result.signal!==dashboardPreviousSignal) {
        const previous=dashboardPreviousSignal;
        if(previous==="BUY"||previous==="SELL") {
          await sendTelegram(`🔒 <b>MADARA GOLD | VIP PREMIUM — CLOSE</b>\\nXAUUSD: ${result.price.toFixed(2)}\\nPrevious: ${previous}\\nNew status: ${result.signal}`);
        }
        if(result.signal==="BUY"||result.signal==="SELL") {
          await sendTelegram(formatSignalMessage(result));
        }
        dashboardPreviousSignal=result.signal;
        console.log("Dashboard signal changed:",previous,"=>",result.signal);
      }
      connected=true;
      latestTick={mid:result.price,timestamp:market.updatedAt};
    } catch(e) {
      connected=false;
      console.error("Dashboard signal sync:",e.message);
    }
    await new Promise(resolve=>setTimeout(resolve,5000));
  }
}

void pollTelegramCommands();
void pollDashboard();
