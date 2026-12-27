const API = "https://biquote.io/api";
const TELEGRAM_TOKEN = process.env.TELEGRAM_BOT_TOKEN;
const CHAT_ID = process.env.TELEGRAM_CHAT_ID;
const GITHUB_TOKEN = process.env.GITHUB_TOKEN;
const REPOSITORY = process.env.GITHUB_REPOSITORY;
const VARIABLE_NAME = "MADARA_GOLD_LAST_SIGNAL";

if (!TELEGRAM_TOKEN || !CHAT_ID || !GITHUB_TOKEN || !REPOSITORY) {
  throw new Error("Missing required workflow environment configuration.");
}

async function json(url) {
  const response = await fetch(url, {
    headers: { Accept: "application/json" },
    signal: AbortSignal.timeout(15000),
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(body?.message || body?.error || `Market request failed (${response.status})`);
  }
  return body;
}

function ema(values, period) {
  if (!values.length) return 0;
  const k = 2 / (period + 1);
  let result = values[0];
  for (let i = 1; i < values.length; i++) result = values[i] * k + result * (1 - k);
  return result;
}

function rsi(values, period = 14) {
  if (values.length <= period) return 50;
  let gains = 0;
  let losses = 0;
  for (let i = values.length - period; i < values.length; i++) {
    const change = values[i] - values[i - 1];
    if (change > 0) gains += change;
    else losses -= change;
  }
  if (losses === 0) return 100;
  const rs = (gains / period) / (losses / period);
  return 100 - 100 / (1 + rs);
}

function atr(candles, period = 14) {
  if (candles.length < period + 1) return 0;
  const ranges = candles.slice(-period).map((c, i) => {
    const previous = candles[candles.length - period + i - 1].close;
    return Math.max(c.high - c.low, Math.abs(c.high - previous), Math.abs(c.low - previous));
  });
  return ranges.reduce((sum, value) => sum + value, 0) / ranges.length;
}

function parseCandles(data, intervalSeconds, nowSeconds) {
  const bars = Array.isArray(data?.bars) ? data.bars : [];
  const parsed = bars.map((bar) => ({
    time: Math.floor(new Date(bar.openTime).getTime() / 1000),
    open: Number(bar.open),
    high: Number(bar.high),
    low: Number(bar.low),
    close: Number(bar.close),
  })).filter((c) =>
    Number.isFinite(c.time) && Number.isFinite(c.open) &&
    Number.isFinite(c.high) && Number.isFinite(c.low) && Number.isFinite(c.close) &&
    c.open > 0 && c.low > 0 && c.high >= Math.max(c.open, c.close, c.low) &&
    c.low <= Math.min(c.open, c.close, c.high)
  ).sort((a, b) => a.time - b.time);
  const unique = parsed.filter((c, i) => i === 0 || c.time > parsed[i - 1].time);
  return unique.filter((c) => c.time + intervalSeconds <= nowSeconds);
}

async function getMarketSignal() {
  const [tick, fiveData, fifteenData, hourData] = await Promise.all([
    json(`${API}/XAUUSD?allowStale=false`),
    json(`${API}/XAUUSD/ohlc?interval=5m&limit=250`),
    json(`${API}/XAUUSD/ohlc?interval=15m&limit=120`),
    json(`${API}/XAUUSD/ohlc?interval=1h&limit=120`),
  ]);

  const nowSeconds = Math.floor(Date.now() / 1000);
  const five = parseCandles(fiveData, 5 * 60, nowSeconds);
  const fifteen = parseCandles(fifteenData, 15 * 60, nowSeconds);
  const hour = parseCandles(hourData, 60 * 60, nowSeconds);
  if (five.length < 30) throw new Error("Not enough 5-minute candles.");
  if (fifteen.length < 30 || hour.length < 30) throw new Error("Not enough completed 15-minute or 1-hour candles.");
  const assertFresh = (items, intervalSeconds, label) => {
    const age = nowSeconds - (items.at(-1).time + intervalSeconds);
    if (age < 0 || age > intervalSeconds * 2) throw new Error(`Latest completed ${label} candle is stale.`);
  };
  assertFresh(five, 5 * 60, "5m");
  assertFresh(fifteen, 15 * 60, "15m");
  assertFresh(hour, 60 * 60, "1h");

  const price = Number(tick.mid);
  const bid = Number(tick.bid);
  const ask = Number(tick.ask);
  const age = Number(tick.quoteAgeSeconds);
  if (!Number.isFinite(price) || price <= 0) throw new Error("Invalid XAUUSD quote.");
  if (!Number.isFinite(age) || age < 0 || age > 30) throw new Error("XAUUSD quote is stale or has no verifiable timestamp.");
  if (!Number.isFinite(bid) || !Number.isFinite(ask) || bid <= 0 || ask <= bid) {
    throw new Error("XAUUSD live BID/ASK spread is unavailable or invalid.");
  }

  const closes = five.map(c => c.close);
  const fast = ema(closes.slice(-80), 9);
  const medium = ema(closes.slice(-100), 21);
  const longTerm = ema(closes.slice(-200), 200);
  const momentum = rsi(closes);
  const volatility = atr(five);
  const closes15 = fifteen.map(c => c.close);
  const closes1h = hour.map(c => c.close);
  const trend15 = ema(closes15.slice(-100), 21);
  const trend1hFast = ema(closes1h.slice(-100), 21);
  const trend1hSlow = ema(closes1h.slice(-100), 50);
  const bullish15 = closes15.at(-1) > trend15;
  const bearish15 = closes15.at(-1) < trend15;
  const bullish1h = trend1hFast > trend1hSlow;
  const bearish1h = trend1hFast < trend1hSlow;
  const spread = ask - bid;
  const spreadTooHigh = volatility > 0 && spread > volatility * 0.2;
  const bullish = !spreadTooHigh && fast > medium && price > longTerm &&
    momentum >= 52 && momentum < 70 && bullish15 && bullish1h;
  const bearish = !spreadTooHigh && fast < medium && price < longTerm &&
    momentum <= 48 && momentum > 30 && bearish15 && bearish1h;
  const signal = bullish ? "BUY" : bearish ? "SELL" : "WAIT";
  const confidence = signal === "WAIT" ? 0 : Math.min(90, Math.round(
    60 + Math.min(20, Math.abs(fast - medium) / Math.max(volatility, 0.01) * 5) +
    Math.abs(momentum - 50) * 0.4
  ));
  const risk = Math.max(volatility * 1.5, Number.isFinite(spread) ? spread * 3 : 0);
  return {
    signal, price, confidence, rsi: momentum, spread,
    entry: signal === "WAIT" ? null : price,
    stopLoss: signal === "BUY" ? price - risk : signal === "SELL" ? price + risk : null,
    tp1: signal === "BUY" ? price + risk : signal === "SELL" ? price - risk : null,
    tp2: signal === "BUY" ? price + risk * 1.5 : signal === "SELL" ? price - risk * 1.5 : null,
    tp3: signal === "BUY" ? price + risk * 2 : signal === "SELL" ? price - risk * 2 : null,
    updatedAt: tick.timestamp || new Date().toISOString(),
  };
}

async function telegram(text) {
  const response = await fetch(`https://api.telegram.org/bot${TELEGRAM_TOKEN}/sendMessage`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      chat_id: CHAT_ID,
      text,
      parse_mode: "HTML",
      disable_web_page_preview: true,
    }),
    signal: AbortSignal.timeout(15000),
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok || !result.ok) throw new Error(result.description || "Telegram message failed.");
}

async function getLastSignal() {
  const url = `https://api.github.com/repos/${REPOSITORY}/actions/variables/${VARIABLE_NAME}`;
  const response = await fetch(url, {
    headers: {
      Authorization: `Bearer ${GITHUB_TOKEN}`,
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
    },
  });
  if (response.status === 404) return null;
  const data = await response.json();
  if (!response.ok) throw new Error("Could not read previous signal state.");
  return data.value || null;
}

async function saveLastSignal(signal) {
  const base = `https://api.github.com/repos/${REPOSITORY}/actions/variables`;
  const headers = {
    Authorization: `Bearer ${GITHUB_TOKEN}`,
    Accept: "application/vnd.github+json",
    "Content-Type": "application/json",
    "X-GitHub-Api-Version": "2022-11-28",
  };
  const existing = await fetch(`${base}/${VARIABLE_NAME}`, { headers });
  const method = existing.status === 404 ? "POST" : "PATCH";
  const url = method === "POST" ? base : `${base}/${VARIABLE_NAME}`;
  const response = await fetch(url, {
    method,
    headers,
    body: JSON.stringify({ name: VARIABLE_NAME, value: signal }),
  });
  if (!response.ok) throw new Error("Could not save signal state in GitHub.");
}

function price(value) {
  return value == null ? "—" : Number(value).toFixed(2);
}

function entryMessage(data) {
  const emoji = data.signal === "BUY" ? "🟢" : "🔴";
  return [
    `<b>${emoji} MADARA GOLD — ${data.signal} XAUUSD</b>`,
    "",
    `<b>Entry:</b> ${price(data.entry)}`,
    `<b>Stop Loss:</b> ${price(data.stopLoss)}`,
    `<b>TP1:</b> ${price(data.tp1)}`,
    `<b>TP2:</b> ${price(data.tp2)}`,
    `<b>TP3:</b> ${price(data.tp3)}`,
    "",
    `<b>Confidence:</b> ${data.confidence}%`,
    `<b>RSI 14:</b> ${data.rsi.toFixed(1)}`,
    `<b>Price:</b> ${price(data.price)}`,
    "<i>5M entry + 15M/1H trend confirmation</i>",
    "<i>Technical signal only — verify spread and setup with your broker.</i>",
  ].join("\n");
}

async function main() {
  if (process.env.SEND_TEST === "true") {
    await telegram("✅ <b>MADARA GOLD</b>\nTelegram alerts are connected successfully.");
    console.log("Telegram test message sent.");
    return;
  }

  const data = await getMarketSignal();
  const previous = await getLastSignal();
  const oldSignal = previous === "BUY" || previous === "SELL" ? previous : "WAIT";

  if (oldSignal === data.signal) {
    console.log(`No signal change (${data.signal}); no Telegram alert.`);
    return;
  }

  if (oldSignal !== "WAIT") {
    await telegram(
      `⚪ <b>MADARA GOLD — CLOSE ${oldSignal} XAUUSD</b>\n` +
      `<b>Current price:</b> ${price(data.price)}\n` +
      "<i>Previous setup is no longer valid.</i>"
    );
  }

  if (data.signal === "BUY" || data.signal === "SELL") {
    await telegram(entryMessage(data));
  } else if (oldSignal === "WAIT") {
    console.log("Signal is WAIT; no entry alert.");
  }

  await saveLastSignal(data.signal);
  console.log(`Signal state changed: ${oldSignal} -> ${data.signal}`);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : "Signal monitor failed.");
  process.exitCode = 1;
});
