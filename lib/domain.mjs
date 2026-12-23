export const DISTRICTS=['강남구','서초구','송파구','동작구','마포구','용산구','성동구','광진구'];
export function prevMonth(s){const[y,m]=s.split('-').map(Number);return(m===1?y-1:y)+'-'+String(m===1?12:m-1).padStart(2,'0')}
export function change(rows,field){const r=rows.filter(x=>Number.isFinite(x[field])&&x[field]>0).sort((a,b)=>a.month.localeCompare(b.month));const latest=r.at(-1);if(!latest)return null;const before=r.find(x=>x.month===prevMonth(latest.month));return{month:latest.month,value:latest[field],count:latest[field+'Count']??null,pct:before?(latest[field]/before[field]-1)*100:null}}
export function isRecentVerification(value,now=new Date()){
  if(typeof value!=='string'||!Number.isFinite(+now))return false;
  if(/^\d{4}-\d{2}-\d{2}$/.test(value)){
    const date=Date.parse(value+'T00:00:00Z');
    if(!Number.isFinite(date)||new Date(date).toISOString().slice(0,10)!==value)return false;
    const today=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Seoul'}).format(now);
    const days=(Date.parse(today+'T00:00:00Z')-date)/86400000;
    return days>=0&&days<=14;
  }
  const age=+now-Date.parse(value);
  return Number.isFinite(age)&&age>=0&&age<=14*86400000;
}
export function filterListings(rows,s,now=new Date()){return rows.filter(x=>DISTRICTS.includes(x.district)&&Number.isFinite(x.price)&&x.price>0&&x.price<s.budget&&x.price<25&&Number.isFinite(x.subwayMin)&&x.subwayMin>=0&&x.subwayMin<=s.walk&&x.subwayStation&&(s.includeUnknownShuttle?(!Number.isFinite(x.shuttleMin)||(x.shuttleMin>=0&&x.shuttleMin<=s.walk)):(Number.isFinite(x.shuttleMin)&&x.shuttleMin>=0&&x.shuttleMin<=s.walk&&x.shuttleStop))&&/^https?:\/\//.test(x.source||'')&&isRecentVerification(x.verifiedDate,now)).sort((a,b)=>s.sort==='walk'?a.subwayMin-b.subwayMin||a.price-b.price:a.price-b.price||a.subwayMin-b.subwayMin)}

export const SEOUL_DISTRICTS=['강남구','강동구','강북구','강서구','관악구','광진구','구로구','금천구','노원구','도봉구','동대문구','동작구','마포구','서대문구','서초구','성동구','성북구','송파구','양천구','영등포구','용산구','은평구','종로구','중구','중랑구'];
export const CORE_DISTRICTS=DISTRICTS;
export const CALENDAR_URL='https://www.applyhome.co.kr/ai/aib/selectSubscrptCalenderView.do';
export const CALENDAR_TYPES=['특별공급','1순위','2순위','무순위','임의공급','불법행위재공급','오피스텔 등','공공지원민간임대'];
export const UNKNOWN_DISTRICT='서울(구 미확인)';
const validDay=s=>typeof s==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(s)&&Number.isFinite(Date.parse(s+'T00:00:00Z'))&&new Date(s+'T00:00:00Z').toISOString().slice(0,10)===s;
const validMonth=s=>typeof s==='string'&&/^\d{4}-(0[1-9]|1[0-2])$/.test(s);
const validStamp=s=>typeof s==='string'&&/^\d{4}-\d{2}-\d{2}T/.test(s)&&Number.isFinite(Date.parse(s));
function officialUrl(s){try{const u=new URL(s);return u.protocol==='https:'&&['www.applyhome.co.kr','static.applyhome.co.kr','applyhome.co.kr'].includes(u.hostname)&&!u.username&&!u.password}catch{return false}}
export function validateCalendar(input){
  if(!input||input.version!==1||!['ok','partial','error'].includes(input.status)||!validStamp(input.lastAttempt)||!validStamp(input.lastSuccess)||Date.parse(input.lastAttempt)<Date.parse(input.lastSuccess)||!Array.isArray(input.months)||!input.months.length||!input.months.every(validMonth)||new Set(input.months).size!==input.months.length||!Array.isArray(input.events))throw Error('Invalid ApplyHome calendar metadata');
  const ids=new Set();
  const events=input.events.map(e=>{
    if(typeof e.id!=='string'||!e.id||ids.has(e.id)||typeof e.name!=='string'||!e.name||![...SEOUL_DISTRICTS,UNKNOWN_DISTRICT].includes(e.district)||!CALENDAR_TYPES.includes(e.type)||!validDay(e.start)||!validDay(e.end)||e.end<e.start||!officialUrl(e.source)||!['detail','calendar'].includes(e.verification)||!['scheduled','cancelled','unverified'].includes(e.state))throw Error('Invalid or duplicate ApplyHome calendar event');
    ids.add(e.id);
    for(const field of ['noticeDate','winnerDate','contractStart','contractEnd'])if(e[field]!=null&&!validDay(e[field]))throw Error('Invalid ApplyHome detail date');
    if(e.contractStart&&e.contractEnd&&e.contractStart>e.contractEnd)throw Error('Invalid ApplyHome contract range');
    if(e.units!=null&&(!Number.isInteger(e.units)||e.units<1))throw Error('Invalid ApplyHome supply');
    if(e.verification==='detail'&&e.district===UNKNOWN_DISTRICT)throw Error('Detail record needs confirmed Seoul district');
    const clean={id:e.id,name:e.name,district:e.district,type:e.type,start:e.start,end:e.end,source:e.source,verification:e.verification,state:e.state};
    for(const field of ['subtype','noticeId','areas','price','address'])if(typeof e[field]==='string'&&e[field].length<=500)clean[field]=e[field];
    for(const field of ['noticeDate','winnerDate','contractStart','contractEnd','units'])if(e[field]!=null)clean[field]=e[field];
    return clean;
  });
  return {version:1,status:input.status,lastAttempt:input.lastAttempt,lastSuccess:input.lastSuccess,months:[...input.months],events};
}
export function calendarRows(calendar,{district='',type='',includePast=false,date}={}){
  return (calendar?.events||[]).filter(e=>(district===''||(district==='core'?CORE_DISTRICTS.includes(e.district):district===e.district))&&(!type||e.type===type)&&(includePast||(e.state!=='cancelled'&&e.end>=date))).sort((a,b)=>a.start.localeCompare(b.start)||a.name.localeCompare(b.name,'ko')||a.type.localeCompare(b.type,'ko'));
}
export function calendarFreshness(calendar,now=new Date()){
  if(!calendar)return 'missing';
  if(calendar.status!=='ok')return calendar.status;
  const age=+now-Date.parse(calendar.lastSuccess);
  return !Number.isFinite(age)||age<0||age>36*3600000?'stale':'ok';
}

// The current year follows Korea's calendar. Each kind is checked separately.
export function priceRefreshHealth(coverage=[],now=new Date()){
 const year=Number(new Intl.DateTimeFormat('en',{timeZone:'Asia/Seoul',year:'numeric'}).format(now));
 const fresh=c=>c?.complete===true&&Number.isFinite(Date.parse(c.checkedAt))&&+now-Date.parse(c.checkedAt)>=0&&+now-Date.parse(c.checkedAt)<=36*3600000;
 const find=(kind,district,y)=>coverage.find(c=>c.kind===kind&&c.district===district&&c.year===y);
 const current=kind=>DISTRICTS.filter(d=>fresh(find(kind,d,year))).length;
 const required=DISTRICTS.flatMap(d=>[find('sale',d,year),find('sale',d,year-1),find('rent',d,year)]);
 return {sale:current('sale'),rent:current('rent'),allFresh:required.every(fresh),oldest:required.every(fresh)?new Date(Math.min(...required.map(c=>Date.parse(c.checkedAt)))).toISOString():null};
}
