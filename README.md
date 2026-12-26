# MADARA GOLD SIGNALS

Mobile-first XAUUSD market dashboard built with Next.js.

## Market data
- Biquote public market feed for XAUUSD (no API key or signup required)
- Live tick stream through Biquote SignalR hub at `https://biquote.io/hubs/tick`
- 5-minute OHLC candles from Biquote for charting and technical analysis
- REST quote request uses `allowStale=false` so an old quote is not presented as live
- Automatic SignalR reconnect and resubscription

Biquote documents a 15,000 REST requests/minute/IP anonymous quota. Its SignalR tick stream is documented as not counting against that REST limit. The service and upstream market feed can still have outages, market closures, latency, or changes in availability. Quotes are indicative MT5/CFD prices, not exchange-official prices. Confirm prices and spread with your broker.

## Dashboard
- XAUUSD bid, ask and mid price
- Five-minute candlestick chart
- Multi-timeframe confirmation: 5M entry conditions, 15M trend, and 1H EMA 21/50 direction
- EMA 9 / EMA 21 / EMA 50 / EMA 200, RSI 14 and ATR 14
- Rule-based BUY / SELL / WAIT signal; BUY/SELL require matching 15M and 1H direction
- Indicative entry, ATR-based stop-loss, three take-profit targets (1R, 1.5R, 2R), support and resistance
- Responsive black-and-gold interface\n- Advanced structure panel: liquidity sweep, breakout and pullback heuristics\n- Setup quality score and plain-language signal explanation\n- Dashboard risk reminders for spread and daily-loss limits (not connected to broker execution)\n- Local signal journal stored in the browser

## Run locally
```bash
npm install
npm run dev
```

## Deploy
Import this repository into Vercel. No environment variables are required for the public Biquote read feed.

## Important
Signals and levels are educational technical-analysis outputs, not investment advice or guaranteed trade outcomes. A live price stream does not guarantee profitable or timely signals. Multi-timeframe confirmation can reduce signal frequency and may still lag or produce false signals. Economic-calendar/news integration and historical backtesting are not implemented. The signal journal is stored locally in the current browser and is not a verified trade-execution record. M1 and H4 analysis are not included in the live feed yet. Verify every quote, spread and trade setup with your broker before making decisions.
