import { HubConnectionBuilder, LogLevel, HttpTransportType } from "@microsoft/signalr";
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
async function showAdminMenu(chatId) {
  await telegramApi("sendMessage", {
    chat_id: chatId,
    text: "🟢 <b>MADARA GOLD ADMIN</b>\\nZgjidh nje test per njoftimet. Keto jane vetem simulime, nuk jane sinjale reale.",
    parse_mode: "HTML",
    reply_markup: { inline_keyboard: [[{ text: "🧪 TEST NOTIFICATIONS", callback_data: "madara_test_notifications" }]] }
  });
}
async function runNotificationTest(chatId) {
  const stamp = new Date().toISOString();
  const messages = [
    "🧪 🟢 <b>TEST BUY — XAUUSD</b>\\nKy eshte vetem test i Telegramit. Nuk eshte sinjal real dhe nuk hap trade.",
    "🧪 🔴 <b>TEST SELL — XAUUSD</b>\\nKy eshte vetem test i Telegramit. Nuk eshte sinjal real dhe nuk hap trade.",
    "🧪 ⚪ <b>TEST CLOSE — XAUUSD</b>\\nKy eshte vetem test i Telegramit. Nuk eshte mbyllje e nje trade real."
  ];
  for (const message of messages) {
    await telegramApi("sendMessage", { chat_id: chatId, text: message, parse_mode: "HTML" });
  }
  await telegramApi("sendMessage", { chat_id: chatId, text: `✅ <b>TESTI PERFUNDOI</b>\\n3 njoftime prove u derguan.\\n<code>${stamp}</code>`, parse_mode: "HTML" });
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
        if (chatId !== String(CHAT_ID) || userId !== String(CHAT_ID)) continue;
        const text = update.message?.text || "";
        if (text === "/start" || text === "/admin" || text === "/test") {
          await showAdminMenu(chatId);
        }
        if (update.callback_query?.data === "madara_test_notifications") {
          await telegramApi("answerCallbackQuery", { callback_query_id: update.callback_query.id, text: "Po dergoj testet..." });
          await runNotificationTest(chatId);
        }
      }
    } catch (e) {
      console.error("Telegram command polling:", e.message);
      await new Promise(resolve => setTimeout(resolve, 5000));
    }
  }
}
async function processTick(raw) {
  const t=getTickPrice(raw); if(!t)return;
  latestTick=t;
  try {
    await refreshCandles();
    const result=evaluate(t);
    if(previousSignal===null){previousSignal=result.signal;console.log("Initial signal baseline:",result.signal);return;}
    if(result.signal===previousSignal)return;
    const old=previousSignal;
    if(old==="BUY"||old==="SELL"){
      await sendTelegram(`🔒 <b>MADARA GOLD — CLOSE</b>\nXAUUSD: ${t.mid.toFixed(2)}\nPrevious: ${old}\nNew status: ${result.signal}`);
    }
    if(result.signal==="BUY"||result.signal==="SELL"){
      await sendTelegram(formatSignalMessage(result));
    }
    previousSignal=result.signal;
    lastTelegramAt=Date.now();
    console.log("Signal changed:",old,"=>",result.signal);
  } catch(e) { console.error("Tick processing:",e.message); }
}

async function start() {
  const connection=new HubConnectionBuilder().withUrl("https://biquote.io/hubs/tick", { transport: HttpTransportType.ServerSentEvents | HttpTransportType.LongPolling }).withAutomaticReconnect().configureLogging(LogLevel.Warning).build();
  connection.on("ReceiveTick", raw => { void processTick(raw); });
  connection.onreconnected(async()=>{connected=true;console.log("Biquote reconnected");try{await connection.invoke("Subscribe",["XAUUSD"]);await refreshCandles(true);}catch(e){console.error("Biquote resubscribe failed:",e.message);}});
  connection.onclose(()=>{connected=false;console.error("Biquote connection closed; reconnecting...");setTimeout(()=>void start(),5000);});
  try {
    await connection.start(); connected=true;
    await connection.invoke("Subscribe",["XAUUSD"]);
    await refreshCandles(true);
    console.log("Subscribed to XAUUSD live ticks");
  } catch(e) {
    connected=false; console.error("Biquote connect failed:",e.message);
    try{await connection.stop();}catch{}
    setTimeout(()=>void start(),5000);
  }
}
void pollTelegramCommands();
void start();
