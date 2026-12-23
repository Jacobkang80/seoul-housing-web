import test from'node:test';import assert from'node:assert/strict';import fs from'node:fs/promises';import{pageHtml,safeSnapshot}from'./scripts/export-static.mjs';import{mergeSnapshot,hasCompleteCoverage}from'./scripts/collect.mjs';import{filterListings,change}from'./lib/domain.mjs';
test('Pages HTML uses relative paths and includes home-screen manifest',async()=>{const h=await pageHtml();assert(h.includes('href="./manifest.webmanifest"'));assert(!h.includes('석우'));assert(!h.includes('docs.google.com'));assert(!h.includes('TOP 3'));new Function(h.match(/<script>([\s\S]*?)<\/script>/)[1])});
test('incomplete refresh retains the valid series and original timestamp',()=>{const old={updated:'2026-10-31',monthly84:[{sale:20}],recordCount:10,coverage:[]};const j=mergeSnapshot(old,{monthly84:[],recordCount:0},{},['source failed'],new Date());assert.deepEqual(j.monthly84,old.monthly84);assert.equal(j.updated,old.updated);assert(j.coverageErrors.length);assert(!('sheetUrl'in j))});
test('25억원 excluded and all eligible listings retained',()=>{const base={district:'송파구',subwayStation:'역',subwayMin:5,shuttleStop:'정류장',shuttleMin:5,source:'https://example.org',verifiedDate:'2026-10-30'};assert.equal(filterListings([20,21,22,23,24,25].map(price=>({...base,price})),{budget:25,walk:10},new Date('2026-10-31')).length,5)});
test('previous calendar month is required for percentage',()=>assert.equal(change([{month:'2026-07',sale:10},{month:'2026-09',sale:12}],'sale').pct,null));
test('public data contains all districts and no private Sheet link',async()=>{const j=JSON.parse(await fs.readFile('data/snapshot.json','utf8'));assert(j.monthly84.length>=900);assert.equal(new Set(j.monthly84.map(x=>x.district)).size,8);assert(!JSON.stringify(j).includes('docs.google.com'))});
test('embedded JSON is safe and reversible',()=>{const j={name:'서울 </script> & 값'};assert.deepEqual(JSON.parse(safeSnapshot(j)),j);assert(!safeSnapshot(j).includes('<'))});
test('manifest and PNG icons are valid',async()=>{const j=JSON.parse(await fs.readFile('web/pwa/manifest.webmanifest','utf8'));assert.equal(j.start_url,'./');assert.equal(j.scope,'./');assert.equal(j.display,'standalone');for(const icon of j.icons){const b=await fs.readFile('web/pwa/'+icon.src.slice(2));const n=+icon.sizes.split('x')[0];assert.equal(b.readUInt32BE(16),n);assert.equal(b.readUInt32BE(20),n)}});
test('service worker bounds cache-busting JSON and labels offline data',async()=>{const vm=await import('node:vm');let failed=false;const entries=new Map(),handlers={};const cache={put:async(key,response)=>entries.set(key.url||String(key),response),match:async key=>entries.get(key.url||String(key))};const context={self:{location:{origin:'https://example.com',href:'https://example.com/seoul-housing-web/sw.js'},addEventListener:(name,fn)=>handlers[name]=fn},caches:{open:async()=>cache},URL,Request,Response,Headers,fetch:async()=>{if(failed)throw Error('offline');return new Response('{"sale":20}',{headers:{'Content-Type':'application/json'}})}};vm.runInNewContext(await fs.readFile('web/pwa/sw.js','utf8'),context);async function load(n){let result;handlers.fetch({request:new Request('https://example.com/seoul-housing-web/data/snapshot.json?ts='+n),respondWith:p=>result=p});return result}await load(1);await load(2);assert.equal(entries.size,1);failed=true;const response=await load(3);assert.equal(response.headers.get('X-Seoul-Offline'),'1');assert.equal((await response.json()).sale,20)});

test('all annual source scopes are required before replacing good data',()=>{const coverage=[];for(const district of ['강남구','서초구','송파구','동작구','마포구','용산구','성동구','광진구']){for(let year=2016;year<=2026;year++)coverage.push({kind:'sale',district,year,complete:true});coverage.push({kind:'rent',district,year:2026,complete:true})}for(let year=2016;year<2026;year++)coverage.push({kind:'rent',district:'서울8구',year,complete:true});assert(hasCompleteCoverage(coverage,2026));coverage.pop();assert(!hasCompleteCoverage(coverage,2026))});

// Stable synthetic fixture: production feed changes on every scheduled collection.
const fixtureCalendar=()=>{
 const source='https://www.applyhome.co.kr/ai/aib/selectSubscrptCalenderView.do';
 const event=(id,name,district,type,start,subtype='')=>({id,name,district,type,start,end:start,source,subtype,verification:'calendar',state:'scheduled'});
 return {version:1,status:'ok',lastAttempt:'2026-12-23T09:39:00+09:00',lastSuccess:'2026-12-23T09:39:00+09:00',months:['2026-12','2027-01'],events:[
 event('a','테스트 A','영등포구','무순위','2026-12-28'),
 event('b','테스트 B','동대문구','특별공급','2026-12-31'),
 event('c','테스트 B','동대문구','1순위','2027-01-04','해당지역'),
 event('d','테스트 B','동대문구','1순위','2027-01-05','기타지역'),
 event('e','테스트 B','동대문구','2순위','2027-01-06'),
 event('f','테스트 C','영등포구','1순위','2027-01-04','해당지역'),
 event('g','테스트 C','영등포구','1순위','2027-01-05','기타지역'),
 event('h','테스트 C','영등포구','2순위','2027-01-06'),
 event('past','종료된 테스트','서울(구 미확인)','무순위','2026-12-01')]};
};
test('ApplyHome calendar validates public-only Seoul source, dates and IDs',async()=>{
 const {validateCalendar}=await import('./lib/domain.mjs');
 const j=fixtureCalendar();
 const verified=validateCalendar(j);
 assert(verified.events.length>0);assert.equal(verified.events.length,j.events.length);
 const mutate=(change)=>{const copy=structuredClone(j);change(copy);return copy};
 assert.throws(()=>validateCalendar(mutate(x=>x.events.push(x.events[0]))),/duplicate/);
 assert.throws(()=>validateCalendar(mutate(x=>x.events[0].source='https://applyhome.co.kr.example.org/a')),/Invalid/);
 assert.throws(()=>validateCalendar(mutate(x=>x.events[0].start='2026-02-30')),/Invalid/);
 assert.throws(()=>validateCalendar(mutate(x=>x.events[0].district='부산')),/Invalid/);
 assert(!('privateInfo' in validateCalendar(mutate(x=>x.events[0].privateInfo='not published')).events[0]));
});
test('calendar filter, Korean year rollover and unknown district are distinct from price filters',async()=>{
 const {validateCalendar,calendarRows,SEOUL_DISTRICTS}=await import('./lib/domain.mjs');
 const j=validateCalendar(fixtureCalendar());
 const date='2026-12-23',rows=calendarRows(j,{date});
 assert.equal(SEOUL_DISTRICTS.length,25);assert.equal(new Set(rows.map(x=>x.name)).size,3);assert.equal(rows.length,8);
 assert(rows.some(x=>x.start==='2027-01-04'&&x.subtype==='해당지역'));
 assert.equal(calendarRows(j,{date,district:'영등포구'}).length,4);
 assert.equal(calendarRows(j,{date,district:'core'}).length,0);
 assert.equal(calendarRows(j,{date,type:'무순위'}).length,1);
 assert.equal(calendarRows(j,{date,includePast:true}).length,j.events.length);
 assert(calendarRows(j,{date,includePast:true,district:'서울(구 미확인)'}).length>0);
});
test('freshness distinguishes empty confirmed results, stale, partial and failed records',async()=>{
 const {validateCalendar,calendarFreshness,calendarRows}=await import('./lib/domain.mjs');
 const j=validateCalendar(fixtureCalendar());
 assert.equal(calendarFreshness(j,new Date('2026-12-23T10:00:00+09:00')),'ok');
 assert.equal(calendarFreshness(j,new Date('2026-12-25T10:00:00+09:00')),'stale');
 for(const status of ['partial','error']){const failed={...j,status};assert.equal(calendarFreshness(failed),status);assert.equal(calendarRows(failed,{date:'2026-12-23'}).length,8)}
 assert.equal(calendarFreshness(null),'missing');
 assert.equal(calendarRows({...j,events:[]},{date:'2026-12-23'}).length,0);
});
test('static export publishes calendar independently of stale real estate records',async()=>{
 const {exportStatic}=await import('./scripts/export-static.mjs');
 const before=JSON.parse(await fs.readFile('data/snapshot.json','utf8'));
 await exportStatic();
 const p=JSON.parse(await fs.readFile('public/data/snapshot.json','utf8'));
 const c=JSON.parse(await fs.readFile('public/data/applyhome-calendar.json','utf8'));
 assert.deepEqual(p.calendar,c);assert.deepEqual(p.monthly84,before.monthly84);assert.equal(p.updated,before.updated);
 assert.equal(p.announcements.length,c.events.length);assert.equal(p.eventsLoaded,c.status==='ok');
 const h=await fs.readFile('public/index.html','utf8');
 assert.deepEqual(JSON.parse(h.match(/<script id="seoul-data" type="application\/json">([\s\S]*?)<\/script>/)[1]).calendar,c);
});

test('the core ApplyHome filter is exactly the same eight monitored districts',async()=>{
 const {CORE_DISTRICTS,DISTRICTS,calendarRows}=await import('./lib/domain.mjs');
 assert.deepEqual(CORE_DISTRICTS,DISTRICTS);
 const feed=fixtureCalendar();
 for(const district of DISTRICTS)feed.events.push({...feed.events[0],id:district,district});
 assert.deepEqual(new Set(calendarRows(feed,{date:'2026-12-23',district:'core'}).map(r=>r.district)),new Set(DISTRICTS));
});
test('successful scope refresh survives an unrelated failure, without erasing stale rows or falsifying dates',()=>{
 const now=new Date('2026-12-23T03:00:00Z'),stamp='2026-12-23T02:50:00Z',oldStamp='2026-12-18T01:30:00Z';
 const coverage=(kind,district,checkedAt)=>({kind,district,year:2026,checkedAt,complete:true});
 const row=(district,month,sale,rent)=>({district,month,sale,rent,saleCount:sale?1:0,rentCount:rent?1:0,saleSumManwon:sale?sale*10000:0,rentSumManwon:rent?rent*10000:0});
 const old={updated:oldStamp,coverage:[coverage('sale','마포구',oldStamp),coverage('rent','마포구',oldStamp),coverage('sale','성동구',oldStamp)],monthly84:[row('마포구','2026-12',20,9),row('마포구','2026-11',19,8),row('성동구','2026-12',17,null)]};
 const prices={coverage:[coverage('sale','마포구',stamp),coverage('rent','마포구',oldStamp),coverage('sale','성동구','2026-12-17T00:00:00Z')],monthly84:[row('마포구','2026-12',21,1),row('성동구','2026-12',1,null)]};
 const j=mergeSnapshot(old,prices,{},[{kind:'rent',district:'마포구',error:'HTTP 503'}],now);
 assert.equal(j.updated,oldStamp);assert.equal(j.lastAttempt,now.toISOString());
 assert.equal(j.sourceStatus.prices,'partial');
 assert.equal(j.monthly84.find(r=>r.district==='마포구'&&r.month==='2026-12').sale,21);
 assert.equal(j.monthly84.find(r=>r.district==='마포구'&&r.month==='2026-12').rent,9);
 assert.equal(j.monthly84.find(r=>r.district==='마포구'&&r.month==='2026-11').sale,null);
 assert.equal(j.monthly84.find(r=>r.district==='마포구'&&r.month==='2026-11').rent,8);
 assert.equal(j.monthly84.find(r=>r.district==='성동구').sale,17);
 assert.equal(j.recordCount,4);
});
test('full freshness can recover across separate successful runs but cannot be faked by a recent attempt',async()=>{
 const {DISTRICTS,priceRefreshHealth}=await import('./lib/domain.mjs');
 const stamp='2026-12-22T21:00:00Z',now=new Date('2026-12-23T03:00:00Z');
 const coverage=[];for(const district of DISTRICTS){for(let year=2016;year<=2026;year++)coverage.push({kind:'sale',district,year,complete:true,checkedAt:stamp});coverage.push({kind:'rent',district,year:2026,complete:true,checkedAt:stamp})}for(let year=2016;year<2026;year++)coverage.push({kind:'rent',district:'서울8구',year,complete:true,checkedAt:stamp});
 const old={updated:'2026-12-18T01:00:00Z',monthly84:[{district:'마포구',month:'2026-12',sale:20,saleCount:1}],coverage};
 assert.equal(priceRefreshHealth(coverage,now).allFresh,true);
 assert.equal(mergeSnapshot(old,{}, {},[],now).updated,new Date(stamp).toISOString());
 coverage.find(c=>c.kind==='rent'&&c.district==='성동구'&&c.year===2026).checkedAt='2026-12-18T01:00:00Z';
 assert.equal(priceRefreshHealth(coverage,now).rent,7);
 assert.equal(mergeSnapshot(old,{}, {},[],now).updated,old.updated);
});
