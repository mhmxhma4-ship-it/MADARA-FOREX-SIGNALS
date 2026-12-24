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
- EMA 9 / EMA 21 / EMA 50 and RSI 14
- Rule-based BUY / SELL / WAIT signal
- Indicative entry, stop-loss, take-profit, support and resistance levels
- Responsive black-and-gold interface

## Run locally
```bash
npm install
npm run dev
```

## Deploy
Import this repository into Vercel. No environment variables are required for the public Biquote read feed.

## Important
Signals and levels are educational technical-analysis outputs, not investment advice or guaranteed trade outcomes. A live price stream does not guarantee profitable or timely signals. Verify every quote, spread and trade setup with your broker before making decisions.
