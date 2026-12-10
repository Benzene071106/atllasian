import {spawnSync} from 'node:child_process';
import {performance} from 'node:perf_hooks';
const raw=Number(process.env.LP_CYCLES||3);
if(!Number.isInteger(raw)||raw<1||raw>20)throw Error('LP_CYCLES must be 1-20');
const base=Number(process.env.LP_TEST_SEED||20261210)>>>0;
let failed=0;
for(let i=0;i<raw;i++){
 const seed=(base+Math.imul(i,2654435761))>>>0;
 const start=performance.now();
 console.log('RELIABILITY_CYCLE_START '+JSON.stringify({cycle:i+1,seed}));
 const r=spawnSync(process.execPath,['--test'],{env:{...process.env,LP_TEST_SEED:String(seed)},encoding:'utf8',timeout:120000,maxBuffer:8*1024*1024});
 if(r.stdout)process.stdout.write(r.stdout);
 if(r.stderr)process.stderr.write(r.stderr);
 const ok=r.status===0&&!r.error;
 if(!ok)failed++;
 console.log('RELIABILITY_CYCLE_END '+JSON.stringify({cycle:i+1,seed,ok,ms:Math.round(performance.now()-start),error:r.error?.message}));
}
console.log('RELIABILITY_SUMMARY '+JSON.stringify({cycles:raw,passed:raw-failed,failed}));
process.exitCode=failed?1:0;
