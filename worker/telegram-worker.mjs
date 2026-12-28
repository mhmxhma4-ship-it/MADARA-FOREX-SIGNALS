import http from "node:http";

const TOKEN = process.env.TELEGRAM_BOT_TOKEN;
const CHAT_ID = process.env.TELEGRAM_CHAT_ID;
const PORT = Number(process.env.PORT || 3000);
const OWNER_TELEGRAM_ID = String(process.env.OWNER_TELEGRAM_ID || CHAT_ID);
const DEFAULT_DASHBOARD_URL = "https://madara-forex-signals-bvlwcc2jm-keli-leli.vercel.app";
function resolveDashboardOrigin(value) {
  const raw = String(value || DEFAULT_DASHBOARD_URL).trim();
  const candidate = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
  try {
    const parsed = new URL(candidate);
    if (!["http:", "https:"].includes(parsed.protocol) || !parsed.hostname) throw new Error("Unsupported dashboard URL");
    return parsed.origin;
  } catch {
    console.error("Invalid DASHBOARD_API_URL; using the configured production dashboard origin.");
    return DEFAULT_DASHBOARD_URL;
  }
}
const DASHBOARD_API_URL = resolveDashboardOrigin(process.env.DASHBOARD_API_URL);
const POLL_INTERVAL_MS = Math.max(2000, Number(process.env.POLL_INTERVAL_MS || 2000));

if (!TOKEN || !CHAT_ID) {
  console.error("Missing TELEGRAM_BOT_TOKEN or TELEGRAM_CHAT_ID");
  process.exit(1);
}

let connected = false;
let latestSignal = "INITIALIZING";
let latestPrice = null;
let lastSuccessfulSignal = null;

const server = http.createServer((_req, res) => {
  res.writeHead(200, { "content-type": "application/json", "cache-control": "no-store" });
  res.end(JSON.stringify({
    service: "MADARA GOLD signal worker",
    connected,
    signal: latestSignal,
    price: latestPrice,
    sender: "dashboard-api"
  }));
});
server.listen(PORT, "0.0.0.0", () => console.log("Health server listening on", PORT));

async function telegramApi(method, body) {
  const response = await fetch(`https://api.telegram.org/bot${TOKEN}/${method}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(35000)
  });
  const data = await response.json();
  if (!response.ok || !data.ok) throw new Error(data.description || `Telegram ${method} failed`);
  return data.result;
}

async function sendTelegram(message) {
  await telegramApi("sendMessage", {
    chat_id: CHAT_ID,
    text: message,
    parse_mode: "HTML",
    disable_web_page_preview: true
  });
}

function formatSignalMessage(market) {
  const side = market.signal;
  const levels = market.levels;
  const indicators = market.indicators || {};
  const fmt = value => Number(value).toFixed(2);
  const isBuy = side === "BUY";
  const icon = isBuy ? "🟢" : "🔴";
  const title = isBuy ? "GOLD BUY" : "GOLD SELL";
  return [
    "👑 <b>MADARA GOLD</b>",
    "⚜️ <i>VIP PREMIUM SIGNAL</i>",
    "━━━━━━━━━━━━━━━━━━",
    `${icon} <b>${title} | XAUUSD</b>`,
    "",
    "📍 <b>TRADE SETUP</b>",
    `💰 ENTRY  <code>${fmt(levels.entry)}</code>`,
    `🛑 STOP LOSS  <code>${fmt(levels.stopLoss)}</code>`,
    "",
    "🎯 <b>TAKE PROFIT TARGETS</b>",
    `🥇 TP1  <code>${fmt(levels.takeProfit1)}</code>`,
    `🥈 TP2  <code>${fmt(levels.takeProfit2)}</code>`,
    `🥉 TP3  <code>${fmt(levels.takeProfit3)}</code>`,
    "",
    "━━━━━━━━━━━━━━━━━━",
    `📊 RSI(14): <code>${Number(indicators.rsi14).toFixed(1)}</code>  |  ATR(14): <code>${fmt(indicators.atr14)}</code>`,
    `💹 BID: <code>${fmt(market.bid)}</code>  |  ASK: <code>${fmt(market.ask)}</code>`,
    `↔️ SPREAD: <code>${fmt(market.spread)}</code>`,
    "",
    "⚜️ <b>TRADE SMART • WIN BIG</b>",
    "<i>MADARA GOLD | XAUUSD SIGNALS</i>"
  ].join("\n");
}

function validateMarket(market) {
  if (!market || market.symbol !== "XAUUSD") throw new Error("Dashboard returned invalid symbol/data");
  if (!["BUY", "SELL", "WAIT"].includes(market.signal)) throw new Error("Dashboard returned an invalid signal");
  const price = Number(market.price);
  const bid = Number(market.bid);
  const ask = Number(market.ask);
  const spread = Number(market.spread);
  const quoteAge = Number(market.quoteAgeSeconds);
  if (![price, bid, ask, spread, quoteAge].every(Number.isFinite)) throw new Error("Dashboard quote is incomplete");
  if (price <= 0 || bid <= 0 || ask <= bid || spread < 0) throw new Error("Dashboard BID/ASK is invalid");
  if (quoteAge < 0 || quoteAge > 30) throw new Error("Dashboard quote is stale");
  if (!market.updatedAt || !Number.isFinite(Date.parse(market.updatedAt))) throw new Error("Dashboard timestamp is missing or invalid");
  if (Date.now() - Date.parse(market.updatedAt) > 30000) throw new Error("Dashboard timestamp is stale");
  if (market.signal === "BUY" || market.signal === "SELL") {
    const levels = market.levels || {};
    const required = [levels.entry, levels.stopLoss, levels.takeProfit1, levels.takeProfit2, levels.takeProfit3];
    if (!required.every(value => Number.isFinite(Number(value)) && Number(value) > 0)) {
      throw new Error("Dashboard signal levels are incomplete");
    }
    if (!market.indicators || !Number.isFinite(Number(market.indicators.rsi14)) || !Number.isFinite(Number(market.indicators.atr14))) {
      throw new Error("Dashboard indicators are incomplete");
    }
  }
  return market;
}

async function pollDashboard() {
  while (true) {
    try {
      const response = await fetch(`${DASHBOARD_API_URL}/api/market`, {
        headers: { Accept: "application/json", "Cache-Control": "no-cache" },
        signal: AbortSignal.timeout(12000),
        cache: "no-store"
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.error || `Dashboard API returned ${response.status}`);
      const market = validateMarket(payload);
      connected = true;
      latestSignal = market.signal;
      latestPrice = market.price;

      // On startup, send the currently active BUY/SELL once so a fresh signal
      // already visible on the dashboard is not silently skipped.
      if (lastSuccessfulSignal === null) {
        lastSuccessfulSignal = market.signal;
        console.log("Dashboard signal baseline:", market.signal, "price:", market.price);
        if (market.signal === "BUY" || market.signal === "SELL") {
          await sendTelegram(formatSignalMessage(market));
          console.log("Telegram startup signal sent:", market.signal, "price:", market.price);
        }
      } else if (market.signal !== lastSuccessfulSignal) {
        const previous = lastSuccessfulSignal;
        // Only BUY/SELL signals are sent. WAIT and CLOSE notifications are never sent.
        if (market.signal === "BUY" || market.signal === "SELL") {
          await sendTelegram(formatSignalMessage(market));
          console.log("Telegram signal sent:", market.signal, "price:", market.price);
        } else {
          console.log("Dashboard returned WAIT; no Telegram message sent.");
        }
        lastSuccessfulSignal = market.signal;
        console.log("Dashboard signal changed:", previous, "=>", market.signal);
      }
    } catch (error) {
      connected = false;
      console.error("Dashboard signal sync:", error.message);
    }
    await new Promise(resolve => setTimeout(resolve, POLL_INTERVAL_MS));
  }
}

async function showAdminMenu(chatId) {
  await telegramApi("sendMessage", {
    chat_id: chatId,
    text: "🟢 <b>MADARA GOLD ADMIN</b>\nZgjidh drejtimin e test notification. Vetem pronari mund t'i dergoje; testet nuk jane sinjale reale.",
    parse_mode: "HTML",
    reply_markup: {
      inline_keyboard: [[
        { text: "🟢 TEST BUY", callback_data: "madara_test_buy" },
        { text: "🔴 TEST SELL", callback_data: "madara_test_sell" }
      ]]
    }
  });
}

async function runNotificationTest(side) {
  const isBuy = side === "BUY";
  const entry = isBuy ? 3623.5 : 3616.25;
  const stop = isBuy ? 3612.5 : 3627;
  const targets = isBuy ? [3630, 3632, 3635] : [3610, 3608, 3605];
  const fmt = value => Number(value).toFixed(2);
  const icon = isBuy ? "🟢" : "🔴";
  const message = [
    "👑 <b>MADARA GOLD</b>",
    "⚜️ <i>VIP PREMIUM SIGNAL</i>",
    "━━━━━━━━━━━━━━━━━━",
    `🧪 ${icon} <b>TEST GOLD ${side} | XAUUSD</b>`,
    "",
    "📍 <b>TRADE SETUP</b>",
    `💰 ENTRY  <code>${fmt(entry)}</code>`,
    `🛑 STOP LOSS  <code>${fmt(stop)}</code>`,
    "",
    "🎯 <b>TAKE PROFIT TARGETS</b>",
    `🥇 TP1  <code>${fmt(targets[0])}</code>`,
    `🥈 TP2  <code>${fmt(targets[1])}</code>`,
    `🥉 TP3  <code>${fmt(targets[2])}</code>`,
    "",
    "━━━━━━━━━━━━━━━━━━",
    "🧪 <b>TEST ONLY — NOT A REAL TRADING SIGNAL</b>",
    "⚜️ <i>MADARA GOLD | XAUUSD SIGNALS</i>"
  ].join("\n");
  await telegramApi("sendMessage", { chat_id: CHAT_ID, text: message, parse_mode: "HTML", disable_web_page_preview: true });
}

async function pollTelegramCommands() {
  let offset = 0;
  let initialized = false;
  while (true) {
    try {
      const updates = await telegramApi("getUpdates", { offset, timeout: 25, allowed_updates: ["message", "callback_query"] });
      if (!initialized) {
        offset = updates.length ? updates[updates.length - 1].update_id + 1 : 0;
        initialized = true;
        continue;
      }
      for (const update of updates) {
        offset = update.update_id + 1;
        const chatId = String(update.message?.chat?.id ?? update.callback_query?.message?.chat?.id ?? "");
        const chatType = update.message?.chat?.type ?? update.callback_query?.message?.chat?.type ?? "";
        const userId = String(update.message?.from?.id ?? update.callback_query?.from?.id ?? "");

        // Admin commands are accepted only from the owner's private chat.
        // CHAT_ID remains the signal destination and may be a channel ID.
        if (chatType !== "private" || userId !== OWNER_TELEGRAM_ID || chatId !== OWNER_TELEGRAM_ID) {
          console.log("Ignored non-owner or non-private Telegram command/update.");
          continue;
        }

        const command = update.message?.text || "";
        if (command === "/start" || command === "/admin" || command === "/test") {
          await showAdminMenu(chatId);
          console.log("Admin menu sent to owner private chat.");
        }
        if (update.callback_query?.data === "madara_test_buy" || update.callback_query?.data === "madara_test_sell") {
          const side = update.callback_query.data === "madara_test_buy" ? "BUY" : "SELL";
          await telegramApi("answerCallbackQuery", { callback_query_id: update.callback_query.id, text: `Po dergoj TEST ${side} ne kanal...` });
          await runNotificationTest(side);
          console.log("Test notification sent to configured channel:", side);
        }
      }
    } catch (error) {
      console.error("Telegram command polling:", error.message);
      await new Promise(resolve => setTimeout(resolve, 5000));
    }
  }
}

void pollTelegramCommands();
void pollDashboard();
