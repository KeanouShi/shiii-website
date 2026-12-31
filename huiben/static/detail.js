import {days,net,shift,cost,held,totalFees,stateText} from './cost.js';
import {$,escape,icon,picture} from './ui.js';

// 曲线和指针共用同一组自然日数据。对长期持有的物品展示最近半年。
function chartData(it,ctx){
  const last=it.endDate||ctx.today;
  const age=days(it,last);
  if(ctx.hidden||it.single||age<=1)return null;
  const n=([180,90,30,7].find(period=>age>period) || age)-1;
  const vals=Array.from({length:n+1},(_,i)=>cost(it,shift(last,i-n)));
  const high=Math.max(...vals),low=Math.min(...vals);
  const points=vals.map((v,i)=>[i*340/n,high===low?42:7+66*(high-v)/(high-low)]);
  return {last,n,vals,points};
}
function graph(data){
  const {n,points}=data;
  const [x,y]=points[n];
  const path=points.map(([x,y],i)=>(i?'L':'M')+x.toFixed(2)+' '+y.toFixed(2)).join(' ');
  return `<div class="spark">
    <h3>日均成本 <output>近 ${n+1} 天</output></h3>
    <div class="curve"><svg viewBox="0 0 340 96" preserveAspectRatio="none" aria-hidden="true">
      <defs><linearGradient id="area" x1="0" y1="0" x2="0" y2="1"><stop stop-color="currentColor" stop-opacity=".24"/><stop offset="1" stop-color="currentColor" stop-opacity=".01"/></linearGradient></defs>
      <path d="${path} V96 H0Z" fill="url(#area)"/>
      <path d="${path}" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" fill="none" stroke-width="2.1" vector-effect="non-scaling-stroke"/>
    </svg><i style="left:${x/3.4}%;top:${y/.96}%"></i>
    <input type="range" aria-label="按日期查看日均成本" min="0" max="${n}" value="${n}"></div>
  </div>`;
}
function bindGraph(el,data,ctx){
  const range=$('.curve input',el);
  if(!range)return;
  const {last,n,vals,points}=data;
  const move=()=>{
    const i=Number(range.value),v=vals[i];
    const label=shift(last,i-n)+' · '+ctx.money(v);
    $('output',el).textContent=label;
    range.setAttribute('aria-valuetext',label);
    $('.curve i',el).style.cssText=`left:${i*100/n}%;top:${points[i][1]/.96}%`;
  };
  range.oninput=move;
  range.onpointermove=e=>{
    if(e.pointerType==='mouse' && e.buttons===0){
      const r=range.getBoundingClientRect();
      range.value=Math.round(n*(e.clientX-r.left)/r.width);
      move();
    }
  };
  range.onpointerleave=e=>{
    if(e.pointerType!=='mouse')return;
    range.value=n;move();$('output',el).textContent=`近 ${n+1} 天`;
  };
}
export function detail(el,it,ctx,mobile=false){
  const {money,hidden,today,round}=ctx;
  const active=held(it),sold=it.status==='sold',n=days(it,today);
  const daily=cost(it,today),paid=net(it,today),fees=totalFees(it,today);
  const fixed=it.category==='会员订阅' && it.expiry && (active||it.status==='expired');
  const rate=money(Math.abs(daily));
  const plot=chartData(it,ctx);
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
    ${it.mileage?`<div class="line-item">每公里成本 <b>${money(paid/it.mileage)}</b></div>`:''}
  </section>`:'';
  el.innerHTML=`${mobile?'':`<div class="pane-title"><h2>物品详情</h2><button class="jump" data-act="jump">${it.sub==='汽车'?'汽车足迹':'收支明细'} ${icon('down',14)}</button>${round('more','更多操作','more',24)}</div>`}
    <div class="hero-art">${picture(it)}</div>
    <div class="caption">
      <h2>${escape(it.name)}</h2>
      <p>${status}${active&&it.expiry?' · '+escape(it.expiry)+' 到期':''}</p>
      <div class="price ${rate.length>10?'long':''}">${daily<0&&!hidden?'<small>净收益 </small>':''}${rate}${it.single||hidden?'':'<small>/天</small>'}</div>
    </div>
    <div class="pair">${pair(it.method==='自己购买'?'购入金额':'实付金额',it.price)}${pair('追加费用',fees)}
      ${sold?pair('出售金额',it.sale)+pair('交易费用',it.fee):''}</div>
    ${plot?graph(plot):active&&!hidden&&n===1?'<div class="one-day">今天是第 1 天，明天起可以查看成本变化。</div>':''}
    <div class="actions">
      <button data-act="expense" class="btn primary">${icon('plus',22)}添加费用</button>
      <button data-act="${active?'end':it.single||renewal?'edit':'end'}" class="btn">${active?endLabel:it.single?'编辑记录':renewal?'修改期限':'修改结算'}</button>
    </div>
    ${car}
    <section class="supplement">
      <h3>收支明细 <button data-act="edit">${icon('edit',16)}编辑物品</button></h3>
      <p class="info">${escape(info.join(' · '))}</p>
      ${!active&&!it.single?record(stateText[it.status],it.endDate,sold?money(it.sale-it.fee):'','end'):''}
      ${it.expenses.map((e,i)=>({...e,i})).sort((a,b)=>b.date.localeCompare(a.date)||b.i-a.i).map(e=>record(e.type,e.date,money(e.amount),'fee-'+e.i)).join('')}
      ${record(it.method,it.date,money(it.price),'edit')}
      <div class="line-item">${paid<0?'净收益':'净支出'} <b>${money(Math.abs(paid))}</b></div>
    </section>
    ${!hidden&&active&&!fixed?`<section class="supplement"><h3>再用一段时间</h3><p class="info">假设不再追加费用，预计每天花费</p>
      <div class="future">${[30,90,365].map(d=>pair(d+' 天后',cost(it,shift(today,d)))).join('')}</div></section>`:''}
    <div class="explain">${it.single?'单次消费单独汇总，不计入持有物品日均。':fixed?'日均按整个会员有效期分摊，含起止当天。':'日均成本 =（实付金额 + 追加费用 + 交易费用 − 出售金额）÷ 持有天数。获取日和结束日都计入。'}</div>`;
  if(plot)bindGraph(el,plot,ctx);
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
