import {days,net,shift,cost,held,totalFees,stateText} from './cost.js';
import {$,escape,icon,picture} from './ui.js';

// Use the same daily cost function as the shelf. Keep at least a 10% vertical range
// so a change of a few cents does not look like a price collapse.
function chart(el,it,ctx,age){
  const last=it.endDate||ctx.today;
  const periods=[7,30,90].filter(n=>n<age);
  periods.push(Math.min(180,age));
  const header=$('.spark h3',el), panel=$('.plot',el);
  if(periods.length>1){
    header.insertAdjacentHTML('beforeend',`<span class="periods">${periods.map(n=>
      `<button type="button" data-period="${n}" aria-label="近${n}天">${n} 天</button>`).join('')}</span>`);
    header.onclick=e=>{
      const n=Number(e.target.closest('button')?.dataset.period);
      if(n)draw(n);
    };
  }
  const label=v=>(v<0?'净收益 ':'')+ctx.money(Math.abs(v));
  function draw(length){
    header.querySelectorAll('button').forEach(btn=>btn.setAttribute('aria-pressed',String(+btn.dataset.period===length)));
    const n=length-1;
    const dates=Array.from({length},(_,i)=>shift(last,i-n));
    const vals=dates.map(day=>cost(it,day));
    const high=Math.max(...vals),low=Math.min(...vals);
    const span=Math.max(1,high-low,Math.abs(high)*.10,Math.abs(low)*.10);
    const y=vals.map(v=>50+(high/2+low/2-v)*80/span);
    const x=i=>i*100/n;
    const path=y.map((h,i)=>(i?'L':'M')+(i*340/n).toFixed(2)+' '+h.toFixed(2)).join(' ');
    const tick=i=>`<span>${dates[i].replaceAll('-','/')} <b>${label(vals[i])}</b></span>`;
    panel.innerHTML=`<div class="curve">
      <svg viewBox="0 0 340 100" preserveAspectRatio="none" aria-hidden="true">
        <defs><linearGradient id="area" x1="0" y1="0" x2="0" y2="1"><stop stop-color="currentColor" stop-opacity=".24"/><stop offset="1" stop-color="currentColor" stop-opacity=".01"/></linearGradient></defs>
        <path d="M0 10H340M0 50H340M0 90H340" stroke="currentColor" stroke-opacity=".17" stroke-dasharray="3 5" fill="none"/>
        <path d="${path} V100 H0Z" fill="url(#area)"/>
        <path d="${path}" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" fill="none" stroke-width="2.2" vector-effect="non-scaling-stroke"/>
      </svg>
      <i></i><span class="guide"></span>
      <input type="range" aria-label="按日期查看日均成本" min="0" max="${n}" value="${n}">
    </div>
    <div class="axis">${tick(0)}${tick(n)}</div>
    <output></output>`;
    const range=$('input',panel);
    const read=(i,active=true)=>{
      const text=dates[i]+' · '+label(vals[i]);
      range.value=i;
      range.setAttribute('aria-valuetext',text);
      $('i',panel).style.cssText=`left:${x(i)}%;top:${y[i]}%`;
      $('.guide',panel).style.left=x(i)+'%';
      panel.classList.toggle('reading',active);
      $('output',panel).textContent=active?text:'';
    };
    range.oninput=()=>read(+range.value);
    range.onpointermove=e=>{
      if(e.pointerType!=='mouse'||e.buttons)return;
      const r=range.getBoundingClientRect();
      read(Math.max(0,Math.min(n,Math.round(n*(e.clientX-r.left)/r.width))));
    };
    range.onpointerleave=e=>{if(e.pointerType==='mouse')read(n,false)};
    range.onblur=()=>read(n,false);
    range.onkeydown=e=>{if(e.key==='Escape'){e.stopPropagation();read(n,false)}};
    read(n,false);
  }
  draw(periods.find(p=>p>=30)||periods.at(-1));
}
export function detail(el,it,ctx,mobile=false){
  const {money,hidden,today,round}=ctx;
  const active=held(it),sold=it.status==='sold',n=days(it,today);
  const daily=cost(it,today),paid=net(it,today),fees=totalFees(it,today);
  const fixed=it.category==='会员订阅' && it.expiry && (active||it.status==='expired');
  const rate=money(Math.abs(daily));
  const plot=!hidden&&!it.single&&n>1;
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
    ${plot?'<div class="spark"><h3>日均成本</h3><div class="plot"></div></div>':active&&!hidden&&n===1?'<div class="one-day">今天是第 1 天，明天起可以查看成本变化。</div>':''}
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
    ${!hidden&&active&&!fixed?`<section class="supplement"><h3>再用一段时间</h3><p class="info">假设不再追加费用，预计每天花费</p>
      <div class="future">${[30,90,365].map(d=>pair(d+' 天后',cost(it,shift(today,d)))).join('')}</div></section>`:''}
    <div class="explain">${it.single?'单次消费单独汇总，不计入持有物品日均。':fixed?'日均按整个会员有效期分摊，含起止当天。':'日均成本 =（实付金额 + 追加费用 + 交易费用 − 出售金额）÷ 持有天数。获取日和结束日都计入。'}</div>`;
  if(plot)chart(el,it,ctx,n);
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
