#!/usr/bin/env python3
"""Research-only XAUUSD M1 BID/ASK backtest. Never used for live execution."""
import argparse, json
from pathlib import Path
import numpy as np
import pandas as pd

def ema(s, n):
    return s.ewm(span=n, adjust=False, min_periods=n).mean()

def rsi(s, n=14):
    d=s.diff()
    gain=d.clip(lower=0).ewm(alpha=1/n, adjust=False, min_periods=n).mean()
    loss=(-d.clip(upper=0)).ewm(alpha=1/n, adjust=False, min_periods=n).mean()
    rs=gain/loss.replace(0, np.nan)
    return 100-100/(1+rs)

def atr(df, n=14):
    c=df.close_b
    prev=c.shift()
    tr=pd.concat([df.high_b-df.low_b,(df.high_b-prev).abs(),(df.low_b-prev).abs()],axis=1).max(axis=1)
    return tr.ewm(alpha=1/n,adjust=False,min_periods=n).mean()

def resample_complete(m, freq, expected_count):
    bucket=m.index.floor(freq)
    prev_bucket=pd.Series(bucket,index=m.index).shift(1)
    prev_time=pd.Series(m.index,index=m.index).shift(1)
    internal_gap=((bucket==prev_bucket) & ((m.index.to_series()-prev_time)!=pd.Timedelta(minutes=1))).astype(int)
    rule={'open_b':'first','high_b':'max','low_b':'min','close_b':'last'}
    bars=m[['open_b','high_b','low_b','close_b']].resample(freq,label='right',closed='left').agg(rule)
    bars['source_count']=m.close_b.resample(freq,label='right',closed='left').count()
    bars['internal_gaps']=internal_gap.resample(freq,label='right',closed='left').sum()
    return bars.loc[bars.source_count.eq(expected_count)&bars.internal_gaps.eq(0)].dropna(subset=['open_b','high_b','low_b','close_b'])

def metrics(t):
    if not len(t):
        return {'trades':0,'win_rate_pct':None,'profit_factor':None,'average_R':None,'net_R':0.0,'max_drawdown_R':0.0}
    wins=float(t.loc[t.pnl>0,'pnl'].sum())
    losses=float(-t.loc[t.pnl<0,'pnl'].sum())
    curve=np.r_[0.0,t.R.cumsum().to_numpy()]
    dd=curve-np.maximum.accumulate(curve)
    return {'trades':int(len(t)),'win_rate_pct':round(float((t.pnl>0).mean()*100),2),
      'profit_factor':round(wins/losses,3) if losses else None,
      'average_R':round(float(t.R.mean()),3),'net_R':round(float(t.R.sum()),2),
      'max_drawdown_R':round(float(dd.min()),2),
      'buy_trades':int((t.side=='BUY').sum()),'sell_trades':int((t.side=='SELL').sum()),
      'spread_median_at_entry':round(float(t.spread.median()),3)}

def main():
    ap=argparse.ArgumentParser()
    ap.add_argument('--data-dir',default='research-data')
    ap.add_argument('--out',default='research-data/backtest-results.json')
    ap.add_argument('--slippage',type=float,default=0.05,help='Adverse price slippage per side in XAUUSD price units')
    ap.add_argument('--max-spread',type=float,default=2.0)
    ap.add_argument('--stop-atr',type=float,default=1.5)
    ap.add_argument('--target-r',type=float,default=2.0)
    ap.add_argument('--max-hold-min',type=int,default=360)
    ap.add_argument('--oos-fraction',type=float,default=0.30)
    ap.add_argument('--mc-simulations',type=int,default=5000)
    ap.add_argument('--mc-seed',type=int,default=20261227)
    args=ap.parse_args()
    if not 0.1<=args.oos_fraction<=0.5:
        raise SystemExit('--oos-fraction must be between 0.10 and 0.50')
    d=Path(args.data_dir)
    bid=pd.read_csv(d/'xauusd-m1-bid.csv')
    ask=pd.read_csv(d/'xauusd-m1-ask.csv')
    m=bid.merge(ask,on='timestamp',suffixes=('_b','_a'),validate='one_to_one')
    m['dt']=pd.to_datetime(m.timestamp,unit='ms',utc=True)
    m=m.set_index('dt').sort_index()
    if m.index.has_duplicates or not m.index.is_monotonic_increasing:
        raise SystemExit('M1 timestamps must be unique and strictly increasing')
    if (m.close_a<m.close_b).any() or (m.open_a<m.open_b).any():
        raise SystemExit('ASK below BID in aligned M1 data')
    m5=resample_complete(m,'5min',5)
    m15=resample_complete(m,'15min',15)
    h1=resample_complete(m,'1h',60)
    if min(len(m5),len(m15),len(h1))<100:
        raise SystemExit('Insufficient complete M5/M15/H1 candles after gap filtering')
    m5['ema9']=ema(m5.close_b,9)
    m5['ema21']=ema(m5.close_b,21)
    m5['ema200']=ema(m5.close_b,200)
    m5['rsi14']=rsi(m5.close_b)
    m5['atr14']=atr(m5)
    m15['ema21']=ema(m15.close_b,21)
    m15['ema50']=ema(m15.close_b,50)
    h1['ema21']=ema(h1.close_b,21)
    h1['ema50']=ema(h1.close_b,50)
    f=m5.reset_index().rename(columns={'dt':'time'})
    for tf,tag in ((m15,'15m'),(h1,'1h')):
        x=tf[['close_b','ema21','ema50']].reset_index().rename(columns={
            'dt':'time','close_b':f'close_{tag}','ema21':f'ema21_{tag}','ema50':f'ema50_{tag}'})
        tolerance=pd.Timedelta(minutes=30) if tag=='15m' else pd.Timedelta(hours=2)
        f=pd.merge_asof(f.sort_values('time'),x.sort_values('time'),on='time',direction='backward',tolerance=tolerance)
    bull15=(f.close_15m>f.ema21_15m)&(f.ema21_15m>f.ema50_15m)
    bear15=(f.close_15m<f.ema21_15m)&(f.ema21_15m<f.ema50_15m)
    bull1=(f.close_1h>f.ema21_1h)&(f.ema21_1h>f.ema50_1h)
    bear1=(f.close_1h<f.ema21_1h)&(f.ema21_1h<f.ema50_1h)
    hybrid_buy=bull15&bull1&(f.low_b<=f.ema21+0.20*f.atr14)&(f.close_b>f.ema9)&(f.ema9>f.ema21)&f.rsi14.between(52,68)&(f.close_b>f.ema200)
    hybrid_sell=bear15&bear1&(f.high_b>=f.ema21-0.20*f.atr14)&(f.close_b<f.ema9)&(f.ema9<f.ema21)&f.rsi14.between(32,48)&(f.close_b<f.ema200)
    base_buy=(f.ema9>f.ema21)&(f.close_b>f.ema200)&f.rsi14.between(52,69.999)&(f.close_15m>f.ema21_15m)&(f.ema21_1h>f.ema50_1h)
    base_sell=(f.ema9<f.ema21)&(f.close_b<f.ema200)&(f.rsi14>30)&(f.rsi14<=48)&(f.close_15m<f.ema21_15m)&(f.ema21_1h<f.ema50_1h)
    m1=m.reset_index()
    m1_ns=pd.to_datetime(m1.dt,utc=True).astype('int64').to_numpy()
    n=len(m1)
    def run(buy,sell):
        ab=buy & ~buy.shift(1,fill_value=False)
        ass=sell & ~sell.shift(1,fill_value=False)
        sig=pd.concat([f.loc[ab,['time','atr14']].assign(side=1),
                       f.loc[ass,['time','atr14']].assign(side=-1)]).sort_values('time')
        sig_ns=pd.to_datetime(sig.time,utc=True).astype('int64').to_numpy()
        pos=np.searchsorted(m1_ns,sig_ns,side='left')
        # Signal candle is complete at its right-edge timestamp; entry is the M1 candle opening exactly there.
        items=[(int(p),int(row.side),float(row.atr14),int(ts))
               for (_,row),p,ts in zip(sig.iterrows(),pos,sig_ns)
               if p<n and m1_ns[p]==ts]
        trades=[]
        available=0
        for p,side,atrv,signal_ns in items:
            if p<available or not np.isfinite(atrv) or atrv<=0:
                continue
            row=m1.iloc[p]
            spread=float(row.open_a-row.open_b)
            if spread<=0 or spread>args.max_spread:
                continue
            entry=float(row.open_a if side==1 else row.open_b)+(args.slippage if side==1 else -args.slippage)
            risk=max(atrv*args.stop_atr,spread*3.0)
            stop=entry-risk if side==1 else entry+risk
            target=entry+args.target_r*risk if side==1 else entry-args.target_r*risk
            end_ns=signal_ns+int(args.max_hold_min*60*1e9)
            end=min(n-1,int(np.searchsorted(m1_ns,end_ns,side='right')-1))
            if end<p:
                continue
            exit_i=None
            exit_price=None
            reason='TIME'
            for j in range(p,end+1):
                r=m1.iloc[j]
                # Flatten before a missing-data gap; never pretend the market traded through it.
                if j>p and m1_ns[j]-m1_ns[j-1]>int(2*60*1e9):
                    prev=m1.iloc[j-1]
                    exit_i=j-1
                    exit_price=float(prev.close_b if side==1 else prev.close_a)+(-args.slippage if side==1 else args.slippage)
                    reason='DATA_GAP'
                    break
                if side==1:
                    if float(r.open_b)<=stop or float(r.low_b)<=stop:
                        exit_i=j
                        exit_price=min(stop,float(r.open_b))-args.slippage
                        reason='SL'
                        break
                    if float(r.high_b)>=target:
                        exit_i=j
                        exit_price=target-args.slippage
                        reason='TP'
                        break
                else:
                    if float(r.open_a)>=stop or float(r.high_a)>=stop:
                        exit_i=j
                        exit_price=max(stop,float(r.open_a))+args.slippage
                        reason='SL'
                        break
                    if float(r.low_a)<=target:
                        exit_i=j
                        exit_price=target+args.slippage
                        reason='TP'
                        break
            if exit_i is None:
                r=m1.iloc[end]
                exit_i=end
                exit_price=float(r.close_b if side==1 else r.close_a)+(-args.slippage if side==1 else args.slippage)
            pnl=(exit_price-entry)*side
            trades.append({'entry_time':m1.dt.iloc[p].isoformat(),'side':'BUY' if side==1 else 'SELL',
              'reason':reason,'pnl':pnl,'R':pnl/risk,'spread':spread})
            available=exit_i+1
        t=pd.DataFrame(trades)
        if len(t):
            t['entry_dt']=pd.to_datetime(t.entry_time,utc=True)
            t['year']=t.entry_dt.dt.year
            t['quarter']=t.entry_dt.dt.to_period('Q').astype(str)
        return t
    all_times=pd.to_datetime(m1.dt,utc=True)
    split_time=all_times.min()+(all_times.max()-all_times.min())*(1-args.oos_fraction)
    results={}
    trade_ledgers=[]
    for name,buy,sell in [('hybrid_pullback_candidate',hybrid_buy,hybrid_sell),
                          ('dashboard_baseline',base_buy,base_sell)]:
        t=run(buy,sell)
        if len(t):
            ledger=t.copy()
            ledger.insert(0,'strategy',name)
            trade_ledgers.append(ledger)
        results[name]={
            'all':metrics(t),
            'in_sample':metrics(t[t.entry_dt<split_time]) if len(t) else metrics(t),
            'out_of_sample':metrics(t[t.entry_dt>=split_time]) if len(t) else metrics(t),
            'by_year':{str(y):metrics(g) for y,g in t.groupby('year')} if len(t) else {},
            'by_side':{str(s):metrics(g) for s,g in t.groupby('side')} if len(t) else {},
            'by_quarter':{str(q):metrics(g) for q,g in t.groupby('quarter')} if len(t) else {}
        }
    # Bootstrap the chronological OOS trade-R sample to estimate sequence risk.
    # This is not a substitute for walk-forward testing and assumes trades are exchangeable.
    rng=np.random.default_rng(args.mc_seed)
    monte_carlo={}
    for name,buy,sell in [('hybrid_pullback_candidate',hybrid_buy,hybrid_sell),
                          ('dashboard_baseline',base_buy,base_sell)]:
        ledger=next((x for x in trade_ledgers if x.strategy.iloc[0]==name),pd.DataFrame())
        if len(ledger):
            oos=ledger.loc[pd.to_datetime(ledger.entry_time,utc=True)>=split_time,'R'].to_numpy(dtype=float)
        else:
            oos=np.array([],dtype=float)
        if len(oos):
            samples=rng.choice(oos,size=(args.mc_simulations,len(oos)),replace=True)
            curves=np.concatenate([np.zeros((args.mc_simulations,1)),np.cumsum(samples,axis=1)],axis=1)
            peaks=np.maximum.accumulate(curves,axis=1)
            drawdowns=curves-peaks
            monte_carlo[name]={'method':'IID bootstrap of chronological OOS trade R; order/dependence not preserved',
              'simulations':int(args.mc_simulations),'trades_per_path':int(len(oos)),
              'terminal_net_R_percentiles':{str(q):round(float(np.percentile(curves[:,-1],q)),2) for q in [5,25,50,75,95]},
              'max_drawdown_R_percentiles':{str(q):round(float(np.percentile(drawdowns.min(axis=1),q)),2) for q in [5,25,50,75,95]},
              'probability_terminal_net_R_positive_pct':round(float((curves[:,-1]>0).mean()*100),2)}
        else:
            monte_carlo[name]={'method':'IID bootstrap unavailable: no OOS trades','simulations':0}
    output={'instrument':'XAUUSD','source':'Dukascopy M1 BID/ASK research proxy; not IC Markets feed',
      'dataset_utc':{'first':m.index.min().isoformat(),'last':m.index.max().isoformat(),
        'm1_rows':int(len(m)),'complete_m5':int(len(m5)),'complete_m15':int(len(m15)),'complete_h1':int(len(h1))},
      'out_of_sample_split_utc':split_time.isoformat(),
      'execution_model':{'signal':'completed M5 candle only; M15/H1 use last fully completed candle',
       'entry':'M1 open at exact M5 close timestamp; BUY at ASK, SELL at BID',
       'exit':'BUY at BID, SELL at ASK','same_bar_sl_tp':'stop-loss first (conservative)',
       'gap_stop':'fill at worse opening price when market gaps through stop',
       'slippage_per_side_price_units':args.slippage,'spread_filter_price_units':args.max_spread,
       'entry_spread':'observed M1 open ASK minus BID','stop_distance':'max(1.5 x M5 ATR14, 3 x entry spread)',
       'target':f'{args.target_r}R','max_hold_minutes_actual_elapsed':args.max_hold_min,
       'overlapping_positions':False,'bar_gap_policy':'only complete M5/M15/H1 bars; flatten at last known close before >2-minute M1 data gap',
       'commission_swap':'NOT INCLUDED; IC Markets account type and contract/commission schedule required'},
      'rules':{'hybrid':'M15 and H1 EMA21/50 aligned; M5 EMA21 pullback/recovery, EMA9/21 alignment, RSI 52-68 BUY / 32-48 SELL, EMA200 filter',
       'baseline':'current dashboard EMA9/21, EMA200, RSI and M15/H1 direction'},
      'results':results,'monte_carlo_oos':monte_carlo,'warning':'Research prototype only. No profitability claim. Dukascopy is not the IC Markets execution feed. OOS is chronological holdout, not a walk-forward test. IID bootstrap does not preserve trade dependence.'}
    Path(args.out).write_text(json.dumps(output,indent=2,default=str))
    if trade_ledgers:
        Path(args.out).with_name('trade-ledger.csv').write_text(pd.concat(trade_ledgers,ignore_index=True).to_csv(index=False))
    print(json.dumps(output,indent=2,default=str))
if __name__=='__main__':
    main()
