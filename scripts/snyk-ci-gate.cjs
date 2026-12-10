'use strict';
const cp = require('node:child_process');
const path = require('node:path');
const repo = 'ivan09069/echoforge-texas-platform';
const expected = ['contracts/package-lock.json','package-lock.json'];
const org = 'jivantorres9';
const uuid = '[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}';
const snapshotPath = new RegExp('^/org/'+org+'/project/('+uuid+')/history/('+uuid+')$','i');
const fail = code => ({ok:false,code});
const arr = v => Array.isArray(v) ? v : v && typeof v === 'object' ? [v] : [];
const normalize = s => typeof s === 'string' ? s.replace(/\\/g,'/').replace(/^\.\//,'') : '';
function target(r, root) {
  let f=normalize(r.displayTargetFile || r.targetFile);
  if (path.isAbsolute(f)) f=normalize(path.relative(root,f));
  if (f==='package-lock.json' && !r.displayTargetFile && typeof r.path==='string') {
    const rel=normalize(path.relative(root,path.resolve(root,r.path)));
    if(rel==='contracts')return 'contracts/package-lock.json';
    if(rel!=='')return null;
  }
  if (expected.includes(f)) return f;
  return null;
}
function validateScan(exit, data, root=process.cwd()) {
  if (![0,1].includes(exit)) return fail('SCANNER_ERROR');
  const records=arr(data);
  if(records.length!==2)return fail('SCAN_COVERAGE');
  const seen=new Set(),advisories=new Map();
  let upgradable=false;
  for(const r of records){
    if(!r||typeof r.ok!=='boolean'||!Array.isArray(r.vulnerabilities)||r.error||
       (r.packageManager&&r.packageManager!=='npm'))return fail('INVALID_SCAN_RECORD');
    const t=target(r,root);
    if(!t||seen.has(t))return fail('SCAN_COVERAGE');
    seen.add(t);
    if(!r.ok&&!r.vulnerabilities.length)return fail('INVALID_SCAN_RECORD');
    for(const v of r.vulnerabilities){
      if(!v||typeof v.id!=='string'||!/^SNYK-[A-Z0-9-]+$/.test(v.id)||!['high','critical'].includes(v.severity))
        return fail('INVALID_ADVISORY');
      if(v.isUpgradable===true||v.isPinnable===true)upgradable=true;
      advisories.set(v.id,{id:v.id,severity:v.severity});
    }
    if(r.isUpgradable===true||r.isPinnable===true)upgradable=true;
  }
  if(expected.some(t=>!seen.has(t)))return fail('SCAN_COVERAGE');
  const findings=[...advisories.values()].sort((a,b)=>a.id.localeCompare(b.id));
  return {ok:exit===0&&!upgradable,code:exit===0&&!upgradable?'SCAN_PASS':'UPGRADABLE_FINDINGS',targets:[...seen].sort(),advisories:findings};
}
function validateMonitor(exit,data,root=process.cwd()) {
  if(exit!==0)return fail('MONITOR_ERROR');
  const records=arr(data);
  if(records.length!==2)return fail('MONITOR_COVERAGE');
  const seen=new Set(),projects=new Set(),snapshots=[];
  for(const r of records){
    if(!r||r.ok!==true||r.isMonitored===false||r.error||r.packageManager!=='npm'||typeof r.path!=='string')
      return fail('INVALID_MONITOR_RECORD');
    let rel=normalize(path.relative(root,path.resolve(root,r.path)));
    if(rel.endsWith('/package-lock.json')||rel==='package-lock.json') rel=normalize(path.dirname(rel)).replace(/^\.$/,'');
    const t=rel===''?'package-lock.json':rel==='contracts'?'contracts/package-lock.json':null;
    if(!t||seen.has(t))return fail('MONITOR_COVERAGE');
    // CLI projectName is package name; directory independently identifies its manifest.
    if(r.projectName!==(t==='package-lock.json'?'echoforge-texas-platform':'echoforge-pipe-token'))
      return fail('MONITOR_PROJECT_NAME');
    let u;try{u=new URL(r.uri)}catch{return fail('INVALID_MONITOR_URI')}
    const m=snapshotPath.exec(u.pathname);
    if(u.protocol!=='https:'||u.hostname!=='app.snyk.io'||u.port||u.username||u.password||u.search||u.hash||!m||projects.has(m[1]))
      return fail('INVALID_MONITOR_URI');
    seen.add(t);projects.add(m[1]);snapshots.push({target:t,project:m[1],snapshot:m[2]});
  }
  if(expected.some(t=>!seen.has(t)))return fail('MONITOR_COVERAGE');
  return {ok:true,code:'MONITOR_PASS',snapshots};
}
function trustedEvent(env,event) {
  if(env.GITHUB_REPOSITORY!==repo)return false;
  if(env.GITHUB_EVENT_NAME==='push')return true;
  return env.GITHUB_EVENT_NAME==='pull_request'&&event?.pull_request?.head?.repo?.full_name===repo;
}
function monitorAllowed(env) {
  return env.GITHUB_REPOSITORY===repo&&env.GITHUB_EVENT_NAME==='push'&&env.GITHUB_REF==='refs/heads/main';
}
function run(mode) {
  const env=process.env;
  let event={};
  if(env.GITHUB_EVENT_NAME==='pull_request'){
    try{event=JSON.parse(require('node:fs').readFileSync(env.GITHUB_EVENT_PATH,'utf8'))}catch{return fail('INVALID_EVENT')}
  }
  if(!trustedEvent(env,event))return fail('UNTRUSTED_EVENT');
  if(!env.SNYK_TOKEN||!env.SNYK_TOKEN.trim())return fail('MISSING_SNYK_TOKEN');
  if(mode==='monitor'&&!monitorAllowed(env))return fail('MONITOR_FORBIDDEN');
  if(!['test','monitor'].includes(mode))return fail('INVALID_MODE');
  const common=['--all-projects','--dev','--ignore-policy','--org='+org,'--json','--remote-repo-url=https://github.com/'+repo];
  const args=mode==='test'?['test',...common,'--fail-fast','--severity-threshold=high','--fail-on=upgradable']:
    ['monitor',...common,'--target-reference=main'];
  // Capture raw scanner output only in memory. Never emit stderr, raw JSON, token, or authorization headers.
  const child=cp.spawnSync('snyk',args,{encoding:'utf8',shell:false,env,maxBuffer:64*1024*1024,timeout:240000,windowsHide:true});
  if(child.error||child.signal)return fail('SCANNER_PROCESS_FAILED');
  let data;try{data=JSON.parse(child.stdout)}catch{return fail('SCANNER_INVALID_JSON')}
  return mode==='test'?validateScan(child.status,data):validateMonitor(child.status,data);
}
if(require.main===module){
  let result;
  try{result=run(process.argv[2])}catch{result=fail('GATE_INTERNAL_ERROR')}
  console.log(JSON.stringify(result));
  process.exitCode=result.ok?0:1;
}
module.exports={validateScan,validateMonitor,trustedEvent,monitorAllowed};
