import test from 'node:test';import assert from 'node:assert/strict';import {replayWave} from './trendwave-backtest.mjs';
const step=60000,bars=Array.from({length:100},(_,i)=>({time:i*step,open:100,high:101,low:99,close:100,volume:10}));
test('flat history does not manufacture trades',()=>{const r=replayWave(bars,step);assert.equal(r.closed,0);assert.equal(r.netR,0);assert.equal(r.winRate,null);});
test('reject invalid historical input and costs',()=>{assert.throws(()=>replayWave(bars.filter((_,i)=>i!==70),step));assert.throws(()=>replayWave([...bars.slice(0,-1),{...bars.at(-1),isOpen:true}],step));assert.throws(()=>replayWave(bars,step,{feeBps:-1}));});
