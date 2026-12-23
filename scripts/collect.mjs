import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {DISTRICTS,priceRefreshHealth} from '../lib/domain.mjs';
const exec=promisify(execFile),root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const key=c=>[c.kind,c.district,c.year].join('|');
const koreanYear=now=>Number(new Intl.DateTimeFormat('en',{timeZone:'Asia/Seoul',year:'numeric'}).format(now));
export function hasCompleteCoverage(coverage,year){
 const has=(kind,district,y)=>coverage?.some(c=>c.kind===kind&&c.district===district&&c.year===y&&c.complete===true);
 return DISTRICTS.every(d=>Array.from({length:11},(_,i)=>year-i).every(y=>has('sale',d,y))&&has('rent',d,year))&&Array.from({length:10},(_,i)=>year-i-1).every(y=>has('rent','서울8구',y));
}
// A successful complete source scope is atomic. Never replace another district,
// type or year with partial/old cache data. A valid empty scope can remove rows.
export function mergeSnapshot(old,prices,notices,errors,now){
 const year=koreanYear(now),coverage=new Map((old.coverage||[]).map(c=>[key(c),c])),replaced=new Set();
 if(Array.isArray(prices.monthly84)){
  for(const c of prices.coverage||[]){
   const t=Date.parse(c.checkedAt),k=key(c),prior=coverage.get(k);
   if(c.complete!==true||!Number.isFinite(t)||t>+now||t<=(Date.parse(prior?.checkedAt)||0))continue;
   if(!['sale','rent'].includes(c.kind)||!Number.isInteger(c.year)||!((c.kind==='rent'&&c.district==='서울8구'&&c.year<year)||DISTRICTS.includes(c.district)))continue;
   coverage.set(k,c);replaced.add(k);
  }
 }
 let monthly84=old.monthly84||[];
 if(replaced.size){
  const id=r=>r.district+'|'+r.month,oldRows=new Map(monthly84.map(r=>[id(r),r])),newRows=new Map(prices.monthly84.map(r=>[id(r),r]));
  const merged=[];
  for(const i of new Set([...oldRows.keys(),...newRows.keys()])){
   const before=oldRows.get(i),after=newRows.get(i),r=before||after,y=Number(r.month.slice(0,4));
   const row={...r};
   for(const kind of ['sale','rent']){
    const scope=key({kind,district:kind==='rent'&&y<year?'서울8구':r.district,year:y});
    const source=replaced.has(scope)?after:before;
    row[kind]=source?.[kind]??null;
    row[kind+'Count']=source?.[kind+'Count']??0;
    row[kind+'SumManwon']=source?.[kind+'SumManwon']??0;
   }
   if(row.saleCount||row.rentCount)merged.push(row);
  }
  monthly84=merged.sort((a,b)=>a.district.localeCompare(b.district)||a.month.localeCompare(b.month));
 }
 const all=[...coverage.values()],health=priceRefreshHealth(all,now),complete=hasCompleteCoverage(all,year)&&health.allFresh&&monthly84.length>0;
 const priceErrors=errors.filter(e=>e!=='공개 공고 조회');
 return {...old,version:2,metric:'apt84_monthly_mean',unit:'억원',areaMin:84,areaMaxExclusive:85,
   updated:complete?health.oldest:old.updated,lastAttempt:now.toISOString(),monthly84,
   recordCount:replaced.size?monthly84.reduce((n,r)=>n+(r.saleCount||0)+(r.rentCount||0),0):old.recordCount,coverage:all,coverageErrors:priceErrors,
   sourceStatus:{...old.sourceStatus,prices:complete&&!priceErrors.length?'available':replaced.size||health.sale||health.rent?'partial':'stale',announcements:notices.announcementStatus||old.sourceStatus?.announcements||'partial',listings:'not_connected'},
   announcements:[],eventsLoaded:false,listings:[],publicNotices:notices.notices||old.publicNotices||[],publicChecks:notices.checks||old.publicChecks||[],hostingSync:'github_pages'};
}
export async function collect(){
 const directory=path.join(root,'data'),old=JSON.parse(await fs.readFile(path.join(directory,'snapshot.json'),'utf8')),errors=[];
 for(const [script,errorFile] of [['collect-rent-archives.py',null],['collect-trade-exports.py','trade-export-errors.json'],['collect-rent-exports.py','rent-export-errors.json']]){
  if(errorFile)await fs.rm(path.join(directory,errorFile),{force:true});
  try{const r=await exec('python3',[path.join(root,'scripts',script),directory],{timeout:360000,maxBuffer:16*1024*1024});console.log(script,r.stdout)}
  catch(e){
   console.warn(script,e.stdout||'',e.stderr||'',e.killed?'timeout':'exit '+e.code);
   let details=[];if(errorFile)try{details=JSON.parse(await fs.readFile(path.join(directory,errorFile),'utf8'))}catch{}
   errors.push(...(Array.isArray(details)&&details.length?details:[script]));
  }
 }
 let prices={},notices={};
 try{await exec('python3',[path.join(root,'scripts/aggregate84.py'),directory],{timeout:60000,maxBuffer:1024*1024});prices=JSON.parse(await fs.readFile(path.join(directory,'monthly84.json'),'utf8'));if(!prices.monthly84?.length)errors.push('가격 자료 없음');if(!hasCompleteCoverage(prices.coverage,koreanYear(new Date())))errors.push('일부 연도·지역 원자료 미확인')}catch{errors.push('84㎡ 평균 집계')}
 try{const r=await exec('python3',[path.join(root,'scripts/collect-public.py')],{timeout:90000,maxBuffer:2*1024*1024});notices=JSON.parse(r.stdout)}catch{errors.push('공개 공고 조회')}
 const snapshot=mergeSnapshot(old,prices,notices,errors,new Date());
 await fs.writeFile(path.join(directory,'snapshot.tmp'),JSON.stringify(snapshot,null,2)+'\n');await fs.rename(path.join(directory,'snapshot.tmp'),path.join(directory,'snapshot.json'));
 return {snapshot,errors};
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 const{snapshot,errors}=await collect();console.log(JSON.stringify({rows:snapshot.monthly84.length,records:snapshot.recordCount,updated:snapshot.updated,health:priceRefreshHealth(snapshot.coverage),errors}));if(errors.length)process.exitCode=1;
}
