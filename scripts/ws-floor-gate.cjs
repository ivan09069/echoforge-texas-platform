const fs=require('node:fs');
const paths=process.argv.slice(2);
for(const f of paths.length?paths:['package-lock.json','contracts/package-lock.json']){
 const lock=JSON.parse(fs.readFileSync(f,'utf8'));
 if(!lock.packages)throw Error('Missing packages map: '+f);
 let count=0;
 for(const [path,meta] of Object.entries(lock.packages)){
  if(!/(^|\/)node_modules\/ws$/.test(path))continue;
  count++;
  const m=/^(\d+)\.(\d+)\.(\d+)$/.exec(meta.version);
  if(!m)throw Error('Non-stable or missing version: '+path);
  const [,a,b,c]=m.map(Number);
  if(!((a===8&&(b>23||b===23&&c>=1))||(a===7&&(b>5||b===5&&c>=14))))throw Error(f+': '+path+'@'+meta.version);
 }
 if(!count)throw Error('Expected ws entries missing: '+f);
 console.log('PASS '+f+' ('+count+' ws entries)');
}
