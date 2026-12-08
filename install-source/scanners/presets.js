// Per-timeframe starting settings from the user's trading reference (pages 2-3).
// They are test hypotheses: scanner-lab backtests them against GraceX's own settings and the
// winner per market and timeframe is what the app uses (see scanner-proof.js, variant 'pdf').
// mid/slow: the EMA pair a scanner reads as trend; rvol: breakout volume ÷ 20-bar average;
// pivot: bars each side of a swing; stopAtr: minimum stop distance in ATR.
export function preset(step){
 const m=step/60000;
 if(m<=1)return {mid:21,slow:50,rsi:7,rvol:1.5,pivot:3,stopAtr:1.2};
 if(m<=5)return {mid:21,slow:50,rsi:9,rvol:1.5,pivot:3,stopAtr:1.3};
 if(m<=15)return {mid:21,slow:50,rsi:14,rvol:1.4,pivot:3,stopAtr:1.5};
 if(m<=30)return {mid:50,slow:100,rsi:14,rvol:1.3,pivot:4,stopAtr:1.5};
 if(m<=120)return {mid:50,slow:200,rsi:14,rvol:1.3,pivot:4,stopAtr:1.5};
 if(m<=720)return {mid:50,slow:200,rsi:14,rvol:1.3,pivot:5,stopAtr:1.5};
 return {mid:50,slow:200,rsi:14,rvol:1.2,pivot:5,stopAtr:2};
}
