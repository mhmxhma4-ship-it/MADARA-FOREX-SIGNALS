# MADARA GOLD SIGNALS

Mobile-first XAUUSD-only live market dashboard built with Next.js.

## Features
- XAUUSD spot feed via Yahoo Finance chart endpoint
- Five-minute candlestick chart
- EMA 9 / EMA 21 / EMA 50 and RSI 14
- Rule-based BUY / SELL / WAIT signal
- Indicative entry, stop-loss, take-profit, support and resistance levels
- Automatic refresh every 30 seconds
- Responsive black-and-gold interface

## Run locally
```bash
npm install
npm run dev
```

## Deploy
Import this repository into Vercel. No environment variables are required for the initial market feed.

## Important
Signals and levels are educational technical-analysis outputs, not investment advice or guaranteed trade outcomes. Market data availability and latency depend on the upstream provider. Verify prices with your broker before making decisions.
