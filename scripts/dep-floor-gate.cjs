'use strict';
const fs = require('node:fs');
const path = require('node:path');

const obj = x => x !== null && typeof x === 'object' && !Array.isArray(x);
const packageName = n => typeof n === 'string' && /^(?:@[a-z0-9._-]+\/)?[a-z0-9._-]+$/.test(n);
function stable(v) {
  if (typeof v !== 'string' || !/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(v)) return null;
  const nums = v.split('.').map(Number);
  return nums.every(Number.isSafeInteger) ? nums : null;
}
function atLeast(v, min) {
  return v[0] === min[0] && (v[1] > min[1] || (v[1] === min[1] && v[2] >= min[2]));
}
function validatePolicy(p) {
  if (!obj(p) || p.schemaVersion !== 1 || !Array.isArray(p.lockfiles) || !p.lockfiles.length ||
      !obj(p.floors) || !Array.isArray(p.banned)) throw Error('INVALID_POLICY_SCHEMA');
  const paths = new Set();
  const banned = new Set();
  for (const name of p.banned) {
    if (!packageName(name) || banned.has(name)) throw Error('INVALID_BANNED_PACKAGE');
    banned.add(name);
  }
  for (const [name, majors] of Object.entries(p.floors)) {
    if (!packageName(name) || banned.has(name) || !obj(majors) || !Object.keys(majors).length)
      throw Error('INVALID_FLOOR_RULE');
    for (const [major, floor] of Object.entries(majors)) {
      const v = stable(floor);
      if (!v || String(v[0]) !== major) throw Error('INVALID_MAJOR_FLOOR');
    }
  }
  for (const item of p.lockfiles) {
    if (!obj(item) || typeof item.path !== 'string' ||
        !/^(?:[a-zA-Z0-9_.-]+\/)*package-lock\.json$/.test(item.path) ||
        item.path.split('/').some(s => s === '.' || s === '..') || paths.has(item.path) ||
        !Array.isArray(item.required) || new Set(item.required).size !== item.required.length ||
        item.required.some(n => !Object.hasOwn(p.floors,n))) throw Error('INVALID_LOCKFILE_RULE');
    paths.add(item.path);
  }
  return p;
}
function lockName(key) {
  const i = key.lastIndexOf('node_modules/');
  return i < 0 ? null : key.slice(i + 'node_modules/'.length);
}
function evaluate(policy, loadLock) {
  const failures = [], checked = [];
  let p;
  try { p = validatePolicy(policy); }
  catch (e) { return {ok:false, checked, failures:[{code:e.message}]}; }
  for (const rule of p.lockfiles) {
    let lock;
    try { lock = loadLock(rule.path); }
    catch { failures.push({code:'LOCKFILE_UNREADABLE',lockfile:rule.path}); continue; }
    if (!obj(lock) || ![2,3].includes(lock.lockfileVersion) || !obj(lock.packages) ||
        !obj(lock.packages[''])) {
      failures.push({code:'INVALID_LOCKFILE',lockfile:rule.path}); continue;
    }
    const counts = Object.fromEntries(Object.keys(p.floors).map(k=>[k,0]));
    for (const [key, meta] of Object.entries(lock.packages)) {
      if (key === '') continue;
      const name = lockName(key);
      if (!name) continue;
      if (!obj(meta) || !packageName(name)) {
        failures.push({code:'INVALID_PACKAGE_ENTRY',lockfile:rule.path,path:key}); continue;
      }
      const identities = [...new Set([name, ...(typeof meta.name === 'string' ? [meta.name] : [])])];
      for (const n of identities) {
        if (p.banned.includes(n)) failures.push({code:'BANNED_PACKAGE',lockfile:rule.path,path:key,package:n});
        if (!Object.hasOwn(p.floors,n)) continue;
        counts[n]++;
        const version = stable(meta.version);
        if (!version) {
          failures.push({code:'NON_STABLE_VERSION',lockfile:rule.path,path:key,package:n}); continue;
        }
        const floor = p.floors[n][String(version[0])];
        if (!floor) {
          failures.push({code:'UNAPPROVED_MAJOR',lockfile:rule.path,path:key,package:n,version:meta.version}); continue;
        }
        if (!atLeast(version,stable(floor)))
          failures.push({code:'BELOW_FLOOR',lockfile:rule.path,path:key,package:n,version:meta.version,minimum:floor});
      }
    }
    for (const n of rule.required) if (!counts[n])
      failures.push({code:'REQUIRED_PACKAGE_MISSING',lockfile:rule.path,package:n});
    checked.push({lockfile:rule.path,controlledEntries:counts});
  }
  return {ok:failures.length===0,checked,failures};
}
function main() {
  const root = path.resolve(__dirname,'..');
  let result;
  try {
    const policy = JSON.parse(fs.readFileSync(path.join(__dirname,'dep-floor-policy.json'),'utf8'));
    result = evaluate(policy, f => JSON.parse(fs.readFileSync(path.join(root,f),'utf8')));
  } catch { result={ok:false,checked:[],failures:[{code:'POLICY_UNREADABLE'}]}; }
  console.log(JSON.stringify(result));
  process.exitCode = result.ok ? 0 : 1;
}
if (require.main === module) main();
module.exports = {evaluate,stable};
