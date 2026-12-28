# MADARA GOLD SIGNALS

Mobile-first XAUUSD market dashboard built with Next.js.

## Market data
- Biquote public market feed for XAUUSD (no API key or signup required)
- Live tick stream through Biquote SignalR hub at `https://biquote.io/hubs/tick`
- 5-minute OHLC candles from Biquote for charting and technical analysis
- REST quote request uses `allowStale=false` so an old quote is not presented as live
- Automatic SignalR reconnect and resubscription
- A lightweight 1-second REST quote fallback activates only when no SignalR tick arrives for 1.5 seconds

Biquote documents a 15,000 REST requests/minute/IP anonymous quota. Its SignalR tick stream is documented as not counting against that REST limit. The service and upstream market feed can still have outages, market closures, latency, or changes in availability. Quotes are indicative MT5/CFD prices, not exchange-official prices. Confirm prices and spread with your broker.

## Dashboard
- XAUUSD bid, ask and mid price
- Five-minute candlestick chart
- Multi-timeframe confirmation: 5M entry conditions, 15M trend, and 1H EMA 21/50 direction
- EMA 9 / EMA 21 / EMA 50 / EMA 200, RSI 14 and ATR 14
- Rule-based BUY / SELL / WAIT signal; BUY/SELL require matching 15M and 1H direction
- Indicative entry, ATR-based stop-loss, three take-profit targets (1R, 1.5R, 2R), support and resistance
- Responsive black-and-gold interface
- Advanced structure panel: liquidity sweep, breakout and pullback heuristics
- Setup quality score and plain-language signal explanation
- Dashboard risk reminders for spread and daily-loss limits (not connected to broker execution)
- Local signal journal stored in the browser

## Telegram signal worker (Hostless)

The worker reads the dashboard's `/api/market` endpoint and forwards only new BUY/SELL signals. WAIT is not sent. It does not place, modify, or close MT5 orders.

Configure these environment variables in the worker service:

| Variable | Required | Description |
| --- | --- | --- |
| `TELEGRAM_BOT_TOKEN` | Yes | Bot token from BotFather. Keep it secret. |
| `TELEGRAM_CHAT_ID` | Yes | Destination Telegram chat ID. |
| `DASHBOARD_API_URL` | No | Dashboard base URL only, e.g. `https://your-dashboard.vercel.app`. Do not add `/api/market`; the worker appends it. Defaults to the current MADARA GOLD dashboard URL. |
| `OWNER_TELEGRAM_ID` | No | Numeric Telegram user ID allowed to use the worker's test buttons. Defaults to `TELEGRAM_CHAT_ID`; set it explicitly if the destination is a group. |
| `POLL_INTERVAL_MS` | No | Dashboard polling interval in milliseconds; defaults to 5000 and has a 2000 ms minimum. |

Use `node worker/telegram-worker.mjs` as the start command, or build from the included Dockerfile. The platform should provide `PORT`; do not hardcode it. Run exactly one worker instance to avoid duplicate notifications. The worker uses Telegram `getUpdates` for owner test commands, so do not run another poller for the same bot and do not configure a webhook at the same time. Its HTTP health endpoint reports connection state, current dashboard signal, and price.

After changing the dashboard's deployment URL, update `DASHBOARD_API_URL` and restart the worker. A new Vercel deployment does not automatically update the worker's environment.

## Run locally
```bash
npm install
npm run dev
```

## Deploy
Import this repository into Vercel. No environment variables are required for the public Biquote read feed.

## Important
Signals and levels are educational technical-analysis outputs, not investment advice or guaranteed trade outcomes. A live price stream does not guarantee profitable or timely signals. Multi-timeframe confirmation can reduce signal frequency and may still lag or produce false signals. The signal journal is stored locally in the current browser and is not a verified trade-execution record. M1 and H4 analysis are not included in the live feed yet. Verify every quote, spread and trade setup with your broker before making decisions.

Historical research results are a separate process and must not be interpreted as proof of profitability. The research feed is not a substitute for broker-specific execution prices, spread, commission, or swap.
