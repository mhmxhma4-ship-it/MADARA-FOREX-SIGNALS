import fs from "node:fs";
import path from "node:path";

const dir = process.argv[2] || "research-data";
const from = process.argv[3] || "unknown";
const to = process.argv[4] || "unknown";
const MIN_ALIGNMENT_PCT = 99.9;

function readCsv(file) {
  const full = path.join(dir, file);
  if (!fs.existsSync(full)) throw new Error(`Missing dataset: ${full}`);
  const lines = fs.readFileSync(full, "utf8").trim().split(/\r?\n/);
  if (lines.length < 2) throw new Error(`Dataset is empty: ${full}`);
  const headers = lines[0].split(",");
  const index = Object.fromEntries(headers.map((h, i) => [h.trim(), i]));
  for (const key of ["timestamp", "open", "high", "low", "close"]) {
    if (index[key] === undefined) throw new Error(`Missing CSV column ${key}: ${full}`);
  }
  const rows = [];
  let previous = -Infinity;
  let duplicates = 0;
  let invalid = 0;
  for (let i = 1; i < lines.length; i++) {
    const cells = lines[i].split(",");
    const row = Object.fromEntries(["timestamp", "open", "high", "low", "close"].map(k => [k, Number(cells[index[k]])]));
    if (!Object.values(row).every(Number.isFinite) || row.timestamp <= 0 ||
        row.high < Math.max(row.open, row.close, row.low) ||
        row.low > Math.min(row.open, row.close, row.high)) {
      invalid++;
      continue;
    }
    if (row.timestamp === previous) duplicates++;
    if (row.timestamp < previous) throw new Error(`Timestamps are not sorted in ${full}`);
    previous = row.timestamp;
    rows.push(row);
  }
  if (invalid || duplicates) throw new Error(`${full}: invalid=${invalid}, duplicate timestamps=${duplicates}`);
  return rows;
}

function gapStats(rows) {
  const gaps = [];
  for (let i = 1; i < rows.length; i++) gaps.push((rows[i].timestamp - rows[i - 1].timestamp) / 60000);
  gaps.sort((a, b) => a - b);
  return {
    median: gaps[Math.floor(gaps.length * 0.5)] ?? null,
    p99: gaps[Math.min(gaps.length - 1, Math.floor(gaps.length * 0.99))] ?? null,
    max: gaps.at(-1) ?? null
  };
}

const bid = readCsv("xauusd-m1-bid.csv");
const ask = readCsv("xauusd-m1-ask.csv");
const askByTime = new Map(ask.map(row => [row.timestamp, row]));
const bidTimes = new Set(bid.map(row => row.timestamp));
const spreads = [];
let matched = 0;
for (const b of bid) {
  const a = askByTime.get(b.timestamp);
  if (!a) continue;
  const spread = a.close - b.close;
  if (spread < 0) throw new Error(`Ask below bid at ${new Date(b.timestamp).toISOString()}`);
  spreads.push(spread);
  matched++;
}
const bidCoverage = matched / bid.length * 100;
const askMatched = ask.reduce((n, row) => n + (bidTimes.has(row.timestamp) ? 1 : 0), 0);
const askCoverage = askMatched / ask.length * 100;
if (matched < 1000) throw new Error(`Too few aligned bid/ask candles: ${matched}`);
if (bidCoverage < MIN_ALIGNMENT_PCT || askCoverage < MIN_ALIGNMENT_PCT) {
  throw new Error(`BID/ASK timestamp alignment too low: BID=${bidCoverage.toFixed(4)}%, ASK=${askCoverage.toFixed(4)}%; required >= ${MIN_ALIGNMENT_PCT}%`);
}
spreads.sort((a, b) => a - b);
const percentile = p => spreads[Math.min(spreads.length - 1, Math.floor((spreads.length - 1) * p))];
const report = {
  instrument: "XAUUSD",
  timeframe: "M1",
  source: "Dukascopy historical feed",
  sourceNote: "Research proxy only; not the user's IC Markets execution feed.",
  requestedRangeUtc: { fromInclusive: from, toExclusive: to },
  bid: { rows: bid.length, firstUtc: new Date(bid[0].timestamp).toISOString(), lastUtc: new Date(bid.at(-1).timestamp).toISOString(), gapMinutes: gapStats(bid) },
  ask: { rows: ask.length, firstUtc: new Date(ask[0].timestamp).toISOString(), lastUtc: new Date(ask.at(-1).timestamp).toISOString(), gapMinutes: gapStats(ask) },
  alignment: { matchedBars: matched, bidCoveragePct: Number(bidCoverage.toFixed(4)), askCoveragePct: Number(askCoverage.toFixed(4)), requiredCoveragePct: MIN_ALIGNMENT_PCT },
  spreadClose: { median: percentile(0.5), p90: percentile(0.9), max: spreads.at(-1) },
  validation: "PASS"
};
fs.writeFileSync(path.join(dir, "dataset-validation.json"), JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2));
