#!/usr/bin/env python3
"""Research-only XAUUSD M1 BID/ASK backtest. Not a live execution engine."""
import argparse, json
from pathlib import Path
import numpy as np
import pandas as pd

def ema(s, n):
    return s.ewm(span=n, adjust=False, min_periods=n).mean()

def rsi(s, n=14):
    d=s.diff(); gain=d.clip(lower=0).ewm(alpha=1/n, adjust=False, min_periods=n).mean()
    loss=(-d.clip(upper=0)).ewm(alpha=1/n, adjust=False, min_periods=n).mean()
    rs=gain/loss.replace(0, np.nan)
    return 100-100/(1+rs)

def atr(df, n=14):
    c=df.close_b; prev=c.shift()
    tr=pd.concat([df.high_b-df.low_b,(df.high_b-prev).abs(),(df.low_b-prev).abs()],axis=1).max(axis=1)
    return tr.ewm(alpha=1/n,adjust=False,min_periods=n).mean()

def resample(m, freq):
    return m[['open_b','high_b','low_b','close_b']].resample(freq,label='right',closed='left').agg({
        'open_b':'first','high_b':'max','low_b':'min','close_b':'last'}).dropna()

def metrics(t):
    if not len(t): return {'trades':0}
    wins=t.loc[t.pnl>0,'pnl'].sum(); losses=-t.loc[t.pnl<0,'pnl'].sum()
    curve=t.R.cumsum(); dd=curve-curve.cummax()
    return {'trades':int(len(t)),'win_rate_pct':round(float((t.pnl>0).mean()*100),2),
      'profit_factor':round(float(wins/losses),3) if losses else None,
      'average_R':round(float(t.R.mean()),3),'net_R':round(float(t.R.sum()),2),
      'max_drawdown_R':round(float(dd.min()),2),'buy_trades':int((t.side=='BUY').sum()),
      'sell_trades':int((t.side=='SELL').sum()),
      'spread_median_at_entry':round(float(t.spread.median()),3)}

def main():
    ap=argparse.ArgumentParser()
    ap.add_argument('--data-dir',default='research-data'); ap.add_argument('--out',default='research-data/backtest-results.json')
    ap.add_argument('--slippage',type=float,default=0.05); ap.add_argument('--max-spread',type=float,default=2.0)
    ap.add_argument('--stop-atr',type=float,default=1.5); ap.add_argument('--target-r',type=float,default=2.0)
    ap.add_argument('--max-hold-min',type=int,default=360); args=ap.parse_args(); d=Path(args.data_dir)
    bid=pd.read_csv(d/'xauusd-m1-bid.csv'); ask=pd.read_csv(d/'xauusd-m1-ask.csv')
    m=bid.merge(ask,on='timestamp',suffixes=('_b','_a'),validate='one_to_one')
    m['dt']=pd.to_datetime(m.timestamp,unit='ms',utc=True); m=m.set_index('dt').sort_index()
    m5=resample(m,'5min'); m15=resample(m,'15min'); h1=resample(m,'1h')
    m5['ema9']=ema(m5.close_b,9); m5['ema21']=ema(m5.close_b,21); m5['ema200']=ema(m5.close_b,200)
    m5['rsi14']=rsi(m5.close_b); m5['atr14']=atr(m5)
    m15['ema21']=ema(m15.close_b,21); m15['ema50']=ema(m15.close_b,50)
    h1['ema21']=ema(h1.close_b,21); h1['ema50']=ema(h1.close_b,50)
    f=m5.reset_index().rename(columns={'dt':'time'})
    for tf,tag in ((m15,'15m'),(h1,'1h')):
        x=tf[['close_b','ema21','ema50']].reset_index().rename(columns={'dt':'time','close_b':f'close_{tag}','ema21':f'ema21_{tag}','ema50':f'ema50_{tag}'})
        f=pd.merge_asof(f.sort_values('time'),x.sort_values('time'),on='time',direction='backward')
    bull15=(f.close_15m>f.ema21_15m)&(f.ema21_15m>f.ema50_15m)
    bear15=(f.close_15m<f.ema21_15m)&(f.ema21_15m<f.ema50_15m)
    bull1=(f.close_1h>f.ema21_1h)&(f.ema21_1h>f.ema50_1h)
    bear1=(f.close_1h<f.ema21_1h)&(f.ema21_1h<f.ema50_1h)
    # First measurable Hybrid candidate: M15/H1 trend alignment + M5 EMA21 pullback recovery.
    hybrid_buy=bull15&bull1&(f.low_b<=f.ema21+0.20*f.atr14)&(f.close_b>f.ema9)&(f.ema9>f.ema21)&f.rsi14.between(52,68)&(f.close_b>f.ema200)
    hybrid_sell=bear15&bear1&(f.high_b>=f.ema21-0.20*f.atr14)&(f.close_b<f.ema9)&(f.ema9<f.ema21)&f.rsi14.between(32,48)&(f.close_b<f.ema200)
    # Current dashboard baseline, for comparison only.
    base_buy=(f.ema9>f.ema21)&(f.close_b>f.ema200)&f.rsi14.between(52,69.999)&(f.close_15m>f.ema21_15m)&(f.ema21_1h>f.ema50_1h)
    base_sell=(f.ema9<f.ema21)&(f.close_b<f.ema200)&(f.rsi14>30)&(f.rsi14<=48)&(f.close_15m<f.ema21_15m)&(f.ema21_1h<f.ema50_1h)
    m1=m.reset_index(); m1_ns=pd.to_datetime(m1.dt,utc=True).astype('int64').to_numpy(); n=len(m1)
    def run(buy,sell):
        ab=buy & ~buy.shift(1,fill_value=False); ass=sell & ~sell.shift(1,fill_value=False)
        sig=pd.concat([f.loc[ab,['time','atr14']].assign(side=1),f.loc[ass,['time','atr14']].assign(side=-1)]).sort_values('time')
        pos=np.searchsorted(m1_ns,pd.to_datetime(sig.time,utc=True).astype('int64').to_numpy(),side='left')
        items=[(int(p),int(row.side),float(row.atr14)) for (_,row),p in zip(sig.iterrows(),pos) if p<n]
        trades=[]; available=0
        for p,side,atrv in items:
            if p<available or not np.isfinite(atrv) or atrv<=0: continue
            row=m1.iloc[p]; spread=float(row.close_a-row.close_b)
            if spread<0 or spread>args.max_spread: continue
            entry=float(row.open_a if side==1 else row.open_b)+(args.slippage if side==1 else -args.slippage)
            risk=max(atrv*args.stop_atr,spread*3.0)
            stop=entry-risk if side==1 else entry+risk; target=entry+args.target_r*risk if side==1 else entry-args.target_r*risk
            end=min(n-1,p+args.max_hold_min); exit_i=None; exit_price=None; reason='TIME'
            for j in range(p,end+1):
                r=m1.iloc[j]
                if side==1:
                    if float(r.low_b)<=stop: exit_i=j; exit_price=stop-args.slippage; reason='SL'; break
                    if float(r.high_b)>=target: exit_i=j; exit_price=target-args.slippage; reason='TP'; break
                else:
                    if float(r.high_a)>=stop: exit_i=j; exit_price=stop+args.slippage; reason='SL'; break
                    if float(r.low_a)<=target: exit_i=j; exit_price=target+args.slippage; reason='TP'; break
            if exit_i is None:
                r=m1.iloc[end]; exit_i=end
                exit_price=float(r.close_b if side==1 else r.close_a)+(-args.slippage if side==1 else args.slippage)
            pnl=(exit_price-entry)*side
            trades.append({'entry_time':m1.dt.iloc[p].isoformat(),'side':'BUY' if side==1 else 'SELL',
              'reason':reason,'pnl':pnl,'R':pnl/risk,'spread':spread})
            available=exit_i+1
        t=pd.DataFrame(trades)
        if len(t): t['year']=pd.to_datetime(t.entry_time,utc=True).dt.year
        return t
    results={}
    for name,buy,sell in [('hybrid_pullback_candidate',hybrid_buy,hybrid_sell),('dashboard_baseline',base_buy,base_sell)]:
        t=run(buy,sell); results[name]={'all':metrics(t),'by_year':{str(y):metrics(g) for y,g in t.groupby('year')}}
    output={'instrument':'XAUUSD','source':'Dukascopy M1 BID/ASK research proxy; not IC Markets feed',
      'execution_model':{'entry':'next M1 open; BUY at ASK, SELL at BID','exit':'BUY at BID, SELL at ASK',
       'same_bar_sl_tp':'stop-loss first (conservative)','slippage_per_side_usd':args.slippage,
       'spread_filter_usd':args.max_spread,'stop_distance':'max(1.5 x M5 ATR14, 3 x observed close spread)',
       'target':'2R','max_hold_minutes':args.max_hold_min,'overlapping_positions':False,
       'commission_swap':'not included; must be added before live approval'},
      'rules':{'hybrid':'M15 and H1 EMA21/50 aligned; M5 EMA21 pullback/recovery, EMA9/21 alignment, RSI 52-68 BUY / 32-48 SELL, EMA200 filter',
       'baseline':'current dashboard EMA9/21, EMA200, RSI and M15/H1 direction'},
      'results':results,'warning':'Research prototype only. No profitability claim. Dukascopy is not the IC Markets execution feed.'}
    Path(args.out).write_text(json.dumps(output,indent=2)); print(json.dumps(output,indent=2))
if __name__=='__main__': main()
