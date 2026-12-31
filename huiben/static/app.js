import {todayString,held,stateText,current,days,cost,yuan,defaults,icons,defaultIcon,sampleItems} from './cost.js';
import {icon,escape,picture,wordmark,$,toast,modal,confirmAction} from './ui.js';
import {openItemForm,openExpense,openEnd,openCity} from './forms.js';
import {renderOverview} from './overview.js';
import {detail} from './detail.js';

const root=$('#app'), narrow=matchMedia('(max-width: 819px)');
let user=null, demo=false, items=[], version=0, date=todayString();
let dark=localStorage.getItem('huiben.theme')==='dark', hidden=false;
let page='library', focusId='', detailOpen=false, searching=false, fromSummary=false;
const clean=()=>({group:'全部',status:'全部状态',category:'',sort:'默认顺序',q:''});
let filter=clean();
let compact=localStorage.getItem('huiben.view')==='list';
const reduced=matchMedia('(prefers-reduced-motion: reduce)');
function animate(el, frames, duration=320){
  if(!reduced.matches)el?.animate?.(frames,{duration,easing:'cubic-bezier(.2,.8,.25,1)'});
}
function reveal(){
  animate($('main',root),[{opacity:.4,translate:'0 8px'},{opacity:1,translate:'0 0'}]);
}
const groups={'全部':[], '数码':['数码电子'],'家居':['家具家居','家用电器','房产'],'出行':['交通工具','运动户外','服装鞋包'],'其他':[]};
const group=it=>Object.keys(groups).find(k=>groups[k].includes(it.category))||'其他';
const money=(val,brief=false)=>hidden?'••••':yuan(val,brief);
const round=(act,label,symbol=act,size=22)=>`<button class="round" data-cmd="${act}" title="${label}" aria-label="${label}">${icon(symbol,size)}</button>`;
const row=(cmd,symbol,title,aside='',danger=false)=>`<button class="setting${danger?' red':''}" data-cmd="${cmd}">${icon(symbol)}<span>${title}</span><small>${escape(aside)}</small>${icon('chevron',17)}</button>`;
function theme(){
  document.documentElement.dataset.theme=dark?'dark':'light';
  $('meta[name=theme-color]').content=dark?'#14151d':'#ffffff';
}
function changeTheme(){
  dark=!dark;
  localStorage.setItem('huiben.theme',dark?'dark':'light');
  theme();render();
}
function toggleHidden(){
  hidden=!hidden;
  if(!demo) localStorage.setItem('huiben.mask',String(hidden));
  render();
}
async function api(path,body,method=body?'POST':'GET'){
  let res;
  try{
    const headers=body?{'Content-Type':'application/json'}:{};
    if(method==='PUT')headers['X-Huiben-Timezone']=Intl.DateTimeFormat().resolvedOptions().timeZone||'Asia/Shanghai';
    if(user) headers['X-Huiben-User']=encodeURIComponent(user.username);
    res=await fetch('/api/'+path,{method,headers,body:body?JSON.stringify(body):undefined,cache:'no-store'});
  }catch{throw new Error('连接失败，请检查网络或服务状态后重试。')}
  const json=await res.json().catch(()=>({error:'服务响应异常，请重试。'}));
  if(!res.ok||json.error){
    if(res.status===401 && user){
      leave(); toast(json.error);
    }
    throw new Error(json.error||'请求未完成，请稍后重试。');
  }
  return json;
}
function context(){
  const cats=Object.create(null);
  for(const [k,v] of Object.entries(defaults)) cats[k]=v.slice();
  for(const it of items){
    const types=cats[it.category]??=[];
    if(!types.includes(it.sub)) types.push(it.sub);
  }
  return {items,cats,today:date,icon,escape,picture,icons,defaultIcon,modal,save,uuid:()=>crypto.randomUUID(),
    toast,money,hidden,cost,days,openDetail,add,toggleHidden,round,row,edit,expense,end,city,menu};
}
async function storeItems(next){
  if(!user||demo) throw new Error('请先登录');
  const updated=await api('vault',{version,data:{items:next}},'PUT');
  version=updated.version;
  items=next.map(it=>current(it,date));
}
async function save(it){
  const isNew=!items.some(i=>i.id===it.id);
  await storeItems(isNew?[it,...items]:items.map(i=>i.id===it.id?it:i));
  if(isNew || !filtered().some(i=>i.id===it.id)) filter=clean();
  if(isNew){searching=false;fromSummary=false;detailOpen=false;window.scrollTo(0,0)}
  page='library';focusId=it.id;
  render();
}
function guard(fn){
  if(demo) return confirmAction('这是示例物品库','注册后就能记录自己的物品。示例数据不会放进你的物品库。','去注册',()=>leave(true));
  fn();
}
const add=()=>guard(()=>openItemForm(context()));
const edit=it=>guard(()=>openItemForm(context(),it));
const expense=(it,e)=>guard(()=>openExpense(context(),it,e));
const end=(it,status)=>guard(()=>openEnd(context(),it,status));
const city=it=>guard(()=>openCity(context(),it));
function menu(it){
  const active=held(it), idle=it.status==='idle';
  const {root:box,close}=modal(it.name,
    row('edit','edit','编辑物品')+
    (active?row('idle',idle?'sun':'moon',idle?'恢复使用':'标为闲置')+row('end','box','结束持有','出售、赠送、用完等'):
      it.single?'':row('end','box','修改结算')+row('restore','undo','恢复持有'))+
    row('delete','trash','删除物品','',true));
  box.onclick=e=>{
    const btn=e.target.closest('[data-cmd]'); if(!btn)return;
    close();
    guard(()=>{
      switch(btn.dataset.cmd){
        case 'edit':return edit(it);
        case 'end':return end(it);
        case 'idle':return confirmAction(idle?'恢复使用':'标为闲置',idle?'恢复后会重新标为使用中。':'闲置期间仍计入持有天数，日均成本会继续变化。','确定',
          ()=>save({...it,status:idle?'active':'idle',idleDate:idle?'':date}));
        case 'restore':return confirmAction('恢复持有','将撤销结算，清除出售金额和交易费用。已过期的会员需要重新填写到期日。','恢复持有',
          ()=>save({...it,status:'active',endDate:'',sale:0,fee:0,idleDate:'',autoExpired:false,expiry:it.expiry<date?'':it.expiry}));
        case 'delete':return confirmAction('删除物品',`「${it.name}」和它的所有费用记录会被永久删除。`,'确认删除',async()=>{
          await storeItems(items.filter(i=>i.id!==it.id));focusId='';back();
        },true);
      }
    });
  };
}

function reset(){
  filter=clean();searching=false;detailOpen=false;fromSummary=false;focusId='';page='library';window.scrollTo(0,0);
}
function leave(register=false){
  document.querySelectorAll('dialog').forEach(el=>el.remove());
  user=null;demo=false;items=[];version=0;hidden=false;reset();
  history.replaceState(null,'',location.pathname);auth(register);
}
async function enter(account){
  user=account;
  let vault;
  try{vault=await api('vault')}catch(error){user=null;throw error}
  version=vault.version;date=todayString();demo=false;reset();
  hidden=localStorage.getItem('huiben.mask')==='true';
  items=(vault.data?.items||[]).map(it=>current(it,date));
  history.replaceState(null,'',location.pathname);
  render();
}
function showDemo(){
  reset();demo=true;items=sampleItems(date);focusId=items[2].id;
  history.replaceState(null,'','#demo');render();
}
function passwordInput(label,name,create=false){
  return `<label class="field">${label}<span class="secret"><input type="password" name="${name}" placeholder="${create?'至少 8 位':'输入密码'}" autocomplete="${create?'new':'current'}-password" minlength="8" maxlength="128" required>
  <button type="button" class="round" aria-label="显示密码">${icon('eye',19)}</button></span></label>`;
}
function bindForm(parent,fn){
  const form=$('form',parent);
  form.querySelectorAll('.secret button').forEach(btn=>btn.onclick=()=>{
    const field=btn.previousElementSibling,show=field.type==='password';
    field.type=show?'text':'password';btn.innerHTML=icon(show?'eye-off':'eye',19);
    btn.setAttribute('aria-label',show?'隐藏密码':'显示密码');
  });
  form.onsubmit=async e=>{
    e.preventDefault();
    const btn=$('button[type=submit]',form),err=$('.error',form);
    if(btn.disabled)return;
    btn.disabled=true;err.textContent='';
    try{await fn(Object.fromEntries(new FormData(form)))}catch(ex){err.textContent=ex.message}
    finally{btn.disabled=false}
  };
}
function auth(register=false){
  const action=register?'注册':'登录';
  root.innerHTML=`<main class="welcome"><section class="poster">
    ${wordmark}
    <div class="blurb"><h1>买都买了，<br>一天花了<span>多少钱？</span></h1><p>把价格、持有天数和每笔费用，算成每天的成本。</p></div>
    <div class="scene" aria-hidden="true">
      <div class="orbit"></div>
      <div class="object laptop">${picture({icon:'laptop'})}</div>
      <div class="object watch">${picture({icon:'watch'})}</div>
      <div class="object buds">${picture({icon:'buds'})}</div>
      <span class="ticket">¥4.50<small> / 天</small></span>
    </div>
  </section>
  <section class="access"><div>
    <h2>${register?'创建账号':'欢迎回来'}</h2>
    <p>${register?'注册后，开始记录你的第一件物品。':'登录回本了么，查看你的物品库。'}</p>
    <form class="stack">
      <label class="field">用户名<input name="username" required minlength="2" maxlength="32" autocomplete="username" placeholder="${register?'2–32 位，支持中文':'输入用户名'}" autocapitalize="off" spellcheck="false"></label>
      ${passwordInput('密码','password',register)}
      <div class="error" role="alert"></div>
      <button class="btn primary" type="submit">${register?'注册并登录':action}</button>
    </form>
    <div class="switcher">${register?'已有账号？':'还没有账号？'} <button id="switch">${register?'去登录':'立即注册'}</button></div>
    <button id="sample">${icon('grid',17)} 看看示例物品库 ${icon('chevron',15)}</button>
  </div></section></main>`;
  $('#switch').onclick=()=>auth(!register);
  $('#sample').onclick=showDemo;
  bindForm(root,async fields=>{
    fields.username=fields.username.trim();
    const result=await api(register?'register':'login',fields);
    await enter(result.user);
  });
}
function profileAction(cmd){
  if(cmd==='updates'){
    const {close,root:body}=modal('版本更新',`<div class="updates">
      <p>回本了么 · V1.2.0</p>
      <h3>图标增加到 59 个</h3>
      <p>新增物品时，试试输入“平板”或“沙发”。点名称旁的图片，还能搜索图标或换成自己的照片。</p>
      <h3>少点几次就能记一笔</h3>
      <p>点物品库右上角的列表图标，再点物品旁的 ＋ 直接添加费用。“沿用上次”只填类型和金额，核对日期后再保存。</p>
      <h3>左右滑动，接着看下一件</h3>
      <p>在详情大图上左右滑动，或点两边的箭头，按当前筛选顺序切换。开启系统的减少动态效果设置可关闭过渡动画。</p>
      <button class="btn primary">知道了</button></div>`);
    $('button',body).onclick=close;
    return;
  }
  if(cmd==='theme')return changeTheme();
  if(cmd==='mask')return toggleHidden();
  if(demo)return leave(cmd!=='login');
  if(cmd==='logout') return api('logout',{}).then(()=>leave()).catch(e=>toast(e.message));
  if(cmd==='export'){
    const link=document.createElement('a');
    link.href=URL.createObjectURL(new Blob([JSON.stringify({date,items},null,2)],{type:'application/json'}));
    link.download=`回本了么-物品与费用-${date}.json`;link.click();
    setTimeout(()=>URL.revokeObjectURL(link.href),30000);return;
  }
  const remove=cmd==='delete';
  const [title,fields]={
    profile:['修改昵称',`<label class="field">昵称<input name="name" value="${escape(user.name)}" maxlength="32" required></label>`],
    password:['修改密码',passwordInput('原密码','oldPassword')+passwordInput('新密码','password',true)],
    delete:['注销账号',`<p class="confirm-copy">将永久删除这个账号及全部物品、照片和费用记录，无法撤销。请输入密码确认。</p>${passwordInput('登录密码','password')}`]
  }[cmd];
  const {root:box,close}=modal(title,`<form class="stack">${fields}<div class="error" role="alert"></div><button class="btn ${remove?'danger':'primary'}" type="submit">${remove?'永久注销账号':'保存修改'}</button></form>`);
  bindForm(box,async data=>{
    const answer=await api(cmd,data);
    close();if(remove){leave();toast('账号已注销');return}
    if(answer.user)user=answer.user;
    render();toast('修改已保存');
  });
}
function profile(main){
  main.innerHTML=`<section class="profile"><h1>我的</h1>
    <div class="identity"><span>${demo?icon('user',26):escape(Array.from(user.name)[0])}</span><div><h2>${demo?'示例物品库':escape(user.name)}</h2>
    <p>${demo?'注册后即可记录自己的物品':'@'+escape(user.username)} · ${items.length} 件物品</p></div></div>
    ${demo?'<button class="btn primary" data-cmd="register">注册账号</button>'+row('login','user','登录已有账号'):row('profile','edit','修改昵称')+row('password','lock','修改密码')}
    ${row('theme',dark?'sun':'moon','深色模式',dark?'已开启':'已关闭')}
    ${row('mask',hidden?'eye-off':'eye','隐藏金额',hidden?'已开启':'已关闭')}
    ${row('updates','box','版本更新','V1.2.0')}
    ${demo?'':row('export','download','导出物品与费用','JSON')+row('logout','logout','退出登录')+row('delete','trash','注销账号','',true)}
    </section>`;
  main.onclick=e=>{
    const cmd=e.target.closest('[data-cmd]')?.dataset.cmd;
    if(cmd)profileAction(cmd);
  };
}

const sorters={
  默认顺序:null,最近购入:(a,b)=>b.date.localeCompare(a.date),
  '日均从高到低':(a,b)=>cost(b,date)-cost(a,date),'日均从低到高':(a,b)=>cost(a,date)-cost(b,date),
  '实付从高到低':(a,b)=>b.price-a.price,'持有最久':(a,b)=>days(b,date)-days(a,date)
};
function filtered(){
  const {group:g,status,category,sort,q}=filter;
  const words=q.trim().toLowerCase().split(/\s+/);
  const list=items.filter(it=>{
    if(g!=='全部' && g!==group(it))return false;
    if(category && category!==it.category)return false;
    if(status==='持有中'?!held(it):status==='已结束'?held(it):status!=='全部状态' && status!==stateText[it.status]) return false;
    const text=[it.name,it.brand,it.model,it.category,it.sub,...(it.cities||[])].join(' ').toLowerCase();
    return words.every(w=>text.includes(w));
  });
  return sorters[sort]?list.sort(sorters[sort]):list;
}
function filters(){
  const options=(values,k)=>values.map(value=>`<option value="${escape(value)}" ${filter[k]===value?'selected':''}>${escape(value)||'全部分类'}</option>`).join('');
  const {root:box,close}=modal('筛选与排序',`<form class="stack">
    <label class="field">分类<select name="category">${options(['',...new Set(items.map(it=>it.category))],'category')}</select></label>
    <label class="field">物品状态<select name="status">${options(['全部状态','持有中','已结束',...Object.values(stateText)],'status')}</select></label>
    <label class="field">排序方式<select name="sort">${options(Object.keys(sorters),'sort')}</select></label>
    <div class="confirm-buttons"><button class="btn" type="button">重置</button><button class="btn primary" type="submit">完成</button></div></form>`);
  $('button',box).onclick=()=>{filter=clean();searching=false;close();render()};
  $('form',box).onsubmit=e=>{
    e.preventDefault();
    Object.assign(filter,Object.fromEntries(new FormData(e.target)));
    if(filter.category)filter.group='全部';
    close();render();
  };
}
function go(next){
  if(page!==next || detailOpen){page=next;fromSummary=false;detailOpen=false;render();window.scrollTo(0,0);reveal()}
}
function back(){
  if(fromSummary)page='summary';
  detailOpen=false;fromSummary=false;render();
  if(narrow.matches){
    window.scrollTo(0,listTop);
    const selected=$('.piece[aria-pressed=true]');
    selected?.focus({preventScroll:true});
    animate(selected,[{scale:'.95'},{scale:'1.03'},{scale:'1'}]);
  }
}
let listTop=0;
function openDetail(id){
  const origin=$('.piece[aria-pressed=true] .art')?.getBoundingClientRect();
  listTop=window.scrollY;
  if(page==='summary'){
    fromSummary=true;page='library';filter=clean();searching=false;
  }
  focusId=typeof id==='object'?id.id:id;
  detailOpen=true;
  if(narrow.matches||fromSummary){
    render();window.scrollTo(0,0);
    const art=$('.hero-art img');
    if(origin&&art&&narrow.matches){
      const to=art.getBoundingClientRect();
      const dx=origin.left+origin.width/2-to.left-to.width/2;
      const dy=origin.top+origin.height/2-to.top-to.height/2;
      animate(art,[{translate:`${dx}px ${dy}px`,scale:String(origin.height/to.height)},{translate:'0 0',scale:'1'}],360);
    }
  }
  else{
    const side=$('.inspector');
    const list=filtered();
    const picked=list.find(it=>it.id===focusId);
    if(!picked)return;
    document.querySelectorAll('.piece').forEach(el=>el.setAttribute('aria-pressed',String(list[+el.dataset.i]?.id===focusId)));
    showItem(side,picked,list);
    side.scrollTop=0;
    if(side.getBoundingClientRect().bottom<200)window.scrollTo(0,0);
  }
}
// Navigate the current filtered order without losing the shelf's scroll position.
function showItem(side,item,list,mobile=false){
  detail(side,item,context(),mobile);
  const hero=$('.hero-art',side);
  const at=list.indexOf(item);
  if(list.length<2||at<0)return;
  hero.insertAdjacentHTML('beforeend',round('prev','上一件','chevron')+round('next','下一件','chevron'));
  function step(direction){
    const next=list[(at+direction+list.length)%list.length];
    focusId=next.id;
    if(mobile){render();window.scrollTo(0,0)}
    else openDetail(next.id);
    const current=$('.hero-art');
    animate(current.querySelector('img'),[{opacity:0,translate:`${direction*42}px 0`,rotate:`${direction*6}deg`},{opacity:1,translate:'0 0',rotate:'0deg'}]);
    current.querySelector(direction===1?'[data-cmd=next]':'[data-cmd=prev]').focus({preventScroll:true});
  }
  $('[data-cmd=prev]',hero).onclick=()=>step(-1);
  $('[data-cmd=next]',hero).onclick=()=>step(1);
  let start;
  hero.onpointerdown=e=>{
    if(e.isPrimary && e.pointerType!=='mouse' && !e.target.closest('button')) {
      start={id:e.pointerId,x:e.clientX,y:e.clientY};
      hero.setPointerCapture(e.pointerId);
    }
  };
  hero.onpointercancel=()=>{start=null};
  hero.onpointerup=e=>{
    if(start?.id!==e.pointerId)return;
    const x=e.clientX-start.x, y=e.clientY-start.y;
    start=null;
    if(Math.abs(x)>48 && Math.abs(x)>Math.abs(y)*1.4)step(x<0?1:-1);
  };
}
function drawShelf(){
  const list=filtered();
  const picked=list.find(it=>it.id===focusId)||list[0];
  focusId=picked?.id||'';
  $('#count').textContent=list.length+' 件';
  const grid=$('.shelf'), side=$('.inspector');
  $('.workspace').classList.toggle('blank',!list.length);
  if(!picked){
    const empty=!items.length;
    grid.innerHTML=`<div class="empty">${empty?'<div class="empty-pics">'+['phone','watch','buds'].map(icon=>picture({icon})).join('')+'</div>':icon('search',40)}
      <h2>${empty?'第一件，记什么？':'没有找到物品'}</h2>
      <p>${empty?'填上名称、价格和日期，就能看到每天的成本。':'换个关键词，或清除筛选条件再试。'}</p>
      <button class="btn primary">${empty?icon('plus')+'添加物品':'清除条件'}</button></div>`;
    $('button',grid).onclick=empty?add:()=>{filter=clean();searching=false;render()};
    side.innerHTML='';return;
  }
  grid.innerHTML=list.map((it,i)=>{
    const label=it.single?'单次':stateText[it.status];
    const status=it.status==='active'?'':`<small class="tag">${escape(label)}</small>`;
    const summary=compact?`<small class="meta">${escape(label)} · ${days(it,date)} 天</small>`:'';
    return `<div class="slot">
      <button class="piece" data-i="${i}" aria-pressed="${it.id===focusId}">
        <span class="art">${picture(it,i>=12)}${compact?'':status}</span>
        <strong title="${escape(it.name)}">${escape(it.name)}</strong>${summary}
        <span class="daily">${money(cost(it,date))}${!hidden&&!it.single?'<small>/天</small>':''}</span>
      </button>
      ${compact?`<button class="round quick-fee" data-fee="${i}" title="添加费用" aria-label="给${escape(it.name)}添加费用">${icon('plus',19)}</button>`:''}
    </div>`;
  }).join('');
  grid.onclick=e=>{
    const btn=e.target.closest('button');
    if(!btn)return;
    if(btn.hasAttribute('data-fee'))return expense(list[+btn.dataset.fee]);
    if(btn.hasAttribute('data-i')){
      grid.querySelector('[aria-pressed=true]')?.setAttribute('aria-pressed','false');
      btn.setAttribute('aria-pressed','true');
      openDetail(list[+btn.dataset.i].id);
    }
  };
  if(!narrow.matches){
    showItem(side,picked,list);
    side.scrollTop=0;
  }
}
function library(main){
  const applied=[filter.category,filter.status==='全部状态'?'':filter.status,filter.sort==='默认顺序'?'':filter.sort].filter(Boolean);
  main.innerHTML=`<div class="workspace"><section class="catalog">
    <div class="catalog-head"><h1>物品库 <small id="count"></small></h1>
    <div class="tools">${round('view',compact?'切换到陈列柜':'切换到列表',compact?'grid':'list') }${round('search','搜索物品') }${round('filter','筛选与排序','filter',24)}</div></div>
    ${searching?`<label class="searchbox">${icon('search')}<input type="search" placeholder="搜索名称、分类、品牌或城市" aria-label="搜索" value="${escape(filter.q)}">${round('cancel','取消搜索','close',18)}</label>`:''}
    <div class="tabs">${Object.keys(groups).map(k=>`<button data-group="${k}" aria-pressed="${filter.group===k}">${k}</button>`).join('')}</div>
    ${applied.length?`<button class="applied" data-cmd="clear">${escape(applied.join(' · '))} ${icon('close',14)}</button>`:''}
    <div class="shelf${compact?' compact':''}"></div>
  </section><aside class="inspector"></aside></div>`;
  const startSearch=()=>{
    filter.q='';searching=!searching;render();$('.searchbox input')?.focus();
  };
  $('.catalog').onclick=e=>{
    const btn=e.target.closest('button'); if(!btn)return;
    if(btn.dataset.group){
      const current=$('.tabs [aria-pressed=true]');
      const offset=current.offsetLeft-btn.offsetLeft;
      filter.group=btn.dataset.group;filter.category='';
      render();
      const tab=$('.tabs [aria-pressed=true]');
      tab.focus({preventScroll:true});
      tab.style.setProperty('--offset',offset+'px');
      tab.parentElement.classList.add('moving');
      animate($('.shelf'),[{opacity:.3,translate:(offset>0?'-8px':'8px')+' 0'},{opacity:1,translate:'0 0'}]);
      return;
    }
    switch(btn.dataset.cmd){
      case 'view':
        compact=!compact;
        localStorage.setItem('huiben.view',compact?'list':'grid');
        render();
        $('[data-cmd=view]').focus({preventScroll:true});
        animate($('.shelf'),[{opacity:.2,translate:'0 10px'},{opacity:1,translate:'0 0'}]);
        break;
      case 'clear':filter={...clean(),q:filter.q,group:filter.group};render();break;
      case 'cancel':case 'search':startSearch();break;
      case 'filter':filters();break;
    }
  };
  if(searching){
    const input=$('.searchbox input');
    input.oninput=()=>{filter.q=input.value;drawShelf()};
    input.onkeydown=e=>{if(e.key==='Escape')startSearch()};
  }
  drawShelf();
}
function render(){
  if(!demo&&!user){auth();return}
  const selected=items.find(it=>it.id===focusId);
  if(narrow.matches && detailOpen && selected){
    root.innerHTML=`<main class="single-view"><header>${round('back','返回','arrow-left')}<h2>物品详情</h2>${round('more','更多操作','more',25)}</header><div class="inspector"></div></main>`;
    $('[data-cmd="back"]').onclick=back;$('[data-cmd="more"]').onclick=()=>menu(selected);
    showItem($('.inspector'),selected,filtered(),true);
    return;
  }
  const nav=(key,label,symbol)=>`<button data-nav="${key}" ${page===key?'aria-current="page"':''}>${icon(symbol,22)}<span>${label}</span></button>`;
  root.innerHTML=`<header class="mast"><div class="inner">
    <button class="brand" data-nav="library">${wordmark}</button>
    <nav aria-label="主导航">
      ${nav('summary','总览','chart') }${nav('library','物品库','grid')}
      <button class="new-mobile" aria-label="添加物品" data-nav="add">${icon('plus',27)}</button>
      ${nav('profile','我的','user')}
    </nav>
    <div class="top-actions">
      ${demo?'<button class="sample-switch" data-nav="leave"><span>示例</span> 注册 / 登录</button>':
        page==='profile'||(page==='summary'&&narrow.matches)?'':round('mask',hidden?'显示金额':'隐藏金额',hidden?'eye-off':'eye')}
      <button data-nav="add" class="btn primary new">${icon('plus',21)}添加物品</button>
    </div>
  </div></header><main class="inner content"></main>`;
  $('.mast').onclick=e=>{
    const btn=e.target.closest('button'); if(!btn)return;
    if(btn.dataset.cmd==='mask')return toggleHidden();
    const target=btn.dataset.nav;
    if(target==='leave')return leave(true);
    if(target==='add')return add();
    if(target)go(target);
  };
  const main=$('main',root);
  if(page==='library')library(main);
  if(page==='summary')renderOverview(main,context());
  if(page==='profile')profile(main);
}
function rollover(){
  const now=todayString();
  if(now===date || document.querySelector('dialog'))return;
  date=now;
  items=items.map(it=>current(it,date));
  if(user||demo)render();
}
window.addEventListener('keydown',e=>{if(e.key==='Escape'&&detailOpen&&narrow.matches&&!$('dialog'))back()});
narrow.addEventListener('change',()=>{if(user||demo)render()});
setInterval(rollover,60000);
document.addEventListener('visibilitychange',async()=>{
  if(document.hidden)return;
  rollover();
  if(user){
    const account=user;
    const available=()=>user===account && !document.hidden && !$('dialog');
    try{
      const state=await api('me');
      if(user!==account)return;
      if(!state.user)return leave();
      if(!available() || state.version<=version || state.version==null)return;
      const vault=await api('vault');
      if(!available() || vault.version<=version)return;
      items=(vault.data?.items||[]).map(it=>current(it,date));
      version=vault.version;
      if(!items.some(it=>it.id===focusId)){detailOpen=false;focusId=null}
      render();
      toast('已同步其他页面的修改');
    }catch{/* 保存时会再验证会话和版本 */}
  }
});
async function init(){
  theme();
  try{
    const result=await api('me');
    if(result.user)await enter(result.user);
    else if(location.hash==='#demo')showDemo();
    else auth();
  }catch(e){
    root.innerHTML=`<div class="loading">${wordmark}<p>${escape(e.message)}</p><button class="btn primary">重试</button></div>`;
    $('button',root).onclick=init;
  }
}
init();
