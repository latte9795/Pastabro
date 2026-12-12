/* Pasta Bro 분석 리포트 화면 (sales.html에서 사용)
   계산은 model.js, 시트 읽기 보조 함수(parseSheet·getColIdx·getRowTotal)는 sales.html에 있다. */
window.PBReport=(function(){
"use strict";
if(typeof Chart==="undefined")return{open(){document.getElementById("alytBody").innerHTML='<div class="alytErr">그래프 도구를 불러오지 못했습니다. 잠시 뒤 새로고침해 주세요.</div>'}};
const M=PBModel,{md,mdw,dowOf,monOf,iso,isoN,sum}=M;

// ───────── 색 ─────────
// 실제=빨강, 예상=초록 점선, 지난 기록=옅은 회색 / 오름=빨강, 내림=파랑(주식과 같게)
const C={act:"#b92f27",fore:"#3d9a55",green:"#196b24",g1:"#b8b9b6",g2:"#cdceca",g3:"#dfe0dc",ink:"#1a1a1a",sub:"#555554",grid:"#e9ebe8",
  sage:"#869a89",sageL:"#c1cbc2",hall:"#196b24",baemin:"#c9791a",coupang:"#4a86c8",etc:"#bcbdb9",dl:"#2c5fa8",shop:"#963130",up:"#b92f27",down:"#1f5fc4"};
const CHN=[["hall","홀"],["baemin","배민"],["coupang","쿠팡이츠"],["etc","기타(요기요·땡겨요)"]];
const YEAR_COLORS=["#196b24","#c9791a","#4a86c8","#9a6fb0","#8c8c88","#b59a4a","#5a8a8a"];

// ───────── 상태 ─────────
const S={rows:[],map:new Map(),weeks:[],failed:[],last:0,base:0,wx:new Map(),wxOk:null,bt:null,range:52,grow:"wow",share:"pct",pay:"week",cs:"week",season:M.seasonOf(M.todayN()),iss:[],years:null,models:new Map()};
const charts={};
let opened=false;

// ───────── 표시 도구 ─────────
const el=id=>document.getElementById(id);
const esc=v=>String(v==null?"":v).replace(/[&<>"']/g,m=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[m]));
function won(v){ // 1,234만 / 1억 234만
  if(v==null||!isFinite(v))return"-";
  const s=v<0?"-":"",m=Math.round(Math.abs(v)/1e4),e=Math.floor(m/1e4),r=m%1e4;
  if(!m)return"0";
  return s+(e?`${e}억${r?" "+r.toLocaleString()+"만":""}`:m.toLocaleString()+"만");
}
const full=v=>v==null?"-":"₩"+Math.round(v).toLocaleString();
const flat=p=>p==null||!isFinite(p)||Math.abs(p)<.0005;
const pct=p=>p==null||!isFinite(p)?"-":(flat(p)?"":p>0?"▲":"▼")+(Math.abs(p)*100).toFixed(1)+"%";
const cls=p=>flat(p)?"neu":p>0?"up":"down";
const chg=p=>`<span class="${cls(p)}">${pct(p)}</span>`;
const eun=w=>{const c=w.charCodeAt(w.length-1);return w+(c>=0xAC00&&c<=0xD7A3&&(c-0xAC00)%28===0?"는":"은")}; // 은/는
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
function wxIcon(w){
  if(!M.hasWx(w))return"";
  if(M.isSnow(w))return"❄️";
  if(w.rain>=1)return w.rain>=20?"🌧️":"🌦️";
  if(M.isCold(w))return"🥶";
  return w.cloud>=60?"☁️":"☀️";
}
const wxText=w=>M.hasWx(w)?`${w.tn<=-5?Math.round(w.tx)+"/"+Math.round(w.tn):Math.round(w.tx)}℃${w.rain>=1?` ${Math.round(w.rain)}mm`:""}`:"";

// ───────── 매출 데이터 ─────────
const SHEETS="https://sheets.googleapis.com/v4/spreadsheets/"+SHEET_ID;
const OPT=`key=${API_KEY}&valueRenderOption=UNFORMATTED_VALUE&dateTimeRenderOption=FORMATTED_STRING`;
function parseDay(v,tab){
  if(typeof v==="number")return Math.round(v)-25569;
  const t=String(v).trim(),y=+(tab.match(/(\d{4})-(\d{2})/)||[])[1];
  let m=t.match(/^(\d{4})\s*[-./]\s*(\d{1,2})\s*[-./]\s*(\d{1,2})/);if(m)return M.toN(+m[1],+m[2],+m[3]);
  m=t.match(/^(\d{1,2})\s*(?:\/|월)\s*(\d{1,2})/);return m&&y?M.toN(y,+m[1],+m[2]):null;
}
async function loadRows(tabs){
  const CH=8,jobs=[];
  for(let i=0;i<tabs.length;i+=CH){
    const part=tabs.slice(i,i+CH);
    jobs.push(fetch(`${SHEETS}/values:batchGet?${part.map(n=>"ranges="+encodeURIComponent(n)).join("&")}&${OPT}`)
      .then(r=>r.ok?r.json():{}).catch(()=>({})).then(j=>part.map((n,k)=>[n,j.valueRanges&&j.valueRanges[k]&&j.valueRanges[k].values||[]])));
  }
  const got=(await Promise.all(jobs)).flat(),failed=[],byDay=new Map();
  for(const g of got){
    if(g[1].length<3){ // 빈 응답은 한 번 더
      try{const r=await fetch(`${SHEETS}/values/${encodeURIComponent(g[0])}?${OPT}`);if(r.ok)g[1]=(await r.json()).values||[];else failed.push(g[0])}catch(e){failed.push(g[0])}
    }
    if(g[1].length<3)continue;
    const p=parseSheet(g[1]),ci=getColIdx(p.headers),mc=M.mapCols(p.headers),ym=(g[0].match(/\d{4}-\d{2}/)||[""])[0];
    p.dataRows.forEach(r=>{
      const n=parseDay(r[0],g[0]),t=getRowTotal(r,ci);
      if(n==null||!isFinite(n)||!(t>0))return;
      // 같은 날짜가 두 탭에 있으면 그 달 탭의 값을 쓴다
      if(!byDay.has(n)||iso(n).startsWith(ym))byDay.set(n,M.makeRow(n,r,mc,t));
    });
  }
  return{rows:[...byDay.values()].sort((a,b)=>a.n-b.n),failed};
}

// ───────── 날씨 (키 불필요·상업적 이용 가능) ─────────
// 과거: NASA POWER(며칠 늦게 올라옴) / 예보: 노르웨이 기상청 MET Norway(약 9일). 서울 강북구 근방 좌표.
const LAT=37.64,LON=127.02;
const store={get(k){try{return JSON.parse(localStorage.getItem(k))}catch(e){return null}},set(k,v){try{localStorage.setItem(k,JSON.stringify(v))}catch(e){}}};
async function loadPastWx(today){
  const c=store.get("pb_wx_past");if(c&&c.today===today)return c.d;
  const ymd=n=>iso(n).replace(/-/g,"");
  const r=await fetch(`https://power.larc.nasa.gov/api/temporal/daily/point?parameters=T2M_MAX,T2M_MIN,PRECTOTCORR,CLOUD_AMT&community=AG&longitude=${LON}&latitude=${LAT}&start=${ymd(today-1480)}&end=${ymd(today-1)}&format=JSON&time-standard=LST`);
  if(!r.ok)throw new Error("NASA "+r.status);
  const p=(await r.json()).properties.parameter,d=[];
  Object.keys(p.T2M_MAX).forEach(k=>{
    const a=[p.T2M_MAX[k],p.T2M_MIN[k],p.PRECTOTCORR[k],p.CLOUD_AMT?p.CLOUD_AMT[k]:0];
    if(a[0]>-900&&a[2]>-900)d.push([M.toN(+k.slice(0,4),+k.slice(4,6),+k.slice(6)),...a.map(v=>Math.round(v*10)/10)]);
  });
  store.set("pb_wx_past",{today,d});return d;
}
async function loadNextWx(today){
  const saved=store.get("pb_wx_fc")||{at:0,d:{}};      // 지난 예보도 남겨 두면 NASA 자료가 오기 전 며칠을 메울 수 있다
  if(Date.now()-saved.at>3*36e5||!saved.d[today+1]){
    const r=await fetch(`https://api.met.no/weatherapi/locationforecast/2.0/compact?lat=${LAT}&lon=${LON}`);
    if(!r.ok)throw new Error("MET "+r.status);
    const acc={};
    (await r.json()).properties.timeseries.forEach(t=>{
      const n=Math.floor((Date.parse(t.time)+9*36e5)/864e5),i=t.data.instant.details,h=t.data.next_1_hours,q=h||t.data.next_6_hours;
      const o=acc[n]=acc[n]||{tx:-99,tn:99,rain:0,c:[],h:0};
      o.tx=Math.max(o.tx,i.air_temperature);o.tn=Math.min(o.tn,i.air_temperature);o.c.push(i.cloud_area_fraction||0);
      if(q&&q.details){o.rain+=q.details.precipitation_amount||0;o.h+=h?1:6}
    });
    Object.entries(acc).forEach(([n,o])=>{
      if(o.h<6)return;const old=saved.d[n];
      if(+n===today&&old&&old[4]>o.h)return;              // 오늘은 아침에 받은 온전한 예보를 유지
      saved.d[n]=[Math.round(o.tx*10)/10,Math.round(o.tn*10)/10,Math.round(o.rain*10)/10,Math.round(M.mean(o.c)),o.h];
    });
    Object.keys(saved.d).forEach(n=>{if(+n<today-20)delete saved.d[n]});
    saved.at=Date.now();store.set("pb_wx_fc",saved);
  }
  return saved.d;
}
async function loadWx(){
  const today=M.todayN(),[a,b]=await Promise.allSettled([loadPastWx(today),loadNextWx(today)]),m=new Map();
  if(b.status==="fulfilled")Object.entries(b.value).forEach(([n,w])=>m.set(+n,{tx:w[0],tn:w[1],rain:w[2],cloud:w[3]}));
  if(a.status==="fulfilled")a.value.forEach(w=>m.set(w[0],{tx:w[1],tn:w[2],rain:w[3],cloud:w[4]}));
  S.wx=m;S.wxOk={past:a.status==="fulfilled",next:b.status==="fulfilled"};S.models.clear();
}

// ───────── 예상 ─────────
// 그 주 월요일 '이전' 자료로만 학습한다. 아직 오지 않은 날은 마지막 입력일 기준의 최신 모델을 쓴다.
const lastOrigin=()=>dowOf(S.last)===0?S.last+1:monOf(S.last);
function modelFor(n){
  const o=Math.min(monOf(n),lastOrigin());
  if(!S.models.has(o))S.models.set(o,M.train(S.rows,S.wx,o));
  return S.models.get(o);
}
function fore(n){const m=modelFor(n);return m?M.predict(m,n,S.wx.get(n)):null}
const act=n=>{const r=S.map.get(n);return r?r.total:n<=S.last?0:null};   // 입력 없는 지난날=휴무(0)
const err=k=>S.bt?Math.max(S.bt.weekP80,S.bt.dayP80/Math.sqrt(k)):null;  // 남은 k일 예상의 오차율(10번 중 8번은 이 안)
function landing(a,b){ // a~b일: 실제 + 남은 날 예상
  let done=0,rest=0,k=0;
  for(let n=a;n<=b;n++){const v=act(n);if(v!=null)done+=v;else{const f=fore(n);if(f){rest+=f.total;k++}}}
  const e=k?err(k):0;
  return{done,rest,k,total:done+rest,pm:e==null?null:e*rest};
}
function cmp(mon,off){ // 이번 주 실제와 비교 주를 '둘 다 있는 요일'끼리만 비교
  let a=0,b=0,c=0;for(let i=0;i<7;i++){const x=S.map.get(mon+i),y=S.map.get(mon+i-off);if(x&&y){a+=x.total;b+=y.total;c++}}
  return c?{p:a/b-1,b,c}:null;
}
async function runBacktest(){ // 최근 26주를 다시 예상해 보고 실제와의 차이를 잰다 (화면이 멈추지 않게 한 주씩)
  const end=lastOrigin(),E=[],N=[],D=[];
  for(let k=0;k<26;k++){
    const b=M.backtest(S.rows,S.wx,end-7*k,1);
    if(b.weeks){E.push(b.week);N.push(b.naive)}
    D.push(...b.days);
    if(k%2)await sleep(0);
  }
  if(E.length<8)return null;
  const q=(a,p)=>a.slice().sort((x,y)=>x-y)[Math.floor((a.length-1)*p)];
  return{week:M.mean(E),weekP80:q(E,.8),naive:M.mean(N),day:M.mean(D),dayP80:q(D,.8),n:E.length};
}

// ───────── 차트 공통 ─────────
Chart.defaults.font.family="'Noto Sans KR',system-ui,sans-serif";
Chart.defaults.font.size=11;Chart.defaults.color=C.sub;
Object.assign(Chart.defaults.plugins.tooltip,{backgroundColor:"#fff",titleColor:C.ink,bodyColor:C.sub,footerColor:C.ink,borderColor:"#cfd2ce",borderWidth:1,padding:10,boxWidth:14,boxHeight:2,boxPadding:6,cornerRadius:8});
Object.assign(Chart.defaults.plugins.legend.labels,{boxWidth:16,boxHeight:2,padding:12});
Chart.register({id:"cross",afterDatasetsDraw(c,a,o){ // 가리키는 날짜의 세로선
  if(!o||!o.on)return;const t=c.tooltip&&c.tooltip.getActiveElements&&c.tooltip.getActiveElements();if(!t||!t.length)return;
  const x=t[0].element.x,{top,bottom}=c.chartArea,g=c.ctx;g.save();g.strokeStyle="#b9bcb7";g.lineWidth=1;g.beginPath();g.moveTo(x,top);g.lineTo(x,bottom);g.stroke();g.restore();
}});
Chart.register({id:"today",afterDatasetsDraw(c,a,o){ // ★ 오늘
  if(!o||!(o.i>=0))return;
  const x=c.scales.x.getPixelForValue(o.i),{top,bottom,left,right}=c.chartArea,g=c.ctx;if(x<left-1||x>right+1)return;
  g.save();g.strokeStyle=C.ink;g.globalAlpha=.4;g.lineWidth=1;g.setLineDash([2,3]);g.beginPath();g.moveTo(x,top-2);g.lineTo(x,bottom);g.stroke();
  g.globalAlpha=1;g.fillStyle=C.ink;g.font="700 11.5px 'Noto Sans KR',sans-serif";g.textAlign="center";g.textBaseline="bottom";
  const t="★ 오늘",w=g.measureText(t).width/2;g.fillText(t,Math.min(Math.max(x,left+w),right-w),top-4);g.restore();
}});
const PAD={padding:{top:20}};
function draw(id,cfg){
  if(charts[id]){charts[id].destroy();delete charts[id]}
  const c=el(id);if(!c)return null;
  cfg.options=Object.assign({responsive:true,maintainAspectRatio:false,animation:false},cfg.options);
  return charts[id]=new Chart(c,cfg);
}
const axY=o=>Object.assign({beginAtZero:true,border:{display:false},grid:{color:C.grid},ticks:{maxTicksLimit:6,callback:v=>won(v)}},o);
const axX=o=>Object.assign({grid:{display:false},border:{color:"#cfd2ce"}},o);
const near={mode:"index",intersect:false};
const sq={boxWidth:10,boxHeight:10};

// ───────── 화면 틀 ─────────
function frame(){
  el("alytBody").innerHTML=`
  <div class="ctl">
    <button class="cb" id="wPrev" aria-label="한 주 전">◀</button>
    <label class="cd">기준일 <input type="date" id="baseDate"></label>
    <button class="cb" id="wNext" aria-label="한 주 뒤">▶</button>
    <button class="cb" id="wNow">최근</button>
    <span class="cw" id="wLabel"></span>
  </div>
  <section class="card brief" id="brief"></section>
  <section class="card">
    <div class="ch"><h3 id="wkTitle"></h3><span class="cs">예상은 그 주 월요일 전까지의 매출로 계산</span></div>
    <div class="tiles" id="wkTiles"></div>
    <div class="box h300"><canvas id="cWeek"></canvas></div>
    <div class="tscroll"><table class="wt" id="wkTable"></table></div>
  </section>
  <div class="two">
    <section class="card">
      <div class="ch"><h3 id="moTitle"></h3></div>
      <div class="hero" id="moHero"></div>
      <div class="box h220"><canvas id="cMonth"></canvas></div>
    </section>
    <section class="card">
      <div class="ch"><h3>앞으로 2주 전망</h3><span class="cs"><i class="dot" style="background:${C.green}"></i>기념일·공휴일</span></div>
      <div class="hero" id="nxHero"></div>
      <div class="box h220"><canvas id="cNext"></canvas></div>
    </section>
  </div>
  <div class="sec"><h2>흐름</h2><div class="seg" data-seg="range"><button data-v="13">3개월</button><button data-v="26">6개월</button><button data-v="52">1년</button><button data-v="0">전체</button></div></div>
  <section class="card">
    <div class="ch"><h3>주별 매출</h3><span class="cs" id="flowSub"></span></div>
    <div class="box h240"><canvas id="cFlow"></canvas></div>
    <div class="ch mt"><h3>얼마나 늘고 줄었나</h3><div class="seg sm" data-seg="grow"><button data-v="wow">전주 대비</button><button data-v="yoy">작년 같은 주 대비</button></div></div>
    <div class="box h150"><canvas id="cGrow"></canvas></div>
  </section>
  <section class="card">
    <div class="ch"><h3>홀·배민·쿠팡이츠 비중</h3><div class="seg sm" data-seg="share"><button data-v="pct">비율</button><button data-v="amt">금액</button></div></div>
    <div class="tiles" id="shTiles"></div>
    <div class="box h240"><canvas id="cShare"></canvas></div>
  </section>
  <div class="two">
    <section class="card">
      <div class="ch"><h3>결제수단</h3><div class="seg sm" data-seg="pay"><button data-v="day">하루</button><button data-v="week">한 주</button><button data-v="month">4주</button></div></div>
      <div class="cs" id="payLabel"></div>
      <div class="box h200"><canvas id="cPay"></canvas></div>
      <div id="payHall"></div>
    </section>
    <section class="card">
      <div class="ch"><h3>다가오는 대목</h3></div>
      <div id="evList"></div>
      <div class="ch mt"><h3>날씨가 매출에 준 영향</h3><div class="seg sm" data-seg="season"><button data-v="win">겨울</button><button data-v="mid">봄·가을</button><button data-v="sum">여름</button></div></div>
      <div class="cs" id="wxSub"></div>
      <div class="box h200" id="wxBox"><canvas id="cWx"></canvas></div>
      <div class="cs" style="margin-top:10px">코스피·환율·유가·국제정세 불안 지수와도 맞춰 봤습니다(2023년 5월~2026년 4월, 156주). 매출과 뚜렷한 관계가 없어 예상에는 넣지 않았습니다.</div>
    </section>
  </div>
  <div class="sec"><h2>연도 비교</h2><div class="yc" id="yearChks"></div></div>
  <section class="card">
    <div class="ch"><h3>누적 비교</h3><span class="cs" id="acSub"></span></div>
    <div class="box h260"><canvas id="cAccum"></canvas></div>
    <div class="cs r">휠·핀치로 확대, 드래그로 이동, 더블클릭으로 초기화</div>
  </section>
  <section class="card">
    <div class="ch"><h3>주차별 매출</h3></div>
    <div class="box h260"><canvas id="cYearWeek"></canvas></div>
  </section>
  <section class="card" id="csCard">
    <div class="ch"><h3>배달 취소·재조리 기록</h3><div class="seg sm" data-seg="cs"><button data-v="week">주별</button><button data-v="month">월별</button></div></div>
    <div class="csw" id="csWarn"></div>
    <div class="cline" id="csLine"></div>
    <div class="box h200"><canvas id="cCs"></canvas></div>
    <div class="cs">매출표의 취소건 메모를 낱말로 자동 분류한 값입니다.</div>
    <details><summary>최근 기록 보기</summary><ul class="notes" id="csNotes"></ul></details>
  </section>
  <div class="foot" id="foot"></div>`;
  el("baseDate").addEventListener("change",e=>{if(e.target.value)go(isoN(e.target.value))});
  el("wPrev").onclick=()=>go(S.base-7);el("wNext").onclick=()=>go(S.base+7);el("wNow").onclick=()=>go(S.last);
  document.querySelectorAll("#alytBody [data-seg]").forEach(g=>g.addEventListener("click",e=>{
    const b=e.target.closest("button");if(!b)return;const k=g.dataset.seg;
    S[k]=k==="range"?+b.dataset.v:b.dataset.v;segs();
    if(k==="range"){flow();share()}else({grow,share,pay,cs,season})[k]();
  }));
}
function segs(){document.querySelectorAll("#alytBody [data-seg]").forEach(g=>g.querySelectorAll("button").forEach(b=>{const on=String(S[g.dataset.seg])===b.dataset.v;b.classList.toggle("on",on);b.setAttribute("aria-pressed",on)}))}
const minBase=()=>Math.min(Math.max(S.rows[0].n+91,M.toN(2023,4,3)),S.last);
const maxBase=()=>S.last+14;
function go(n){S.base=Math.max(minBase(),Math.min(maxBase(),n));renderWeek()}
function weekName(mon){const t=monOf(M.todayN());return mon===t?"이번 주":mon===t-7?"지난주":mon===t+7?"다음 주":`${md(mon)} 주`}

// ───────── 한 주: 예상과 실제 ─────────
function weekData(){
  const mon=monOf(S.base),d=[];
  for(let i=0;i<7;i++){const n=mon+i,f=fore(n),g=k=>{const r=S.map.get(n-k);return r?r.total:null};
    d.push({n,a:act(n),open:S.map.has(n),f:f?f.total:null,ev:M.eventOf(n),w:S.wx.get(n),l1:g(7),l4:g(28),ly:g(364)})}
  const done=d.filter(x=>x.open),pair=done.filter(x=>x.f!=null);
  return{mon,d,done,name:weekName(mon),land:landing(mon,mon+6),
    vf:pair.length?sum(pair.map(x=>x.a))/sum(pair.map(x=>x.f))-1:null,c1:cmp(mon,7),c4:cmp(mon,28),cy:cmp(mon,364)};
}
const tile=(l,v,s,c)=>`<div class="tile"><div class="tl">${l}</div><div class="tv ${c||""}">${v}</div><div class="ts">${s||"&nbsp;"}</div></div>`;
function renderWeek(){
  const W=weekData(),{mon,d,done,land}=W,ended=!land.k,T=M.todayN();
  el("baseDate").value=iso(S.base);el("baseDate").min=iso(minBase());el("baseDate").max=iso(maxBase());
  el("wPrev").disabled=S.base<=minBase();el("wNext").disabled=S.base>=maxBase();
  el("wLabel").textContent=`${mdw(mon)} ~ ${mdw(mon+6)}`;
  el("wkTitle").textContent=`${W.name} 예상과 실제`;
  const thru=done.length?done[done.length-1].n:null;
  const ct=(l,c)=>c?tile(l,pct(c.p),`그때 ${won(c.b)}`,cls(c.p)):tile(l,"-","자료 없음");
  el("wkTiles").innerHTML=thru==null
    ?tile("예상 매출",won(land.total),"아직 실제 매출 없음")
    :tile(ended?"한 주 매출":`${M.DOWK[dowOf(thru)]}요일까지 매출`,won(land.done),ended?"마감":`예상 마감 ${won(land.total)}`)
     +tile("예상 대비",pct(W.vf),"같은 요일까지 비교",cls(W.vf))+ct("1주 전 대비",W.c1)+ct("4주 전(저번달) 대비",W.c4)+ct("작년 같은 주 대비",W.cy);
  // 옅은 회색 3단계=과거, 빨간 실선=실제, 초록 점선=예상
  const ln=(label,k,color,o)=>Object.assign({label,data:d.map(x=>x[k]),borderColor:color,backgroundColor:color,borderWidth:3,pointRadius:0,pointHoverRadius:5,borderJoinStyle:"round",borderCapStyle:"round",spanGaps:true},o);
  draw("cWeek",{type:"line",data:{labels:d.map(x=>M.DOWK[dowOf(x.n)]),datasets:[
    ln("실제","a",C.act,{data:d.map(x=>x.open?x.a:null),borderWidth:3.5,pointRadius:4.5,pointBorderColor:"#fff",pointBorderWidth:2,order:0}),
    ln("예상","f",C.fore,{borderDash:[.5,7],borderWidth:4,order:1}),
    ln("1주 전","l1",C.g1,{order:2}),ln("4주 전(저번달)","l4",C.g2,{order:3}),ln("작년 같은 주","ly",C.g3,{order:4})]},
    options:{layout:PAD,interaction:near,plugins:{cross:{on:true},today:{i:d.findIndex(x=>x.n===T)},legend:{position:"bottom"},tooltip:{callbacks:{
      title:t=>{const x=d[t[0].dataIndex];return mdw(x.n)+(x.ev?" · "+x.ev.name:"")+(M.hasWx(x.w)?`  ${wxIcon(x.w)} ${wxText(x.w)}`:"")},
      label:c=>` ${full(c.parsed.y)}  ${c.dataset.label}`}}},
      scales:{y:axY(),x:axX({ticks:{autoSkip:false,maxRotation:0,font:{size:12},callback(v,i){const x=d[i];return[M.DOWK[dowOf(x.n)]+(window.innerWidth<560?"":"요일"),wxIcon(x.w)]}}})}}});
  const row=(h,f,c)=>`<tr class="${c||""}"><th>${h}</th>${d.map(x=>`<td${x.n===T?' class="today"':""}>${f(x)}</td>`).join("")}<td class="sumc">${f(null)}</td></tr>`;
  const tot=k=>{const a=d.map(x=>x[k]).filter(v=>v!=null);return a.length?won(sum(a)):"-"};
  el("wkTable").innerHTML=`<thead><tr><th></th>${d.map(x=>`<th class="${M.HOL.has(x.n)||dowOf(x.n)===0?"red":""}${x.n===T?" today":""}">${x.n===T?'<div class="tdm">★ 오늘</div>':""}${mdw(x.n)}${x.ev?`<div class="evt">${esc(x.ev.name)}</div>`:""}</th>`).join("")}<th class="sumc">합계</th></tr></thead><tbody>`
    +row("날씨",x=>x?`${wxIcon(x.w)}<div class="wx">${wxText(x.w)||"-"}</div>`:"")
    +row("실제",x=>x?(x.open?won(x.a):x.n<=S.last?"휴무":"-"):(done.length?won(land.done):"-"),"st")
    +row("예상",x=>x?won(x.f):tot("f"))
    +row("차이",x=>{const p=x?(x.open&&x.f?x.a/x.f-1:null):W.vf;return`<span class="${cls(p)}">${pct(p)}</span>`})
    +row("1주 전",x=>x?won(x.l1):tot("l1"),"dim")+row("4주 전",x=>x?won(x.l4):tot("l4"),"dim")+row("작년",x=>x?won(x.ly):tot("ly"),"dim")+"</tbody>";
  brief(W);pay();month();cs();
}

// ───────── 한눈에 보기 ─────────
function shareOf(a,b){const r=S.rows.filter(x=>x.n>=a&&x.n<=b),o={t:0};CHN.forEach(([k])=>{o[k]=sum(r.map(x=>x[k]));o.t+=o[k]});return o.t?o:null}
function upcoming(from,days){ // 평소보다 5% 이상 잘 팔리는 날
  const out=[];
  for(let n=from;n<from+days;n++){
    const e=M.eventOf(n),f=e&&fore(n);if(!f)continue;
    const x=f.noWx/f.usual;if(x<1.05)continue;
    let p=null; // 작년 같은 이름의 날
    if(!/대체공휴일|임시공휴일/.test(e.name))for(let k=n-385;k<=n-345;k++){const q=M.eventOf(k);if(q&&q.name===e.name&&S.map.has(k)){p=S.map.get(k);break}}
    out.push({n,name:e.name,x,f:f.total,p});
  }
  return out;
}
// 앞으로 7일 안의 눈·큰비·한파·폭염과 그 영향 (가장 센 날 기준)
function wxAhead(t){
  const g={};
  for(let n=t;n<t+7;n++){
    const w=S.wx.get(n),m=M.hasWx(w)&&modelFor(n);if(!m)continue;
    const k=M.isSnow(w)?"눈":w.rain>=10?"비":M.isCold(w)?"한파":w.tx>=32?"폭염":null;if(!k)continue;
    const v=k==="한파"?-w.tn:k==="폭염"?w.tx:w.rain,o=g[k]=g[k]||{days:[],v:-99};
    o.days.push(n);if(v>o.v)Object.assign(o,{v,h:M.wxFactor(m,"hall",w)-1,d:M.wxFactor(m,"dl",w)-1});
  }
  return Object.entries(g).map(([k,o])=>{
    const c=[["홀",o.h],["배달",o.d]].filter(x=>Math.abs(x[1])>=.02).map(([l,p])=>`${l} <span class="${cls(p)}">${p>0?"▲":"▼"}${(Math.abs(p)*100).toFixed(0)}%</span>`).join(", ");
    const amt=k==="한파"?`최저 ${Math.round(-o.v)}℃`:k==="폭염"?`최고 ${Math.round(o.v)}℃`:`${Math.round(o.v)}mm`;
    return`${mdw(o.days[0])}${o.days.length>1?` 등 ${o.days.length}일`:""} ${k} 예보(${amt}). ${c?`예상에 ${c} 반영했습니다.`:"매출 영향은 작을 것으로 봅니다."}`;
  });
}
function briefLines(W){
  const L=[],{d,done,land,mon}=W,ended=!land.k,nm=/주$/.test(W.name)&&!/\d/.test(W.name)?W.name:`${md(mon)}~${md(mon+6)}`;
  if(done.length){
    const t=done[done.length-1].n,c=[W.c1&&`1주 전보다 ${chg(W.c1.p)}`,W.cy&&`작년 같은 주보다 ${chg(W.cy.p)}`].filter(Boolean).join(", ");
    L.push(`${nm} ${ended?"매출":M.DOWK[dowOf(t)]+"요일까지 매출"} <b>${won(land.done)}원</b>.${c?` ${c}.`:""}`);
    if(W.vf!=null)L.push(Math.abs(W.vf)<.03?"예상과 거의 같은 흐름입니다.":`예상보다 <span class="${cls(W.vf)}">${(Math.abs(W.vf)*100).toFixed(0)}% ${W.vf>0?"더":"덜"}</span> 팔렸습니다.`);
  }
  if(!ended)L.push(`${nm} 마감 예상은 <b>${won(land.total)}원</b>${land.pm?` (±${won(land.pm)})`:""}입니다.`);
  const big=done.filter(x=>x.f).map(x=>({x,p:x.a/x.f-1})).sort((a,b)=>Math.abs(b.p)-Math.abs(a.p))[0];
  if(big&&Math.abs(big.p)>=.15){
    const w=big.x.w,why=[big.x.ev&&big.x.ev.name,M.hasWx(w)&&w.rain>=5&&`비 ${Math.round(w.rain)}mm`].filter(Boolean).join(", ");
    L.push(`예상과 가장 달랐던 날은 ${M.DOWK[dowOf(big.x.n)]}요일: ${won(big.x.a)}원, 예상 대비 ${chg(big.p)}${why?` (${esc(why)})`:""}.`);
  }
  const X=csWeek(mon);
  const P=csWeek(mon-7); // 이번 주가 아직 조용하면 지난주에 많았던 것을 알려준다
  if(X.mon===mon&&X.I.length>=2)L.push(csText(X));else if(!ended&&P.hot)L.push(csText(P));
  if(mon+6>=S.last){ // 앞날 이야기는 최근 주를 볼 때만
    const t=Math.max(S.last+1,M.todayN());
    L.push(...wxAhead(t));
    const u=upcoming(t,21).sort((a,b)=>b.x-a.x)[0];
    if(u&&u.x>1.1)L.push(`${mdw(u.n)} ${eun(esc(u.name))} 평소의 <b>${u.x.toFixed(1)}배</b>, 약 ${won(u.f)}원 예상. 재료와 인력을 미리 챙기세요.`);
  }
  const e=Math.min(S.last,mon+6),a=shareOf(e-27,e),b=shareOf(e-27-364,e-364),f=v=>(v*100).toFixed(0)+"%";
  if(a&&b)L.push(`최근 4주 비중은 배민 ${f(a.baemin/a.t)}, 쿠팡이츠 ${f(a.coupang/a.t)}. 1년 전에는 배민 ${f(b.baemin/b.t)}, 쿠팡이츠 ${f(b.coupang/b.t)}였습니다.`);
  return L;
}
function brief(W){
  const L=briefLines(W),old=M.todayN()-S.last;
  el("brief").innerHTML=`<div class="ch"><h3>한눈에 보기</h3><button class="cb" id="cpy">카톡용 복사</button></div><ul>${L.map(x=>`<li>${x}</li>`).join("")}</ul>`
    +(old>2?`<div class="warn">마지막 매출 입력이 ${mdw(S.last)}입니다. 이후 매출을 시트에 넣으면 바로 반영됩니다.</div>`:"");
  el("cpy").onclick=async()=>{
    const t=`[파스타브로 ${md(W.mon)}~${md(W.mon+6)} 매출]\n`+L.map(x=>"- "+x.replace(/<[^>]+>/g,"").replace(/&amp;/g,"&")).join("\n");
    let ok=true;try{await navigator.clipboard.writeText(t)}catch(e){const a=document.createElement("textarea");a.value=t;document.body.appendChild(a);a.select();ok=document.execCommand("copy");a.remove()}
    const b=el("cpy");if(b){b.textContent=ok?"복사됨":"복사 실패";setTimeout(()=>{b.textContent="카톡용 복사"},1500)}
  };
}

// ───────── 한 달 ─────────
function month(){
  const nx=(y,m)=>m===12?M.toN(y+1,1,1):M.toN(y,m+1,1);
  const o=M.fromN(S.base),a=M.toN(o.y,o.m,1),b=nx(o.y,o.m)-1,pa=o.m===1?M.toN(o.y-1,12,1):M.toN(o.y,o.m-1,1),ya=M.toN(o.y-1,o.m,1),yb=nx(o.y-1,o.m)-1;
  const L=landing(a,b),tot=(s,e)=>{const r=S.rows.filter(x=>x.n>=s&&x.n<=e);return r.length>=(e-s+1)*.8?sum(r.map(x=>x.total)):null};
  const p=tot(pa,a-1),y=tot(ya,yb),vs=(t,v)=>`${t} ${won(v)} 대비 <span class="${cls(L.total/v-1)}">${pct(L.total/v-1)}</span>`;
  el("moTitle").textContent=`${o.m}월 ${L.k?"마감 전망":"마감"}`;
  el("moHero").innerHTML=`<b>${won(L.total)}원</b>${L.k&&L.pm?`<span class="pm">±${won(L.pm)}</span>`:""}<div class="cs">${[p&&vs("전달",p),y&&vs(`작년 ${o.m}월`,y)].filter(Boolean).join(" · ")}</div>`;
  const cum=(s,e)=>{let t=0;const r=[];for(let n=s;n<=e;n++){const v=act(n);if(v==null)break;t+=v;r.push(t)}return r};
  const A=cum(a,b),F=new Array(Math.max(A.length-1,0)).fill(null);
  let t=A.length?A[A.length-1]:0;if(A.length)F.push(t);
  for(let n=a+A.length;n<=b;n++){const f=fore(n);t+=f?f.total:0;F.push(t)}
  const ds=(label,data,color,x)=>Object.assign({label,data,borderColor:color,backgroundColor:color,borderWidth:2.5,pointRadius:0,pointHoverRadius:4},x);
  const D=[ds("실제",A,C.act,{borderWidth:3})];
  if(L.k)D.push(ds("예상",F,C.fore,{borderDash:[.5,6],borderCapStyle:"round",borderWidth:3.5}));
  const T=M.todayN();
  if(p)D.push(ds("전달",cum(pa,a-1),C.g1));if(y)D.push(ds(`작년 ${o.m}월`,cum(ya,yb),C.g2));
  draw("cMonth",{type:"line",data:{labels:[...Array(31)].map((_,i)=>i+1),datasets:D},
    options:{layout:PAD,interaction:near,plugins:{cross:{on:true},today:{i:T>=a&&T<=b?T-a:-1},legend:{position:"bottom"},tooltip:{filter:x=>!(x.dataset.label==="예상"&&A[x.dataIndex]!=null),callbacks:{title:t=>t.length?`${t[0].label}일까지 누적`:"",label:c=>` ${won(c.parsed.y)}원  ${c.dataset.label}`}}},
      scales:{y:axY({ticks:{maxTicksLimit:5,callback:v=>won(v)}}),x:axX({ticks:{maxTicksLimit:8,maxRotation:0,callback:(v,i)=>(i+1)+"일"}})}}});
}

// ───────── 앞으로 2주 ─────────
function nextTwo(){
  const s=S.last+1,d=[...Array(14)].map((_,i)=>({n:s+i,f:fore(s+i),w:S.wx.get(s+i),e:M.eventOf(s+i)})).filter(x=>x.f);
  if(!d.length)return;
  const a=sum(d.slice(0,7).map(x=>x.f.total)),e=err(7);
  el("nxHero").innerHTML=`<b>${won(a)}원</b>${e?`<span class="pm">±${won(a*e)}</span>`:""}<div class="cs">앞으로 7일 예상 (${mdw(s)} ~ ${mdw(s+6)})</div>`;
  draw("cNext",{type:"bar",data:{labels:d.map(x=>mdw(x.n)),datasets:[
    {label:"예상",data:d.map(x=>x.f.total),backgroundColor:d.map(x=>x.f.noWx>x.f.usual*1.05?C.green:C.sage),borderRadius:{topLeft:4,topRight:4},maxBarThickness:24}]},
    options:{layout:PAD,interaction:near,plugins:{today:{i:d.findIndex(x=>x.n===M.todayN())},legend:{display:false},tooltip:{...sq,callbacks:{title:t=>{const x=d[t[0].dataIndex];return mdw(x.n)+(x.e?" · "+x.e.name:"")+(M.hasWx(x.w)?`  ${wxIcon(x.w)} ${wxText(x.w)}`:"")},label:c=>` 예상 ${full(c.parsed.y)}`,
      afterLabel:c=>{const x=d[c.dataIndex],k=x.f.total/x.f.noWx-1,r=x.f.noWx/x.f.usual-1,o=[` 평소 ${M.DOWK[dowOf(x.n)]}요일 ${won(x.f.usual)}`];if(Math.abs(r)>.01)o.push(` ${x.e.name} ${pct(r)}`);if(Math.abs(k)>.01)o.push(` 날씨 ${pct(k)}`);return o}}}},
      scales:{y:axY({ticks:{maxTicksLimit:5,callback:v=>won(v)}}),x:axX({ticks:{autoSkip:false,maxRotation:0,callback(v,i){const x=d[i];return[String(M.fromN(x.n).d),M.DOWK[dowOf(x.n)],wxIcon(x.w)]}}})}}});
}

// ───────── 흐름 ─────────
function weeks(){ // 주별 합계. 마지막 주는 남은 날 예상을 더한 마감 전망
  const m=new Map();
  S.rows.forEach(r=>{const k=monOf(r.n);let w=m.get(k);if(!w)m.set(k,w={mon:k,t:0,c:0,rest:0,hall:0,baemin:0,coupang:0,etc:0,ev:[]});w.t+=r.total;w.c++;CHN.forEach(([c])=>w[c]+=r[c]);const e=M.eventOf(r.n);if(e&&e.key!=="pre")w.ev.push(e.name)});
  const a=[...m.values()].sort((x,y)=>x.mon-y.mon),z=a[a.length-1];
  z.rest=landing(z.mon,z.mon+6).rest;a.forEach(w=>{w.full=w.t+w.rest});
  if(a[0].c<7)a.shift();
  a.forEach((w,i)=>{w.avg=i>=3?sum(a.slice(i-3,i+1).map(x=>x.full))/4:null;const p=a[i-1];w.wow=p&&p.mon===w.mon-7?w.full/p.full-1:null;const y=m.get(w.mon-364);w.yoy=y&&y.c>=6?w.full/y.full-1:null});
  return a;
}
const cut=a=>S.range?a.slice(-S.range):a;
const wkTitle=w=>`${M.fromN(w.mon).y}년 ${md(w.mon)}~${md(w.mon+6)}`;
const xTick=a=>({maxTicksLimit:12,maxRotation:0,callback(v,i){const o=M.fromN(a[i].mon);return S.range===13?md(a[i].mon):`${String(o.y).slice(2)}.${o.m}`}});
const bars={maxBarThickness:24,categoryPercentage:.88,barPercentage:.92};
function flow(){
  const a=cut(S.weeks),many=a.length>60,L=a.length-1;
  el("flowSub").textContent=`최근 ${a.length}주 · 검은 선은 4주 평균`;
  const ds=[{type:"line",label:"4주 평균",data:a.map(w=>w.avg),borderColor:C.ink,backgroundColor:C.ink,borderWidth:2,pointRadius:0,pointHoverRadius:4,tension:.25,order:1},
    many?{type:"line",label:"주 매출",data:a.map(w=>w.full),borderColor:C.sage,backgroundColor:"rgba(134,154,137,.14)",fill:true,borderWidth:2,pointRadius:0,pointHoverRadius:4,order:2}
    :{label:"주 매출",data:a.map(w=>w.t),backgroundColor:a.map((w,i)=>i===L?C.green:C.sage),stack:"w",...bars,borderRadius:a.length<30?{topLeft:4,topRight:4}:1,order:2}];
  if(!many&&a[L].rest)ds.push({label:"남은 날 예상",data:a.map((w,i)=>i===L?w.rest:null),backgroundColor:C.sageL,stack:"w",...bars,order:2});
  draw("cFlow",{type:"bar",data:{labels:a.map(w=>md(w.mon)),datasets:ds},options:{interaction:near,plugins:{legend:{display:false},tooltip:{filter:x=>x.raw!=null,callbacks:{title:t=>wkTitle(a[t[0].dataIndex]),label:c=>` ${won(c.raw)}원  ${c.dataset.label}`,
    afterBody:t=>{const w=a[t[0].dataIndex],o=[`전주 대비 ${pct(w.wow)} · 작년 대비 ${pct(w.yoy)}`];if(w.ev.length)o.push([...new Set(w.ev)].join(", "));return o}}}},
    scales:{y:axY({stacked:!many}),x:axX({stacked:!many,ticks:xTick(a)})}}});
  grow();
}
function grow(){
  const a=cut(S.weeks),k=S.grow,v=a.map(w=>w[k]==null?null:w[k]*100);
  // 크리스마스 주처럼 크게 튀는 값 때문에 나머지가 안 보이지 않게 축은 최대 ±40%에서 자른다
  const mx=Math.min(40,Math.ceil(Math.max(10,...v.map(x=>Math.abs(x||0)))/10)*10);
  draw("cGrow",{type:"bar",data:{labels:a.map(w=>md(w.mon)),datasets:[{data:v,backgroundColor:v.map(x=>x>0?C.up:C.down),...bars,borderRadius:a.length<30?4:1}]},
    options:{interaction:near,plugins:{legend:{display:false},tooltip:{...sq,callbacks:{title:t=>wkTitle(a[t[0].dataIndex]),label:c=>` ${k==="wow"?"전주":"작년 같은 주"} 대비 ${pct(c.raw/100)}`,afterLabel:c=>{const w=a[c.dataIndex];return` ${won(w.full)}원${w.rest?" (남은 날 예상 포함)":""}`}}}},
      scales:{y:axY({min:-mx,max:mx,ticks:{stepSize:mx/2,callback:x=>(x>0?"+":"")+x+"%"}}),x:axX({ticks:xTick(a)})}}});
}
function share(){
  const a=cut(S.weeks),p=S.share==="pct",e=S.last,now=shareOf(e-27,e),ly=shareOf(e-27-364,e-364),any=a.some(w=>w.etc>0),tw=w=>sum(CHN.map(([c])=>w[c]));
  el("shTiles").innerHTML=CHN.filter(([k])=>k!=="etc"||now.etc/now.t>=.005).map(([k,l])=>{const x=now[k]/now.t,y=ly?ly[k]/ly.t:null,d=y==null?null:(x-y)*100;
    return tile(`<i class="dot" style="background:${C[k]}"></i>${l}`,(x*100).toFixed(1)+"%","최근 4주"+(d==null?"":`, 1년 전보다 <span class="${cls(d)}">${d>=0?"+":"−"}${Math.abs(d).toFixed(1)}%p</span>`))}).join("");
  const set=CHN.filter(([k])=>k!=="etc"||any);
  draw("cShare",{type:"line",data:{labels:a.map(w=>md(w.mon)),datasets:set.map(([k,l],i)=>({label:l,data:a.map(w=>p?w[k]/tw(w)*100:w[k]),backgroundColor:C[k],borderColor:"#fff",borderWidth:1.5,fill:i?"-1":"origin",pointRadius:0,pointHoverRadius:0,stack:"s"}))},
    options:{interaction:near,plugins:{cross:{on:true},legend:{position:"bottom",onClick:()=>{},labels:{...sq,generateLabels:()=>set.map(([k,l],i)=>({text:l,fillStyle:C[k],strokeStyle:C[k],lineWidth:0,datasetIndex:i}))}},
      tooltip:{...sq,callbacks:{title:t=>wkTitle(a[t[0].dataIndex]),label:c=>{const w=a[c.dataIndex],k=set[c.datasetIndex][0];return` ${(w[k]/tw(w)*100).toFixed(1)}%  ${won(w[k])}원  ${c.dataset.label}`},labelColor:c=>({backgroundColor:c.dataset.backgroundColor,borderColor:c.dataset.backgroundColor})}}},
      scales:{y:axY({stacked:true,max:p?100:undefined,ticks:{maxTicksLimit:6,callback:v=>p?v+"%":won(v)}}),x:axX({ticks:xTick(a)})}}});
}

// ───────── 결제수단 ─────────
function pay(){
  const day=Math.min(S.base,S.last),[a,b]=S.pay==="day"?[day,day]:S.pay==="week"?[monOf(day),Math.min(monOf(day)+6,S.last)]:[day-27,day];
  const r=S.rows.filter(x=>x.n>=a&&x.n<=b),use=CHN.map(([k,l])=>[k,l,sum(r.map(x=>x[k]))]).filter(x=>x[2]>0),t=sum(use.map(x=>x[2]));
  el("payLabel").textContent=(a===b?mdw(a):`${mdw(a)} ~ ${mdw(b)}`)+(r.length?` · ${won(sum(r.map(x=>x.total)))}원`:" · 매출 없음");
  draw("cPay",{type:"doughnut",data:{labels:use.map(x=>x[1]),datasets:[{data:use.map(x=>x[2]),backgroundColor:use.map(x=>C[x[0]]),borderWidth:2,borderColor:"#fff"}]},
    options:{cutout:"58%",plugins:{legend:{position:"right",onClick:()=>{},labels:{...sq,font:{size:12},generateLabels:()=>use.map((x,i)=>({text:`${x[1]} ${(x[2]/t*100).toFixed(1)}%`,fillStyle:C[x[0]],strokeStyle:C[x[0]],lineWidth:0,index:i}))}},tooltip:{...sq,callbacks:{label:c=>` ${full(c.parsed)} (${(c.parsed/t*100).toFixed(1)}%)`}}}}});
  const h=M.PAY.map(([k,l])=>[l,sum(r.map(x=>x.pay[k]))]).filter(x=>x[1]>0).sort((x,y)=>y[1]-x[1]),ht=sum(h.map(x=>x[1]));
  el("payHall").innerHTML=ht?`<div class="hb0">홀 ${won(ht)}원의 결제 방법</div>`+h.map(([l,x])=>`<div class="hbar"><span>${l}</span><div><i style="width:${(x/h[0][1]*100).toFixed(1)}%"></i></div><b>${(x/ht*100).toFixed(1)}%</b><em>${won(x)}</em></div>`).join(""):"";
}

// ───────── 대목·날씨 ─────────
function events(){
  const now=M.todayN(),u=upcoming(Math.max(S.last+1,now),60).slice(0,6);
  el("evList").innerHTML=u.length?u.map(e=>`<div class="ev"><div class="evd">${e.n===now?"오늘":"D-"+(e.n-now)}</div><div class="evn"><b>${esc(e.name)}</b><span>${mdw(e.n)}${e.p?` · 작년 ${won(e.p.total)}`:""}</span></div><div class="evx">평소의 ${e.x.toFixed(1)}배<span>예상 ${won(e.f)}</span></div></div>`).join(""):'<div class="cs">앞으로 60일 안에 매출이 크게 오르는 날이 없습니다.</div>';
}
function season(){
  const m=modelFor(S.last+1),nm=M.SEASONS[S.season].name;
  el("wxSub").textContent=`비·눈 없는 평범한 ${nm} 같은 요일과 비교, 최근 3년 우리 가게 매출`;
  if(!m||!S.wxOk||!S.wxOk.past){el("wxBox").innerHTML='<div class="cs pad">날씨 자료를 아직 불러오지 못했습니다.</div>';return}
  if(!el("cWx"))el("wxBox").innerHTML='<canvas id="cWx"></canvas>';
  const w=M.weatherEffects(m,S.wx,S.season).filter(x=>x.n>=8);
  draw("cWx",{type:"bar",data:{labels:w.map(x=>[x.name,`(${x.n}일)`]),datasets:[["홀","hall",C.hall],["배달","dl",C.dl]].map(([l,k,c])=>({label:l,data:w.map(x=>x[k]*100),backgroundColor:c,maxBarThickness:13,borderRadius:3,barPercentage:.85,categoryPercentage:.7}))},
    options:{indexAxis:"y",plugins:{legend:{position:"bottom",labels:sq},tooltip:{...sq,callbacks:{title:t=>w[t[0].dataIndex].name,label:c=>` ${c.dataset.label} ${pct(c.raw/100)}`}}},
      scales:{x:axY({grace:"18%",ticks:{maxTicksLimit:6,callback:v=>(v>0?"+":"")+Math.round(v)+"%"}}),y:axX({ticks:{autoSkip:false}})}},
    plugins:[{id:"tip",afterDatasetsDraw(c){const g=c.ctx;g.save();g.font="500 10px 'Noto Sans KR',sans-serif";g.fillStyle=C.sub;g.textBaseline="middle";c.data.datasets.forEach((d,i)=>c.getDatasetMeta(i).data.forEach((b,j)=>{const v=d.data[j];g.textAlign=v<0?"right":"left";const q=Math.round(v)||0;g.fillText((q>0?"+":"")+q+"%",b.x+(v<0?-4:4),b.y)}));g.restore()}}]});
}

// ───────── 연도 비교 ─────────
function years(){
  const ys=[...new Set(S.rows.map(r=>M.fromN(r.n).y))].sort((a,b)=>b-a),col=y=>YEAR_COLORS[ys.indexOf(y)%YEAR_COLORS.length];
  if(!S.years)S.years=new Set(ys.slice(0,2));
  el("yearChks").innerHTML=ys.map(y=>`<label><input type="checkbox" value="${y}" ${S.years.has(y)?"checked":""}><i class="dot" style="background:${col(y)}"></i>${y}</label>`).join("");
  el("yearChks").onchange=e=>{const y=+e.target.value;e.target.checked?S.years.add(y):S.years.delete(y);yearCharts(ys,col)};
  yearCharts(ys,col);
}
function yearCharts(ys,col){
  const on=ys.filter(y=>S.years.has(y)),cur=ys[0],lb=[],now=M.fromN(M.todayN());
  for(let m=1;m<=12;m++)for(let d=1;d<=new Date(2001,m,0).getDate();d++)lb.push([m,d]);
  const cumOf=y=>{let t=0;return lb.map(([m,d])=>{const n=M.toN(y,m,d);if(n>S.last||n<S.rows[0].n)return null;t+=act(n);
    if(m===2&&d===28&&M.fromN(n+1).d===29)t+=act(n+1)||0; // 윤년 2/29은 2/28에 합침
    return t})};
  const line=(y,data,x)=>Object.assign({label:y+"년",data,borderColor:col(y),backgroundColor:col(y),borderWidth:y===cur?3:2,pointRadius:0,pointHoverRadius:4,order:ys.indexOf(y)},x);
  const ac=on.map(y=>[y,cumOf(y)]);
  draw("cAccum",{type:"line",data:{labels:lb.map(([m,d])=>`${m}/${d}`),datasets:ac.map(([y,d])=>line(y,d))},options:{layout:PAD,interaction:near,plugins:{cross:{on:true},today:{i:lb.findIndex(([m,d])=>m===now.m&&d===now.d)},legend:{display:false},tooltip:{callbacks:{title:t=>t[0].label+"까지",label:c=>` ${won(c.parsed.y)}원  ${c.dataset.label}`}},
    zoom:{zoom:{wheel:{enabled:true,speed:.1},pinch:{enabled:true},mode:"x"},pan:{enabled:true,mode:"x"},limits:{x:{min:"original",max:"original"}}}},scales:{y:axY(),x:axX({ticks:{maxTicksLimit:12,maxRotation:0}})}}});
  el("cAccum").ondblclick=()=>charts.cAccum.resetZoom&&charts.cAccum.resetZoom();
  const o=M.fromN(S.last),i=lb.findIndex(([m,d])=>m===o.m&&d===o.d),c=ac.find(x=>x[0]===cur),p=ac.find(x=>x[0]===cur-1),ok=c&&p&&i>=0&&p[1][i]&&p[1][0]!=null;
  el("acSub").innerHTML=ok?`${md(S.last)}까지 ${won(c[1][i])}원, 작년 같은 날까지보다 <span class="${cls(c[1][i]/p[1][i]-1)}">${pct(c[1][i]/p[1][i]-1)}</span>`:"";
  // 주차별 (ISO 주차: 그 주 목요일이 속한 해)
  const yw={};S.weeks.forEach(w=>{const y=M.fromN(w.mon+3).y,k=Math.floor((w.mon+3-M.toN(y,1,1))/7);(yw[y]=yw[y]||new Array(53).fill(null))[k]=w});
  const L=S.weeks[S.weeks.length-1];
  draw("cYearWeek",{type:"line",data:{labels:[...Array(53)].map((_,i)=>i+1+"주"),datasets:on.filter(y=>yw[y]).map(y=>line(y,yw[y].map(w=>w&&w.full),{tension:.2,segment:{borderDash:s=>L.rest&&yw[y][s.p1DataIndex]===L?[1,5]:undefined}}))},
    options:{interaction:near,plugins:{cross:{on:true},legend:{display:false},tooltip:{callbacks:{title:t=>t[0].label+"차",label:c=>{const w=yw[parseInt(c.dataset.label)][c.dataIndex];return` ${won(w.full)}원  ${c.dataset.label} (${md(w.mon)}~)${w.rest?" 마감 예상":""}`}}}},
      scales:{y:axY(),x:axX({ticks:{maxTicksLimit:13,maxRotation:0}})}}});
}

// ───────── 배달 취소·재조리 ─────────
// 메모를 주문번호 단위로 나눈 뒤 낱말로 원인을 가른다
const CODE=/(?=(?:배민1|배민원|배민|쿠팡이츠|쿠팡)\s*-?\s*[0-9A-Z]{4,})/;
// [원인, 낱말, 묶음, 주의할 점] 위에서부터 먼저 맞는 것을 쓴다
const WHY=[
  ["이물",/이물|머리카락/,"shop","조리와 포장 때 머리카락·이물을 한 번 더 확인하세요."],
  ["누락·부족",/누락|미포함|부족|적어/,"shop","포장 전에 주문서와 메뉴·옵션을 하나씩 맞춰 보세요."],
  ["오배달",/오배|오픽업|잘못/,"ride","봉투에 주문번호를 크게 적고, 기사님께 건넬 때 번호를 맞춰 보세요."],
  ["배달 지연·사고",/지연|픽업|기사|라이더|사고/,"ride","기사 배정을 보고 조리를 시작하면 식어서 취소되는 일을 줄일 수 있습니다."]];
function issues(r){
  return r.note.split(CODE).map(t=>t.trim()).filter(t=>/배민|쿠팡/.test(t)).flatMap(t=>{
    const y=WHY.find(x=>x[1].test(t)),m=t.match(/(\d)\s*건/);
    return Array(m&&+m[1]?+m[1]:1).fill({n:r.n,t,y:y?y[0]:"기타",k:y?y[2]:"etc",tip:y?y[3]:"",noPay:/(접수|보상)\s*[xX×]/.test(t)});
  });
}
// 원인별로 세어 많은 순서로. 사유를 모르는 '기타'는 맨 뒤
function tally(I){const g={};I.forEach(x=>{(g[x.y]=g[x.y]||{y:x.y,tip:x.tip,c:0}).c++});return Object.values(g).sort((a,b)=>(a.y==="기타")-(b.y==="기타")||b.c-a.c)}
function csWeek(m){ // 고른 주와 그 앞 12주 평균을 비교
  const mon=Math.min(m,monOf(S.last)),I=S.iss.filter(x=>x.n>=mon&&x.n<mon+7),avg=S.iss.filter(x=>x.n>=mon-84&&x.n<mon).length/12;
  const four=tally(S.iss.filter(x=>x.n>=mon-21&&x.n<mon+7))[0];
  return{mon,I,avg,by:tally(I),hot:I.length>=3&&I.length>=avg*1.5,rep:four&&four.tip&&four.c>=3?four:null};
}
function csText(X){
  const t=monOf(M.todayN()),nm=X.mon===t?"이번 주":X.mon===t-7?"지난주":`${md(X.mon)}~${md(X.mon+6)}`,L=[];
  L.push(X.I.length?`${nm} 취소·재조리 <b>${X.I.length}건</b>(앞 12주는 주 평균 ${X.avg.toFixed(1)}건): ${X.by.map(x=>`${x.y} ${x.c}건`).join(", ")}.`:`${nm} 취소·재조리 기록이 없습니다.`);
  if(X.rep&&X.rep.c>(X.by.find(x=>x.y===X.rep.y)||{c:0}).c)L.push(`4주로 넓혀 보면 ${X.rep.y} <b>${X.rep.c}건</b>이 가장 잦습니다.`);
  // 그 주에 2건 이상이던 원인부터(둘까지), 없으면 가장 잦은 원인 하나
  const known=X.by.filter(x=>x.tip),two=known.filter(x=>x.c>1).slice(0,2);
  L.push(...(two.length?two:[known[0]||X.rep]).filter(Boolean).map(x=>x.tip));
  return L.join(" ");
}
function cs(){
  el("csCard").style.display=S.iss.length?"":"none";if(!S.iss.length)return;
  const X=csWeek(monOf(S.base)),wk=S.cs==="week",o=M.fromN(S.last);
  el("csWarn").className="csw"+(X.hot?" hot":"");
  el("csWarn").innerHTML=(X.hot?"<strong>주의</strong>":"")+csText(X);
  // 칸: 주별 16주(고른 주까지) 또는 월별 12개월
  const B=wk?[...Array(16)].map((_,i)=>{const a=X.mon-7*(15-i);return{a,b:a+7,l:md(a),t:`${md(a)}~${md(a+6)}`}})
    :[...Array(12)].map((_,i)=>{const k=o.y*12+o.m-12+i,y=Math.floor(k/12),m=k%12+1;return{a:M.toN(y,m,1),b:m===12?M.toN(y+1,1,1):M.toN(y,m+1,1),l:m+"월",t:`${y}년 ${m}월`}});
  const K=[["ride","배달 지연·오배달",C.dl],["shop","매장 원인(이물·누락·부족)",C.shop],["etc","기타·사유 없음",C.etc]],inB=(x,b)=>x.n>=b.a&&x.n<b.b;
  const r3=S.iss.filter(x=>x.n>S.last-90),s3=r3.filter(x=>x.k==="shop").length,np=r3.filter(x=>x.noPay).length;
  el("csLine").innerHTML=`최근 3개월 <b>${r3.length}건</b>, 이 중 매장 원인 <b>${s3}건</b>${np?`, 손실보상 미접수 <b>${np}건</b>`:""}`;
  draw("cCs",{type:"bar",data:{labels:B.map(b=>b.l),datasets:K.map(([k,l,c])=>({label:l,data:B.map(b=>S.iss.filter(x=>x.k===k&&inB(x,b)).length),backgroundColor:c,stack:"c",maxBarThickness:24,borderColor:"#fff",borderWidth:{top:2}}))},
    options:{interaction:near,plugins:{legend:{position:"bottom",labels:sq},tooltip:{...sq,filter:c=>c.raw>0,callbacks:{title:t=>t.length?B[t[0].dataIndex].t:"",label:c=>` ${c.parsed.y}건  ${c.dataset.label}`,afterBody:t=>t.length?tally(S.iss.filter(x=>inB(x,B[t[0].dataIndex]))).map(x=>`${x.y} ${x.c}건`).join(", "):""}}},
      scales:{y:axY({stacked:true,suggestedMax:3,ticks:{precision:0,maxTicksLimit:5}}),x:axX({stacked:true,ticks:{maxRotation:0}})}}});
  el("csNotes").innerHTML=S.iss.slice(-8).reverse().map(x=>`<li><b>${mdw(x.n)}</b> ${esc(x.t.replace(/\s+/g," "))}</li>`).join("");
}

// ───────── 아래 안내 ─────────
function foot(){
  const g=S.rows.filter(r=>r.n>S.last-90&&Math.abs(r.gap)>1000),b=S.bt,f=v=>(v*100).toFixed(1)+"%";
  const L=["예상 = 최근 4주 수준 × 요일 × 기념일·공휴일 효과 × 날씨(비·눈·추위·폭염). 홀과 배달을 따로 계산해 더합니다."];
  if(b)L.push(`최근 ${b.n}주를 같은 방식으로 다시 예상해 보니 주 합계가 평균 ${f(b.week)} 빗나갔습니다. 전주 매출을 그대로 쓰면 ${f(b.naive)}입니다. ± 범위는 10번 중 8번이 들어오는 폭입니다.`);
  if(S.wxOk&&!S.wxOk.past&&!S.wxOk.next)L.push("날씨를 불러오지 못해 날씨 보정 없이 계산했습니다.");
  else if(S.wxOk&&!S.wxOk.next)L.push("날씨 예보를 불러오지 못해 앞날은 날씨 보정 없이 계산했습니다.");
  else L.push("날씨 예보는 약 9일 뒤까지만 반영됩니다.");
  if(M.fromN(S.last+60).y>M.HOL_LAST_YEAR)L.push(`공휴일 표가 ${M.HOL_LAST_YEAR}년까지만 있습니다. model.js의 HOLIDAYS에 다음 해를 추가해 주세요.`);
  if(S.failed.length)L.push(`불러오지 못한 시트: ${S.failed.map(esc).join(", ")}`);
  el("foot").innerHTML=(g.length?`<details class="chk"><summary>최근 3개월 중 입력 확인이 필요한 날 ${g.length}일 (항목 합계와 총매출이 다름)</summary>${g.map(r=>`<div>${mdw(r.n)}: 총매출 ${full(r.total)}, 항목 합계 ${full(r.total+r.gap)}</div>`).join("")}</details>`:"")
    +L.map(x=>`<p>${x}</p>`).join("")+'<p>날씨: <a href="https://power.larc.nasa.gov/" target="_blank" rel="noopener">NASA POWER</a>, <a href="https://www.met.no/en" target="_blank" rel="noopener">MET Norway</a> (CC BY 4.0, 일 단위로 가공)</p>';
}

// ───────── 시작 ─────────
function renderAll(){S.weeks=weeks();S.iss=S.rows.flatMap(r=>r.note?issues(r):[]);segs();renderWeek();nextTwo();flow();share();events();season();years();foot()}
async function open(tabs){
  if(opened)return;opened=true;
  const body=el("alytBody");body.innerHTML='<div class="alytLoad">매출과 날씨를 불러오는 중…</div>';
  try{
    const wxp=loadWx(),got=await loadRows(tabs);
    if(!got.rows.length)throw new Error("매출 데이터가 없습니다");
    S.rows=got.rows;S.failed=got.failed;S.map=new Map(S.rows.map(r=>[r.n,r]));S.last=S.rows[S.rows.length-1].n;S.base=S.last;
    const ready=await Promise.race([wxp.then(()=>true),sleep(4000)]);  // 날씨가 늦으면 매출부터 보여준다
    frame();renderAll();
    if(!ready){await wxp;renderAll()}
    S.bt=await runBacktest();
    renderWeek();nextTwo();foot();
  }catch(e){console.error(e);opened=false;body.innerHTML=`<div class="alytErr">리포트를 만들지 못했습니다: ${esc(e.message)}<br><button class="cb" onclick="PBReport.open(allSheets)">다시 시도</button></div>`}
}
return{open,state:S,charts};
})();
