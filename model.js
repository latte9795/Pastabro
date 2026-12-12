/* Pasta Bro 매출 분석 모델 — 화면과 무관한 계산만 모아 둔 파일
   날짜는 전부 '1970-01-01부터 며칠째'(dayNum) 정수로 다룬다. 시간대 때문에 하루씩 밀리는 일을 막기 위함. */
(function(root){
"use strict";

// ───────── 날짜 ─────────
const DOWK=["일","월","화","수","목","금","토"];
const toN=(y,m,d)=>Math.round(Date.UTC(y,m-1,d)/864e5);
const fromN=n=>{const d=new Date(n*864e5);return{y:d.getUTCFullYear(),m:d.getUTCMonth()+1,d:d.getUTCDate()}};
const dowOf=n=>(((n+4)%7)+7)%7;            // 0=일
const monOf=n=>n-((dowOf(n)+6)%7);         // 그 주 월요일
const p2=v=>String(v).padStart(2,"0");
const iso=n=>{const o=fromN(n);return`${o.y}-${p2(o.m)}-${p2(o.d)}`};
const isoN=s=>{const a=s.split("-").map(Number);return toN(a[0],a[1],a[2])};
const md=n=>{const o=fromN(n);return`${o.m}/${o.d}`};
const mdw=n=>`${md(n)}(${DOWK[dowOf(n)]})`;
function todayN(){ // 한국 날짜
  const k=new Date(Date.now()+9*36e5);return Math.floor(k.getTime()/864e5);
}

// ───────── 공휴일 ─────────
// 매년 12월쯤 다음 해를 한 줄 추가하면 된다. (설·추석·부처님오신날·대체공휴일 때문에 자동 계산 불가)
// 노동절(5/1)·제헌절(7/17)은 2026년부터 공휴일.
const HOLIDAYS={
2023:"01-01 신정,01-21 설 연휴,01-22 설날,01-23 설 연휴,01-24 대체공휴일,03-01 삼일절,05-05 어린이날,05-27 부처님오신날,05-29 대체공휴일,06-06 현충일,08-15 광복절,09-28 추석 연휴,09-29 추석,09-30 추석 연휴,10-02 임시공휴일,10-03 개천절,10-09 한글날,12-25 크리스마스",
2024:"01-01 신정,02-09 설 연휴,02-10 설날,02-11 설 연휴,02-12 대체공휴일,03-01 삼일절,04-10 총선,05-05 어린이날,05-06 대체공휴일,05-15 부처님오신날,06-06 현충일,08-15 광복절,09-16 추석 연휴,09-17 추석,09-18 추석 연휴,10-01 임시공휴일,10-03 개천절,10-09 한글날,12-25 크리스마스",
2025:"01-01 신정,01-27 임시공휴일,01-28 설 연휴,01-29 설날,01-30 설 연휴,03-01 삼일절,03-03 대체공휴일,05-05 어린이날,05-06 대체공휴일,06-03 대통령 선거,06-06 현충일,08-15 광복절,10-03 개천절,10-05 추석 연휴,10-06 추석,10-07 추석 연휴,10-08 대체공휴일,10-09 한글날,12-25 크리스마스",
2026:"01-01 신정,02-16 설 연휴,02-17 설날,02-18 설 연휴,03-01 삼일절,03-02 대체공휴일,05-01 노동절,05-05 어린이날,05-24 부처님오신날,05-25 대체공휴일,06-03 지방선거,06-06 현충일,07-17 제헌절,08-15 광복절,08-17 대체공휴일,09-24 추석 연휴,09-25 추석,09-26 추석 연휴,10-03 개천절,10-05 대체공휴일,10-09 한글날,12-25 크리스마스",
2027:"01-01 신정,02-06 설 연휴,02-07 설날,02-08 설 연휴,02-09 대체공휴일,03-01 삼일절,05-01 노동절,05-03 대체공휴일,05-05 어린이날,05-13 부처님오신날,06-06 현충일,07-17 제헌절,07-19 대체공휴일,08-15 광복절,08-16 대체공휴일,09-14 추석 연휴,09-15 추석,09-16 추석 연휴,10-03 개천절,10-04 대체공휴일,10-09 한글날,10-11 대체공휴일,12-25 크리스마스,12-27 대체공휴일"
};
const HOL=new Map();
Object.entries(HOLIDAYS).forEach(([y,s])=>s.split(",").forEach(x=>{const i=x.indexOf(" ");HOL.set(isoN(y+"-"+x.slice(0,i)),x.slice(i+1))}));
const HOL_LAST_YEAR=Math.max(...Object.keys(HOLIDAYS).map(Number));
// 쉬는 날은 아니지만 매출이 움직이는 날
const DAYS={"12-25":["xmas","크리스마스"],"12-24":["eve","크리스마스 이브"],"12-31":["nye","12월 31일"],"03-14":["white","화이트데이"],"02-14":["val","밸런타인데이"],"05-08":["parents","어버이날"]};

// 그날의 이벤트: 모델에서 같은 key끼리 효과를 묶어서 학습한다
function eventOf(n){
  const k=iso(n).slice(5);
  if(DAYS[k])return{key:DAYS[k][0],name:DAYS[k][1]};
  const w=dowOf(n),we=w===0||w===6;
  if(HOL.has(n))return{key:we?"hol_we":"hol_wd",name:HOL.get(n)};
  if(!we&&HOL.has(n+1))return{key:"pre",name:HOL.get(n+1)+" 전날"};
  return null;
}

// ───────── 통계 도구 ─────────
const sum=a=>a.reduce((s,v)=>s+v,0);
const mean=a=>a.length?sum(a)/a.length:NaN;
function median(a){if(!a.length)return NaN;const b=a.slice().sort((x,y)=>x-y),m=b.length>>1;return b.length%2?b[m]:(b[m-1]+b[m])/2}
function quantile(a,q){if(!a.length)return NaN;const b=a.slice().sort((x,y)=>x-y),i=(b.length-1)*q,l=Math.floor(i);return b[l]+(b[Math.min(l+1,b.length-1)]-b[l])*(i-l)}
function solve(A,y){ // 가우스 소거
  const M=A.map((r,i)=>[...r,y[i]]),N=y.length;
  for(let i=0;i<N;i++){
    let p=i;for(let j=i+1;j<N;j++)if(Math.abs(M[j][i])>Math.abs(M[p][i]))p=j;
    [M[i],M[p]]=[M[p],M[i]];
    for(let j=0;j<N;j++)if(j!==i){const f=M[j][i]/M[i][i];for(let k=i;k<=N;k++)M[j][k]-=f*M[i][k]}
  }
  return M.map((r,i)=>r[N]/r[i]);
}

// ───────── 예측 모델 ─────────
// 예상 매출 = 최근 4주 수준 × 요일 힘 × 기념일 효과 × 날씨 효과   (홀과 배달을 따로 계산해서 더함)
const CH=["hall","dl"];
// 평일 공휴일과 크리스마스는 무슨 요일이든 비슷하게 팔린다 → 요일 힘 대신 주 평균을 기준으로 효과를 잰다
const FLAT=new Set(["xmas","hol_wd"]);
const dowF=(di,n,e)=>e&&FLAT.has(e.key)?1:di[dowOf(n)];
const HIST=1100;                 // 학습에 쓰는 과거 일수(약 3년)
// 눈 자료가 따로 없어서 강수와 기온으로 짐작한다: 1mm 이상, 최저 0℃ 이하, 최고 4℃ 이하
const isSnow=w=>w.rain>=1&&w.tn<=0&&w.tx<=4;
const isCold=w=>w.tn<=-10;                  // 한파: 아침 최저 −10℃ 이하
// 비(20mm당 1) / 눈 / 추위(최저 −5℃ 아래로 5℃마다 1) / 폭염
const wxVec=w=>{const s=isSnow(w);return[s?0:Math.min(w.rain,40)/20,s?1:0,Math.min(Math.max(-5-w.tn,0),10)/5,w.tx>=32?1:0]};
const IX=[0,1,2,3];
const hasWx=w=>w&&isFinite(w.rain)&&isFinite(w.tx)&&isFinite(w.tn);

/* rows: [{n,total,hall,dl,...}] (total>0만), wx: Map(dayNum→{tx,tn,rain,cloud}), origin: 이 날 '이전' 데이터만 사용 */
function train(rows,wx,origin,opt){
  opt=opt||{};
  const R=rows.filter(r=>r.n<origin&&r.n>=origin-HIST);
  if(R.length<56)return null;
  const ev=R.map(r=>eventOf(r.n));
  const out={origin,ch:{},ratio:{}};
  for(const c of CH){
    // 요일 힘: 최근 26주, 기념일 제외
    const by=[[],[],[],[],[],[],[]];
    R.forEach((r,i)=>{if(!ev[i]&&r.n>=origin-182)by[dowOf(r.n)].push(r[c])});
    const dm=by.map(mean),all=mean(dm.filter(isFinite));
    const di=dm.map(v=>isFinite(v)&&v>0?v/all:1);
    const adj=R.map((r,i)=>ev[i]?NaN:r[c]/di[dowOf(r.n)]);
    // 최근 4주 수준 (자료가 모자라면 8주)
    const lv=k=>R.map((r,i)=>r.n>=origin-k?adj[i]:NaN).filter(isFinite);
    let L=lv(28);if(L.length<10)L=lv(56);if(!L.length)return null;
    const level=mean(L);
    // 그 시기 평소 수준(앞뒤 4주 중앙값) 대비 비율 → 기념일·날씨 효과의 재료
    const ratio=new Array(R.length).fill(NaN);
    let a=0,b=0;
    for(let i=0;i<R.length;i++){
      while(R[a].n<R[i].n-28)a++;
      while(b<R.length&&R[b].n<=R[i].n+28)b++;
      const win=[];for(let j=a;j<b;j++)if(isFinite(adj[j]))win.push(adj[j]);
      if(win.length>=10)ratio[i]=R[i][c]/dowF(di,R[i].n,ev[i])/median(win);
    }
    const g={};
    ratio.forEach((v,i)=>{if(ev[i]&&v>0)(g[ev[i].key]=g[ev[i].key]||[]).push(Math.log(v))});
    const evf={},evn={};
    for(const k in g){ // 표본이 적은 효과는 '효과 없음' 쪽으로 살짝 당김 (크리스마스는 매년 뚜렷해서 예외)
      const sh=(k==="xmas"||k==="eve")?0:1;evf[k]=Math.exp(sum(g[k])/(g[k].length+sh));evn[k]=g[k].length;
    }
    // 날씨: 평소 대비 비율(log)을 비·눈·추위·폭염으로 설명 (릿지 회귀)
    let beta=IX.map(()=>0),mu=IX.map(()=>0);
    if(!opt.noWx){
      const X=[],Y=[];
      ratio.forEach((v,i)=>{const w=wx&&wx.get(R[i].n);if(ev[i]||!(v>0)||!hasWx(w))return;const l=Math.log(v);if(Math.abs(l)<.6){X.push(wxVec(w));Y.push(l)}});
      if(X.length>200){
        mu=IX.map(j=>mean(X.map(x=>x[j])));const my=mean(Y);
        const A=IX.map(i=>IX.map(j=>sum(X.map(x=>(x[i]-mu[i])*(x[j]-mu[j])))+(i===j?5:0)));
        beta=solve(A,IX.map(j=>sum(X.map((x,k)=>(x[j]-mu[j])*(Y[k]-my)))));
      }
    }
    out.ch[c]={di,level,evf,evn,beta,mu};
    out.ratio[c]=R.map((r,i)=>({n:r.n,v:ratio[i],ev:ev[i]&&ev[i].key}));
  }
  return out;
}
function wxFactor(m,c,w){
  if(!hasWx(w))return 1;
  const p=m.ch[c],x=wxVec(w);return Math.exp(sum(x.map((v,j)=>(v-p.mu[j])*p.beta[j])));
}
function predict(m,n,w){
  const e=eventOf(n),o={n,ev:e,noWx:0};              // noWx: 날씨 효과를 빼기 전 예상
  for(const c of CH){
    const p=m.ch[c];
    const v=p.level*dowF(p.di,n,e)*(e&&p.evf[e.key]||1);
    o.noWx+=v;o[c]=v*wxFactor(m,c,w);
  }
  o.total=o.hall+o.dl;
  o.usual=CH.reduce((s,c)=>s+m.ch[c].level*m.ch[c].di[dowOf(n)],0); // 기념일·날씨를 뺀 '평소 그 요일'
  return o;
}
// 과거 여러 주를 '그 주 월요일에 예상했다면'으로 재현해 실제와의 오차를 잰다
function backtest(rows,wx,lastMon,weeks,opt){
  const map=new Map(rows.map(r=>[r.n,r])),day=[],wk=[],nv=[];
  for(let k=weeks;k>=1;k--){
    const mon=lastMon-7*k,m=train(rows,wx,mon,opt);if(!m)continue;
    let a=0,f=0,v=0,c=0;
    for(let i=0;i<7;i++){
      const r=map.get(mon+i);if(!r)continue;
      const q=predict(m,mon+i,wx&&wx.get(mon+i)).total,l=map.get(mon+i-7);
      day.push(Math.abs(q-r.total)/r.total);a+=r.total;f+=q;v+=l?l.total:q;c++;
    }
    if(c>=5){wk.push((f-a)/a);nv.push((v-a)/a)}
  }
  const abs=a=>a.map(Math.abs);
  return{weeks:wk.length,days:day,day:mean(day),week:mean(abs(wk)),weekP80:quantile(abs(wk),.8),naive:mean(abs(nv)),errs:wk};
}
// 계절별로 볼 날씨. base는 비교 기준이 되는 '평범한 날'
const SEASONS={
win:{name:"겨울",months:[12,1,2],base:w=>w.rain<1&&w.tx>0&&!isCold(w),defs:[["눈·진눈깨비",isSnow],["겨울비",w=>w.rain>=1&&!isSnow(w)],["한파 −10℃ 이하",isCold],["종일 영하",w=>w.tx<=0]]},
mid:{name:"봄·가을",months:[3,4,5,9,10,11],base:w=>w.rain<1&&w.tn>0,defs:[["비 5~20mm",w=>w.rain>=5&&w.rain<20],["큰비 20mm 이상",w=>w.rain>=20],["아침 영하",w=>w.tn<=0]]},
sum:{name:"여름",months:[6,7,8],base:w=>w.rain<1&&w.tx<32,defs:[["비 5~20mm",w=>w.rain>=5&&w.rain<20],["큰비 20mm 이상",w=>w.rain>=20],["폭염 32℃ 이상",w=>w.tx>=32],["열대야 25℃ 이상",w=>w.tn>=25]]}};
const seasonOf=n=>Object.keys(SEASONS).find(k=>SEASONS[k].months.includes(fromN(n).m));
// 그 계절의 날씨별 '평범한 날 대비' 중앙값 (기념일 제외)
function weatherEffects(m,wx,season){
  const S=SEASONS[season];
  const pick=(c,f)=>m.ratio[c].filter(r=>!r.ev&&r.v>0&&S.months.includes(fromN(r.n).m)&&hasWx(wx.get(r.n))&&f(wx.get(r.n))).map(r=>r.v);
  const b={hall:median(pick("hall",S.base)),dl:median(pick("dl",S.base))};
  return S.defs.map(([name,f])=>{const h=pick("hall",f),d=pick("dl",f);return{name,n:h.length,hall:median(h)/b.hall-1,dl:median(d)/b.dl-1}});
}

// ───────── 시트 읽기 ─────────
function num(v){
  if(typeof v==="number")return isNaN(v)?0:v;
  if(typeof v==="string"){const c=v.replace(/[₩,원\s]/g,"");if(!c||c==="-")return 0;const n=Number(c);return isNaN(n)?0:n}
  return 0;
}
// 시트 제목 → 항목. '선결제'는 배민(앱에서 미리 결제된 주문), '쿠팡매출'은 쿠팡이츠.
// 선결제(매출x)=장부 충전금, 바로고 잔액=배달대행 잔고라서 매출에 넣지 않는다.
function mapCols(headers){
  const h=headers.map(x=>String(x==null?"":x).replace(/\s/g,"")),f=re=>h.findIndex(x=>re.test(x));
  const bm=f(/^배민(매출)?$/);
  return{total:f(/^총매출$/),card:f(/^카드/),cash:f(/^현금/),easy:f(/^(간편결제|제로페이|토스)/),preUsed:f(/^선결제\(?차감/),seoul:f(/^서울페이/),transfer:f(/^계좌이체/),
    bmCard:f(/^배민현장카드/),bmCash:f(/^배민현장현금/),baemin:bm>=0?bm:f(/^선결제$/),coupang:f(/^쿠팡/),yogiyo:f(/^요기요/),ddang:f(/^땡겨요/),note:f(/취소/),preSold:f(/^선결제\(?매출/)};
}
const PAY=[["card","카드"],["cash","현금"],["easy","간편결제"],["preUsed","선결제 차감"],["seoul","서울페이"],["transfer","계좌이체"]];
function makeRow(n,r,c,total){
  const g=k=>c[k]>=0?num(r[c[k]]):0,o={n,total,pay:{}};
  PAY.forEach(([k])=>o.pay[k]=g(k));
  o.hall=sum(PAY.map(([k])=>o.pay[k]));
  o.baemin=g("baemin")+g("bmCard")+g("bmCash");o.coupang=g("coupang");o.etc=g("yogiyo")+g("ddang");
  o.dl=o.baemin+o.coupang+o.etc;
  o.gap=o.hall+o.dl-total;                      // 항목 합계와 총매출의 차이(입력 점검용)
  const t=c.note>=0?String(r[c.note]==null?"":r[c.note]).trim():"";
  o.note=/^없음|^$|^-$|^0$/.test(t)?"":t;
  return o;
}

const api={DOWK,toN,fromN,dowOf,monOf,iso,isoN,md,mdw,todayN,HOL,HOL_LAST_YEAR,eventOf,sum,mean,median,train,predict,wxFactor,backtest,weatherEffects,SEASONS,seasonOf,isSnow,isCold,num,mapCols,makeRow,PAY,hasWx};
if(typeof module!=="undefined"&&module.exports)module.exports=api;else root.PBModel=api;
})(typeof window!=="undefined"?window:globalThis);
