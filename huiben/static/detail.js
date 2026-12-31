import {days,net,shift,cost,held,totalFees,stateText} from './cost.js';
import {$,escape,icon,picture} from './ui.js';

const horizon=365;
// Freeze today's outlay. The preview never edits dates or appends a ledger entry.
export function projection(today,paid,age,ahead,money){
  const daily=paid/(age+ahead), initial=paid/age;
  // Compare the two displayed amounts, using the same cent rounding as yuan().
  const cents=value=>Math.round(value+1e-8);
  const drop=cents(initial)-cents(daily);
  return {
    date:shift(today,ahead),days:age+ahead,daily:money(daily),
    difference:drop?'比今天少 '+money(drop):daily<initial?'降幅不足 ¥0.01':'与今天相同'
  };
}

// Plot actual daily values, with at least a 10% (or one cent) vertical range.
// On the preview, the dashed tail remains visible past the selected date.
function curve(panel,values,{forecast=false,marks=[]}={}){
  const n=values.length-1,high=Math.max(...values),low=Math.min(...values);
  const span=Math.max(1,high-low,Math.abs(high)*.10,Math.abs(low)*.10);
  const y=values.map(v=>50+(high/2+low/2-v)*80/span);
  const path=y.map((h,i)=>(i?'L':'M')+(i*340/n).toFixed(2)+' '+h.toFixed(2)).join(' ');
  const line=`d="${path}" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" fill="none" stroke-width="2.2" vector-effect="non-scaling-stroke"`;
  $('.curve',panel).innerHTML=`
    <svg viewBox="0 0 340 100" preserveAspectRatio="none" aria-hidden="true">
      <defs>
        <linearGradient id="detail-wash" x1="0" y1="0" x2="0" y2="1"><stop stop-color="currentColor" stop-opacity=".22"/><stop offset="1" stop-color="currentColor" stop-opacity=".01"/></linearGradient>
        ${forecast?'<clipPath id="detail-elapsed"><rect width="0" height="100"/></clipPath>':''}
      </defs>
      <path d="M0 10H340M0 50H340M0 90H340" stroke="currentColor" stroke-opacity=".16" stroke-dasharray="3 5" fill="none"/>
      ${forecast?`<path ${line} stroke-opacity=".45" stroke-dasharray="2 5"/>`:''}
      <g ${forecast?'clip-path="url(#detail-elapsed)"':''}>
        <path d="${path} V100 H0Z" fill="url(#detail-wash)"/>
        <path ${line}/>
      </g>
    </svg>
    ${marks.map(i=>`<span class="fee-mark" aria-hidden="true" style="left:${i*100/n}%;top:${y[i]}%"></span>`).join('')}
    <i></i><span class="guide"></span>
    <input type="range" aria-label="${forecast?'再持有天数，试算日均成本':'按日期查看日均成本'}" min="0" max="${n}" step="1" value="${n}">`;
  const range=$('input',panel), dot=$('i',panel), guide=$('.guide',panel), clip=$('rect',panel);
  function position(i,text){
    range.value=i;
    range.setAttribute('aria-valuetext',text);
    dot.style.left=guide.style.left=i*100/n+'%';
    dot.style.top=y[i]+'%';
    if(clip)clip.setAttribute('width',i*340/n);
  }
  return {range,position};
}

function history(panel,it,ctx,length){
  const last=it.endDate||ctx.today,n=length-1;
  const dates=Array.from({length},(_,i)=>shift(last,i-n));
  const vals=dates.map(day=>cost(it,day));
  const fees=new Map(),marks=[];
  for(const e of it.expenses)fees.set(e.date,(fees.get(e.date)||0)+e.amount);
  // Keep the largest markers when dates are crowded. Every day stays readable by slider.
  const events=dates.map((date,i)=>({i,amount:fees.get(date)})).filter(e=>e.amount);
  for(const {i} of events.sort((a,b)=>b.amount-a.amount)){
    if(marks.every(j=>Math.abs(i-j)/n>.04))marks.push(i);
  }
  const label=i=>(vals[i]<0?'净收益 ':'')+ctx.money(Math.abs(vals[i]));
  const tick=i=>`<span>${dates[i].replaceAll('-','/')} <b>${label(i)}</b></span>`;
  panel.innerHTML=`<div class="curve"></div><div class="axis">${tick(0)}${tick(n)}</div><output aria-hidden="true"></output>`;
  const {range,position}=curve(panel,vals,{marks});
  const read=(i,active=true)=>{
    const amount=fees.get(dates[i]);
    const text=dates[i]+' · '+label(i)+(amount?' · 追加 '+ctx.money(amount):'');
    position(i,text);
    panel.classList.toggle('reading',active);
    $('output',panel).textContent=active?text:'';
  };
  range.oninput=()=>read(+range.value);
  range.onpointermove=e=>{
    if(e.pointerType!=='mouse'||e.buttons)return;
    const r=range.getBoundingClientRect();
    read(Math.max(0,Math.min(n,Math.round(n*(e.clientX-r.left)/r.width))));
  };
  range.onpointerleave=e=>{if(e.pointerType==='mouse'&&!range.matches(':focus-visible'))read(n,false)};
  range.onblur=()=>read(n,false);
  range.onkeydown=e=>{if(e.key==='Escape'){e.stopPropagation();read(n,false)}};
  read(n,false);
}

function preview(panel,it,ctx,age,select){
  const paid=net(it,ctx.today);
  const values=Array.from({length:horizon+1},(_,i)=>paid/(age+i));
  panel.innerHTML=`
    <div class="forecast-numbers">
      <div>预计 <strong data-daily></strong><small>/天</small></div><span data-drop></span>
    </div>
    <div class="curve"></div>
    <div class="forecast-controls">
      <button type="button" data-step="-1" aria-label="少一天">${icon('chevron',17)}</button>
      <div><b data-ahead-label></b> · <time data-date></time></div>
      <button type="button" data-step="1" aria-label="多一天">${icon('chevron',17)}</button>
    </div>
    <p><span data-days></span> · 假设不再追加费用</p>
    <span class="sr-only" role="status"></span>`;
  const {range,position}=curve(panel,values,{forecast:true});
  const prev=$('[data-step="-1"]',panel),next=$('[data-step="1"]',panel);
  const read=(ahead,announce=true)=>{
    if(ahead<0||ahead>horizon)return;
    const {daily,difference,date,days}=projection(ctx.today,paid,age,ahead,ctx.money);
    const when=ahead?`再用 ${ahead} 天`:'今天', duration=`共持有 ${days} 天`;
    const text=`${when}，${date}，${duration}，预计每天 ${daily}，${difference}`;
    position(ahead,text);
    $('[data-daily]',panel).textContent=daily;
    $('[data-drop]',panel).textContent=difference;
    $('[data-days]',panel).textContent=duration;
    $('[data-ahead-label]',panel).textContent=when;
    $('[data-date]',panel).dateTime=date;
    $('[data-date]',panel).textContent=date.replaceAll('-','/');
    prev.setAttribute('aria-disabled',String(ahead===0));
    next.setAttribute('aria-disabled',String(ahead===horizon));
    if(announce)$('[role=status]',panel).textContent=text;
    select(ahead);
  };
  // Native range input reports aria-valuetext itself. Announce only button changes separately.
  range.oninput=()=>read(+range.value,false);
  $('.forecast-controls',panel).onkeydown=e=>{
    if(e.key==='ArrowLeft'||e.key==='ArrowRight'){
      e.preventDefault();
      read(+range.value+(e.key==='ArrowLeft'?-1:1));
    }
  };
  prev.onclick=()=>read(+range.value-1);
  next.onclick=()=>read(+range.value+1);
  return read;
}

function chart(el,it,ctx,age,canForecast){
  const periods=[7,30,90].filter(n=>n<age);
  periods.push(Math.min(180,age));
  const header=$('.spark h3',el), panel=$('.plot',el);
  const options=(key,title,values)=>`<span class="periods" role="group" aria-label="${title}">
    ${values.map(n=>`<button type="button" data-${key}="${n}" aria-label="${key==='ahead'?'再用':'近'}${n}天">${n} 天</button>`).join('')}
    </span>`;
  header.innerHTML=`${canForecast?`<span class="chart-track" role="group" aria-label="日均成本视图">
    <button type="button" data-track="history" aria-label="历史日均">历史<span>日均</span></button>
    <button type="button" data-track="forecast" aria-label="未来试算"><span>未来</span>试算</button>
    </span>`:'日均成本'}
    ${periods.length>1?options('period','历史区间',periods):''}
    ${canForecast?options('ahead','快速试算',[30,90,horizon]):''}`;
  let length=periods.find(p=>p>=30)||periods.at(-1),ahead=90,mode,read;
  function press(key,value){
    header.querySelectorAll('[data-'+key+']').forEach(btn=>btn.setAttribute('aria-pressed',String(btn.dataset[key]===String(value))));
  }
  function past(n){
    length=n;
    press('period',n);
    if(age>1)history(panel,it,ctx,n);
    else panel.innerHTML='<p class="one-day">今天是第 1 天，明天起可以查看成本变化。</p>';
  }
  function show(track){
    if(mode===track)return;
    mode=track;
    const future=track==='forecast';
    press('track',mode);
    for(const group of header.querySelectorAll('.periods'))group.hidden=Boolean($('[data-ahead]',group))!==future;
    panel.className=future?'plot forecast':'plot';
    if(!future)return past(length);
    read=preview(panel,it,ctx,age,n=>{ahead=n;press('ahead',n)});
    read(ahead);
  }
  header.onclick=e=>{
    const btn=e.target.closest('button');
    if(!btn)return;
    const data=btn.dataset;
    if(data.track){
      show(data.track);
      if(data.track==='forecast'){
        // Keep the last control above the sticky action bar, even on small screens.
        const floor=$('.actions',el).getBoundingClientRect().top;
        const excess=panel.getBoundingClientRect().bottom+12-floor;
        if(excess>0)(el.closest('.single-view')?window:el).scrollBy({
          top:excess,behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'
        });
      }
    }
    if(data.period)past(+data.period);
    if(data.ahead)read(+data.ahead);
  };
  // Keep arrow keys inside the focused group instead of switching shelf items.
  header.onkeydown=e=>{
    if(e.key!=='ArrowLeft'&&e.key!=='ArrowRight')return;
    const group=e.target.closest('[role=group]');
    if(!group)return;
    e.preventDefault();
    const buttons=[...group.querySelectorAll('button')];
    const next=buttons[(buttons.indexOf(e.target)+(e.key==='ArrowLeft'?-1:1)+buttons.length)%buttons.length];
    next.focus();
    next.click();
  };
  show(age===1?'forecast':'history');
}

export function detail(el,it,ctx,mobile=false){
  const {money,hidden,today,round}=ctx;
  const active=held(it),sold=it.status==='sold',n=days(it,today);
  const daily=cost(it,today),paid=net(it,today),fees=totalFees(it,today);
  const fixed=it.category==='会员订阅' && it.expiry && (active||it.status==='expired');
  const rate=money(Math.abs(daily));
  const forecast=!hidden&&active&&!fixed&&!it.single&&n>0;
  const plot=forecast||(!hidden&&!it.single&&n>1);
  const status=it.single?'单次消费':(it.status==='active'?'已持有':stateText[it.status]+' · 持有')+` ${n} 天`;
  const pair=(label,amount)=>`<div><span>${label}</span><strong>${money(amount,true)}</strong></div>`;
  const record=(label,when,value,cmd)=>`<button class="record" data-act="${cmd}"><span>${escape(label)}<small>${escape(when)}</small></span><b>${value}</b>${icon('chevron',15)}</button>`;
  const endLabel=it.category==='个人养护'?'用完了':it.category==='会员订阅'?'结束使用':'卖掉了';
  const renewal=it.status==='expired' && it.expiry;
  const info=[it.category,it.sub,it.brand,it.model,it.sub==='汽车'?it.energy:''].filter(Boolean);
  const car=it.sub==='汽车'?`<section class="supplement">
    <h3>汽车足迹<button data-act="city">${icon('pin',16)}记录城市</button></h3>
    <p class="cities">${it.cities?.map(c=>`<span>${escape(c)}</span>`).join('')||'还没有记录去过的城市'}</p>
    <button class="record" data-act="edit"><span>累计里程</span><b>${it.mileage?it.mileage.toLocaleString('zh-CN')+' 公里':'填写里程'}</b>${icon('chevron',15)}</button>
    ${it.mileage?`<div class="line-item">${hidden?'每公里':paid<0?'每公里净收益':'每公里成本'} <b>${money(Math.abs(paid)/it.mileage)}</b></div>`:''}
  </section>`:'';
  el.innerHTML=`${mobile?'':`<div class="pane-title"><h2>物品详情</h2><button class="jump" data-act="jump">${it.sub==='汽车'?'汽车足迹':'收支明细'} ${icon('down',14)}</button>${round('more','更多操作','more',24)}</div>`}
    <div class="hero-art">${picture(it)}</div>
    <div class="caption">
      <h2>${escape(it.name)}</h2>
      <p>${status}${active&&it.expiry?' · '+escape(it.expiry)+' 到期':''}</p>
      <div class="price ${rate.length>10?'long':''}${!hidden&&daily<0?' gain':''}">${daily<0&&!hidden?'<small>净收益 </small>':''}${hidden?rate:'<i>¥</i>'+rate.slice(1)}${it.single||hidden?'':'<small>/天</small>'}</div>
    </div>
    <div class="pair">${pair(it.method==='自己购买'?'购入金额':'实付金额',it.price)}${pair('追加费用',fees)}
      ${sold?pair('出售金额',it.sale)+pair('交易费用',it.fee||0):''}</div>
    ${plot?'<section class="spark" aria-label="日均成本"><h3></h3><div class="plot"></div></section>':active&&!it.single&&!hidden&&n===1?'<div class="one-day">今天是第 1 天，明天起可以查看成本变化。</div>':''}
    <div class="actions">
      <button data-act="expense" class="btn primary">${icon('plus',22)}添加费用</button>
      <button data-act="${active?'end':it.single||renewal?'edit':'end'}" class="btn">${active?endLabel:it.single?'编辑记录':renewal?'修改期限':'修改结算'}</button>
    </div>
    ${car}
    <section class="supplement">
      <h3>收支明细 <button data-act="edit">${icon('edit',16)}编辑物品</button></h3>
      <p class="info">${escape(info.join(' · '))}</p>
      ${!active&&!it.single?record(stateText[it.status],it.endDate,sold?money(it.sale-(it.fee||0)):'','end'):''}
      ${it.expenses.map((e,i)=>({...e,i})).sort((a,b)=>b.date.localeCompare(a.date)||b.i-a.i).map(e=>record(e.type,e.date,money(e.amount),'fee-'+e.i)).join('')}
      ${record(it.method,it.date,money(it.price),'edit')}
      <div class="line-item">${hidden?'收支净额':paid<0?'净收益':'净支出'} <b>${money(Math.abs(paid))}</b></div>
    </section>
    <div class="explain">${it.single?'单次消费单独汇总，不计入持有物品日均。':fixed?'日均按整个会员有效期分摊，含起止当天。':'日均成本 =（实付金额 + 追加费用 + 交易费用 − 出售金额）÷ 持有天数。获取日和结束日都计入。'}</div>`;
  if(plot)chart(el,it,ctx,n,forecast);
  el.onclick=e=>{
    const b=e.target.closest('button');if(!b)return;
    const act=b.dataset.act||b.dataset.cmd;
    if(act==='jump')el.scrollTo({top:$('.supplement',el).offsetTop-12,behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'});
    if(act==='more')ctx.menu(it);
    if(act==='edit')ctx.edit(it);
    if(act==='expense')ctx.expense(it);
    if(act==='city')ctx.city(it);
    if(act==='end')ctx.end(it);
    if(act?.startsWith('fee-'))ctx.expense(it,it.expenses[Number(act.slice(4))]);
  };
}
