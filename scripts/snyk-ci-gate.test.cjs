'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),path=require('node:path');
const {validateScan,validateMonitor,trustedEvent,monitorAllowed}=require('./snyk-ci-gate.cjs');
const repo='ivan09069/echoforge-texas-platform';
const rec=(target,vs=[])=>({ok:vs.length===0,displayTargetFile:target,packageManager:'npm',vulnerabilities:vs});
const base=()=>[rec('package-lock.json'),rec('contracts/package-lock.json')];
const issue={id:'SNYK-JS-DIFF-24169313',severity:'high',isUpgradable:false};
const root=process.cwd();
test('both manifests required',()=>assert.ok(validateScan(0,base()).ok));
test('unpatched high reported but does not block',()=>assert.ok(validateScan(0,[rec('package-lock.json'),rec('contracts/package-lock.json',[issue])]).ok));
test('upgradable high blocks despite exit zero',()=>assert.equal(validateScan(0,[rec('package-lock.json'),rec('contracts/package-lock.json',[{...issue,isUpgradable:true}])]).ok,false));
test('exit one blocks',()=>assert.equal(validateScan(1,base()).ok,false));
test('auth or infrastructure error blocks',()=>assert.equal(validateScan(2,base()).ok,false));
test('one manifest blocks',()=>assert.equal(validateScan(0,[base()[0]]).ok,false));
test('duplicate manifest blocks',()=>assert.equal(validateScan(0,[base()[0],base()[0]]).ok,false));
test('invalid record blocks',()=>assert.equal(validateScan(0,[base()[0],{ok:false,error:'auth'}]).ok,false));
test('wrong severity blocks',()=>assert.equal(validateScan(0,[base()[0],rec('contracts/package-lock.json',[{...issue,severity:'low'}])]).ok,false));
const m=(dir,name,i)=>({ok:true,isMonitored:true,packageManager:'npm',projectName:name,path:path.join(root,dir),uri:'https://app.snyk.io/org/jivantorres9/project/00000000-0000-0000-0000-00000000000'+i+'/history/11111111-1111-1111-1111-11111111111'+i});
const monitors=()=>[m('','echoforge-texas-platform',1),m('contracts','echoforge-pipe-token',2)];
test('two distinct monitor snapshots pass',()=>assert.ok(validateMonitor(0,monitors(),root).ok));
test('missing monitor fails',()=>assert.equal(validateMonitor(0,[monitors()[0]],root).ok,false));
test('wrong monitor path fails',()=>assert.equal(validateMonitor(0,[monitors()[0],m('other','echoforge-pipe-token',2)],root).ok,false));
test('wrong monitor origin fails',()=>{const r=monitors();r[1].uri=r[1].uri.replace('app.snyk.io','example.org');assert.equal(validateMonitor(0,r,root).ok,false)});
test('fork PR forbidden',()=>assert.equal(trustedEvent({GITHUB_REPOSITORY:repo,GITHUB_EVENT_NAME:'pull_request'},{pull_request:{head:{repo:{full_name:'other/fork'}}}}),false));
test('same-repo PR permitted',()=>assert.ok(trustedEvent({GITHUB_REPOSITORY:repo,GITHUB_EVENT_NAME:'pull_request'},{pull_request:{head:{repo:{full_name:repo}}}})));
test('main push monitor permitted',()=>assert.ok(monitorAllowed({GITHUB_REPOSITORY:repo,GITHUB_EVENT_NAME:'push',GITHUB_REF:'refs/heads/main'})));
test('branch push monitor forbidden',()=>assert.equal(monitorAllowed({GITHUB_REPOSITORY:repo,GITHUB_EVENT_NAME:'push',GITHUB_REF:'refs/heads/test'}),false));
test('PR monitor forbidden even on main ref',()=>assert.equal(monitorAllowed({GITHUB_REPOSITORY:repo,GITHUB_EVENT_NAME:'pull_request',GITHUB_REF:'refs/heads/main'}),false));

test('relative targetFile resolved from distinct project directory',()=>{
 const a={ok:true,packageManager:'npm',targetFile:'package-lock.json',path:root,vulnerabilities:[]};
 const b={...a,path:path.join(root,'contracts')};
 assert.ok(validateScan(0,[a,b],root).ok);
});
test('unknown project directory fails when display target is absent',()=>{
 const a={ok:true,packageManager:'npm',targetFile:'package-lock.json',path:root,vulnerabilities:[]};
 assert.equal(validateScan(0,[a,{...a,path:path.join(root,'unknown')}],root).ok,false);
});
test('missing CI token fails before contacting CLI',()=>{
 const cp=require('node:child_process');
 const env={...process.env,GITHUB_REPOSITORY:repo,GITHUB_EVENT_NAME:'push',GITHUB_REF:'refs/heads/main',SNYK_TOKEN:''};
 const r=cp.spawnSync(process.execPath,[require.resolve('./snyk-ci-gate.cjs'),'test'],{env,encoding:'utf8'});
 assert.equal(r.status,1);
 assert.equal(JSON.parse(r.stdout).code,'MISSING_SNYK_TOKEN');
});
