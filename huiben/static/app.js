import {material,rearrange,gestures} from './shelf.js';
import {studio,mountStudio} from './studio.js';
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
const release='1.4.1';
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
  $('meta[name=theme-color]').content=dark?'#14151d':'#f7f8fc';
}
function changeTheme(){
  dark=!dark;
  localStorage.setItem('huiben.theme',dark?'dark':'light');
  theme();render();
}
function toggleHidden(){
  hidden=!hidden;
  if(hidden && moneySorts.has(filter.sort))filter.sort='默认顺序';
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
    throw Object.assign(new Error(json.error||'请求未完成，请稍后重试。'),{status:res.status});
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
// Retry one edit on a newer vault only if that exact record has not changed.
// Never retry a deletion, an addition, a changed target or an ambiguous network failure.
async function storeItems(next,edit=null){
  if(!user||demo)throw new Error('请先登录');
  const account=user, revision=version;
  const put=(v,data)=>api('vault',{version:v,data},'PUT');
  let updated;
  try{
    updated=await put(revision,{items:next});
  }catch(error){
    if(error.status!==409||!edit||user!==account||version!==revision)throw error;
    const latest=await api('vault');
    if(user!==account||version!==revision||latest.version<=revision)throw error;
    const remote=latest.data?.items;
    if(!Array.isArray(remote))throw error;
    const match=remote.filter(it=>it.id===edit.id);
    const original=items.find(it=>it.id===edit.id);
    if(!original||match.length!==1||JSON.stringify(current(match[0],date))!==JSON.stringify(original)){
      throw new Error('这件物品刚在其他页面被修改或删除。本次输入还在，请先核对最新记录。');
    }
    next=remote.map(it=>it.id===edit.id?edit:it);
    updated=await put(latest.version,{...latest.data,items:next});
  }
  if(user!==account||version>updated.version)throw new Error('页面已更新，请核对最新记录。');
  version=updated.version;
  items=next.map(it=>current(it,date));
}
async function save(it){
  const isNew=!items.some(i=>i.id===it.id);
  await storeItems(isNew?[it,...items]:items.map(i=>i.id===it.id?it:i),isNew?null:it);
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
function menu(it,quick=false){
  const active=held(it), idle=it.status==='idle';
  const {root:box,close}=modal(it.name,
    (quick?row('expense','plus','添加费用'):'')+
    row('star','tack',it.pinned?'取消置顶':'置顶物品',it.pinned?'':'默认排序时优先显示')+
    row('edit','edit','编辑物品')+
    (active?row('idle',idle?'sun':'moon',idle?'恢复使用':'标为闲置')+row('end','box','结束持有','出售、赠送、用完等'):
      it.single?'':row('end','box','修改结算')+row('restore','undo','恢复持有'))+
    row('delete','trash','删除物品','',true));
  box.onclick=e=>{
    const btn=e.target.closest('[data-cmd]'); if(!btn)return;
    if(box.hasAttribute('aria-busy'))return;
    if(btn.dataset.cmd==='star'&&!demo){
      box.setAttribute('aria-busy','true');
      const next={...it,pinned:!it.pinned};
      storeItems(items.map(x=>x.id===it.id?next:x),next).then(()=>{
        close();rearrange(render);
        toast(next.pinned?(filter.sort==='默认顺序'?'已置顶':'已置顶，切回默认顺序时生效'):'已取消置顶');
      }).catch(err=>{box.removeAttribute('aria-busy');toast(err.message)});
      return;
    }
    close();
    guard(()=>{
      switch(btn.dataset.cmd){
        case 'expense':return expense(it);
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
    <div class="blurb"><h1>买都买了，<br>一天花了<span>多少钱？</span></h1></div>
    ${studio}
  </section>
  <section class="access"><div>
    <h2>${register?'创建账号':'欢迎回来'}</h2>
    <p>${register?'注册后，开始记录你的第一件物品。':'登录后查看物品和每一天的花费。'}</p>
    <form class="stack">
      <label class="field">用户名<input name="username" required minlength="2" maxlength="32" autocomplete="username" placeholder="${register?'2–32 位，支持中文':'输入用户名'}" autocapitalize="off" spellcheck="false"></label>
      ${passwordInput('密码','password',register)}
      <div class="error" role="alert"></div>
      <button class="btn primary" type="submit">${register?'注册并登录':action}</button>
    </form>
    <div class="switcher">${register?'已有账号？':'还没有账号？'} <button id="switch">${register?'去登录':'立即注册'}</button></div>
    <button id="sample">${icon('grid',17)} 看看示例物品库 ${icon('chevron',15)}</button>
  </div></section></main>`;
  mountStudio(animate);
  animate($('.access>div'),[{opacity:.35,translate:'0 10px'},{opacity:1,translate:'0 0'}]);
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
      <p>回本了么 · V${release}</p>
      <p>修复手机上获取日期、出售日期的文字偏上和边框越界问题，日期框与同排的实付金额或处理方式对齐。iPhone 窄屏使用 YYYY-MM-DD 显示，保留系统日期选择器和结算逻辑。</p>
      <details><summary>V1.4.0 · 日均变化与未来试算</summary>
      <h3>这周，日均怎么变了？</h3>
      <p>在总览拖动趋势线选一天和今天对比，点「查看变化」找到影响最大的物品。可以看到多用几天摊薄了多少，追加费用又花了多少。</p>
      <h3>再用一年，每天花多少？</h3>
      <p>打开持有中物品的「未来试算」，按今天的净支出预览接下来 365 天。历史曲线上的圆点标出了追加费用。</p>
      <h3>常用物品放前面</h3>
      <p>长按或右键点卡片，可以直接记费用，也可以置顶。置顶只影响默认顺序。在电脑上用 ⌘ K 或 Ctrl K 搜索，↑ ↓ 选择，回车打开，按住 ⌘ 或 Ctrl 再回车就能记账。</p>
      <h3>少填几次表</h3>
      <p>添加物品可选常用类型。记费用可点选常用项目，金额支持加 10、50、100 元，保留已输入的小数，保存前能看到费用对日均的影响。</p>
      <h3>更轻快的陈列柜</h3>
      <p>登录前可以切换三件样品试算。陈列柜按图标搭配底色，筛选后卡片移动到新位置。手机上支持系统返回手势。</p>
      </details>
      <details><summary>V1.3.0 · 标志与趋势</summary>
      <h3>新标志和日均试算</h3>
      <p>紫色钱币是新的应用标志。登录页拖动持有天数，就能看到示例手表每天花多少钱。</p>
      <h3>找物品，少绕路</h3>
      <p>在物品库按 / 直接搜索。筛选时能预览结果件数，已选条件可以单独移除。按日均排序时，单次消费会排在最后。</p>
      <h3>看清每天的变化</h3>
      <p>详情页可以切换时间范围，拖动曲线逐日查看。总览可按分类看排行，新增物品时能预览成本。</p>
      <h3>保护编辑中的内容</h3>
      <p>误点弹窗外部时保留输入。其他页面改了同一件物品时会提示核对，避免覆盖。</p></details>
      <details><summary>V1.2.0 · 图标与快速记账</summary>
      <p>支持 59 个图标、名称匹配、列表快速记账、沿用上次费用，以及左右滑动切换物品。</p></details>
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
function preference(cmd,symbol,title,enabled){
  return `<button class="setting" data-cmd="${cmd}" role="switch" aria-checked="${enabled}">
    ${icon(symbol)}<span>${title}</span><i class="toggle" aria-hidden="true"></i></button>`;
}
function profile(main){
  main.innerHTML=`<section class="profile"><h1>我的</h1>
    <div class="identity"><span>${demo?icon('user',26):escape(Array.from(user.name)[0])}</span><div><h2>${demo?'示例物品库':escape(user.name)}</h2>
    <p>${demo?'注册后即可记录自己的物品':'@'+escape(user.username)} · ${items.length} 件物品</p></div></div>
    ${demo?'<button class="btn primary" data-cmd="register">注册账号</button>'+row('login','user','登录已有账号'):row('profile','edit','修改昵称')+row('password','lock','修改密码')}
    ${preference('theme',dark?'sun':'moon','深色模式',dark)}
    ${preference('mask',hidden?'eye-off':'eye','隐藏金额',hidden)}
    ${row('updates','box','版本更新','V'+release)}
    ${demo?'':row('export','download','导出物品与费用','JSON')+row('logout','logout','退出登录')+row('delete','trash','注销账号','',true)}
    </section>`;
  main.onclick=e=>{
    const cmd=e.target.closest('[data-cmd]')?.dataset.cmd;
    if(cmd){
      profileAction(cmd);
      if(cmd==='theme'||cmd==='mask')$('.profile [data-cmd='+cmd+']')?.focus({preventScroll:true});
    }
  };
}

// A one-off purchase has no daily rate. Keep these entries in their original order at the end.
const byDaily=sign=>(a,b)=>{
  if(a.single||b.single)return Number(!!a.single)-Number(!!b.single);
  return sign*(cost(a,date)-cost(b,date));
};
const moneySorts=new Set(['日均从高到低','日均从低到高','实付从高到低']);
const sorters={
  默认顺序:(a,b)=>Number(!!b.pinned)-Number(!!a.pinned),最近购入:(a,b)=>b.date.localeCompare(a.date),
  '日均从高到低':byDaily(-1),'日均从低到高':byDaily(1),
  '实付从高到低':(a,b)=>b.price-a.price,'持有最久':(a,b)=>days(b,date)-days(a,date)
};
const normalizeSearch=s=>s.normalize('NFKC').toLowerCase().replace(/\s/g,'');
const searchIndex=new WeakMap();
function filtered(settings=filter){
  const {group:g,status,category,sort,q}=settings;
  const words=q.trim().split(/\s+/).filter(Boolean).map(normalizeSearch);
  const list=items.filter(it=>{
    if(g!=='全部' && g!==group(it))return false;
    if(category && category!==it.category)return false;
    if(status==='持有中'?!held(it):status==='已结束'?held(it):status!=='全部状态' && status!==stateText[it.status]) return false;
    if(!words.length)return true;
    if(!searchIndex.has(it)){
      searchIndex.set(it,normalizeSearch([it.name,it.brand,it.model,it.category,it.sub,...(it.cities||[])].join('|')));
    }
    return words.every(w=>searchIndex.get(it).includes(w));
  });
  return sorters[sort]?list.sort(sorters[sort]):list;
}
function filters(){
  const options=(values,k)=>values.map(value=>`<option value="${escape(value)}" ${filter[k]===value?'selected':''}>${escape(value)||'全部分类'}</option>`).join('');
  const {root:box,close}=modal('筛选与排序',`<form class="stack">
    <label class="field">分类<select name="category">${options(['',...new Set(items.map(it=>it.category))],'category')}</select></label>
    <label class="field">物品状态<select name="status">${options(['全部状态','持有中','已结束',...Object.values(stateText)],'status')}</select></label>
    <label class="field">排序方式<select name="sort">${options(Object.keys(sorters).filter(k=>!hidden||!moneySorts.has(k)),'sort')}</select></label>
    <div class="confirm-buttons"><button class="btn" type="button">重置</button><button class="btn primary" type="submit">完成</button></div></form>`);
  const form=$('form',box);
  const preview=()=>{
    const next={...filter,...Object.fromEntries(new FormData(form))};
    if(next.category)next.group='全部';
    return next;
  };
  const count=()=>{
    const n=filtered(preview()).length;
    $('button[type=submit]',form).textContent=`查看 ${n} 件`;
  };
  form.onchange=count;
  count();
  $('button',box).onclick=()=>{filter=clean();searching=false;close();rearrange(render)};
  form.onsubmit=e=>{
    e.preventDefault();
    filter=preview();
    close();rearrange(render);
  };
}
function go(next){
  if(page===next&&!detailOpen)return;
  const prev=$('.mast [aria-current]')?.getBoundingClientRect();
  page=next;fromSummary=false;detailOpen=false;
  render();window.scrollTo(0,0);reveal();
  const btn=$('.mast [aria-current]');
  if(prev && btn && !narrow.matches){
    const dist=prev.left-btn.getBoundingClientRect().left;
    btn.style.setProperty('--travel',dist+'px');
    btn.classList.add('arriving');
  }
  if(btn&&narrow.matches)animate($('svg',btn),[{scale:'.78'},{scale:'1.14'},{scale:'1'}]);
}
// Keep only a non-identifying route marker. No item IDs or filters go into the URL.
function back(){
  if(history.state?.huibenDetail){
    history.back();
    return;
  }
  restoreList();
}
function restoreList(){
  if(fromSummary)page='summary';
  detailOpen=false;fromSummary=false;render();
  if(narrow.matches){
    window.scrollTo(0,listTop);
    const selected=$('.piece[aria-pressed=true]');
    if(selected) {
      const pos=selected.getBoundingClientRect();
      if(pos.bottom>innerHeight-78||pos.top<0)selected.scrollIntoView({block:'center'});
    }
    selected?.focus({preventScroll:true});
    animate(selected,[{scale:'.95'},{scale:'1.03'},{scale:'1'}]);
  }
}
let listTop=0;
window.addEventListener('popstate',()=>{
  if(!user&&!demo)return;
  if(!history.state?.huibenDetail && detailOpen && narrow.matches){
    const sheet=$('dialog[open]');
    if(sheet){
      history.pushState({huibenDetail:true},'');
      // Share Escape's dirty/saving checks with a browser Back gesture.
      sheet.dispatchEvent(new Event('cancel',{cancelable:true}));
    }else restoreList();
  }else if(history.state?.huibenDetail){
    if(narrow.matches&&items.some(it=>it.id===focusId))openDetail(focusId);
    else history.replaceState(null,'');
  }
});
function openDetail(id){
  const origin=$('.piece[aria-pressed=true] .art')?.getBoundingClientRect();
  if(narrow.matches&&!history.state?.huibenDetail)history.pushState({huibenDetail:true},'');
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
    animate($('.hero-art img',side),[{opacity:.3,scale:'.88',translate:'0 10px'},{opacity:1,scale:'1',translate:'0 0'}]);
    side.scrollTop=0;
    if(side.getBoundingClientRect().bottom<200)window.scrollTo(0,0);
  }
}
// Navigate the current filtered order without losing the shelf's scroll position.
function showItem(side,item,list,mobile=false){
  detail(side,item,context(),mobile);
  const stage=mobile?side.parentElement:side;
  stage.dataset.material=material(item);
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
    current.querySelector('img').getAnimations().forEach(a=>a.cancel());
    animate(current.querySelector('img'),[{opacity:0,translate:`${direction*42}px 0`,rotate:`${direction*6}deg`},{opacity:1,translate:'0 0',rotate:'0deg'}]);
    current.querySelector(direction===1?'[data-cmd=next]':'[data-cmd=prev]').focus({preventScroll:true});
  }
  $('[data-cmd=prev]',hero).onclick=()=>step(-1);
  $('[data-cmd=next]',hero).onclick=()=>step(1);
  let start;
  const photo=$('img',hero);
  // The object follows a horizontal drag. Vertical scroll belongs to the browser.
  function release(){
    const {translate,rotate,opacity}=photo.style;
    photo.style.translate=photo.style.rotate=photo.style.opacity='';
    if(translate)animate(photo,[{translate,rotate,opacity},{translate:'0 0',rotate:'0deg',opacity:1}],230);
    start=null;
  }
  hero.onpointerdown=e=>{
    if(e.isPrimary && e.pointerType!=='mouse' && !e.target.closest('button')) {
      start={id:e.pointerId,x:e.clientX,y:e.clientY};
      hero.setPointerCapture(e.pointerId);
    }
  };
  hero.onpointercancel=release;
  hero.onpointermove=e=>{
    if(start?.id!==e.pointerId||reduced.matches)return;
    const x=e.clientX-start.x,y=e.clientY-start.y;
    if(Math.abs(x)<6||Math.abs(x)<Math.abs(y)*1.4)return;
    if(!photo.style.translate)photo.getAnimations().forEach(a=>a.cancel());
    const offset=Math.tanh(x/150);
    photo.style.translate=offset*24+'% 0';
    photo.style.rotate=offset*8+'deg';
    photo.style.opacity=1-Math.abs(offset)*.55;
  };
  hero.onpointerup=e=>{
    if(start?.id!==e.pointerId)return;
    const x=e.clientX-start.x, y=e.clientY-start.y;
    if(Math.abs(x)>48 && Math.abs(x)>Math.abs(y)*1.4){
      start=null;
      step(x<0?1:-1);
    }else release();
  };
}
function shelfPrice(it){
  if(hidden)return '<span class="daily">••••</span>';
  const daily=cost(it,date), value=Math.abs(daily);
  const full=money(value);
  const unit=it.single?'':'/天';
  const profit=daily<0?'净收益 ':'';
  // Keep the exact amount in the detail panel, tooltip and accessible name.
  let amount=full.slice(1), prefix='';
  if(value>=1e7){
    const [scale,suffix]=value>=1e10?[1e10,'亿']:[1e6,'万'];
    const rounded=Number((value/scale).toFixed(2));
    amount=rounded+suffix;
    if(Math.round(rounded*scale)!==Math.round(value))prefix='≈';
  }
  const tooltip=profit+full+unit;
  return `<span class="daily${profit?' gain':''}${amount.length>7?' large':''}" title="${tooltip}">
    <span aria-hidden="true">${profit?'<small>净收益 </small>':''}${prefix}<i>¥</i>${amount}<small>${unit}</small></span><span class="sr-only">${tooltip}</span>
  </span>`;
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
  // Only the search field redraws this same grid. Reuse its decoded photos while
  // typing. Theme, accounts, masking and edits recreate the grid and its cache.
  const cards=grid.cards??=new Map();
  const missing=list.filter(it=>!cards.has(it));
  if(missing.length){
    const template=document.createElement('template');
    template.innerHTML=missing.map((it,i)=>{
      const label=it.single?'单次':stateText[it.status];
      const status=it.status==='active'?'':`<small class="tag">${escape(label)}</small>`;
      const summary=compact?`<small class="meta">${escape(label)} · ${days(it,date)} 天</small>`:'';
      return `<div class="slot" data-material="${material(it)}">
        <button class="piece" aria-pressed="false">
          <span class="art">${picture(it,i>=12)}${compact?'':status}</span>
          ${it.pinned?`<span class="pinned">${icon('tack',15)}<span class="sr-only">已置顶</span></span>`:''}
          <strong title="${escape(it.name)}">${escape(it.name)}</strong>${summary}
          ${shelfPrice(it)}
        </button>
        ${compact?'':`<button class="slot-menu" data-more aria-label="${escape(it.name)}的快捷操作" aria-haspopup="dialog">${icon('more',16)}</button>`}
        ${compact?`<button class="round quick-fee" data-fee title="添加费用" aria-label="给${escape(it.name)}添加费用">${icon('plus',19)}</button>`:''}
      </div>`;
    }).join('');
    Array.from(template.content.children).forEach((slot,i)=>{
      slot.itemKey=missing[i].id;
      cards.set(missing[i],slot);
    });
  }
  const results=list.map((it,i)=>{
    const slot=cards.get(it), button=$('.piece',slot);
    button.dataset.i=i;
    button.setAttribute('aria-pressed',String(it.id===focusId));
    slot.lastElementChild.dataset[compact?'fee':'more']=i;
    return slot;
  });
  grid.replaceChildren(...results);
  grid.onclick=e=>{
    const btn=e.target.closest('button');
    if(!btn)return;
    if(btn.hasAttribute('data-more'))return menu(list[+btn.dataset.more],true);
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
  const applied=['category','status','sort'].filter(key=>filter[key]!==clean()[key]);
  main.innerHTML=`<div class="workspace"><section class="catalog">
    <div class="catalog-head"><h1>物品库 <small id="count" role="status"></small></h1>
    <div class="tools">${round('view',compact?'切换到陈列柜':'切换到列表',compact?'grid':'list') }${round('search','搜索物品') }${round('filter','筛选与排序','filter',24)}</div></div>
    ${searching?`<label class="searchbox">${icon('search')}<input type="search" placeholder="搜索名称、分类、品牌或城市" aria-label="搜索" value="${escape(filter.q)}">${round('cancel','取消搜索','close',18)}</label>`:''}
    <div class="tabs">${Object.keys(groups).map(k=>`<button data-group="${k}" aria-pressed="${filter.group===k}">${k}</button>`).join('')}</div>
    ${applied.length?`<div class="applied">${applied.map(k=>`<button data-cmd="clear" data-key="${k}" aria-label="移除${escape(filter[k])}">${escape(filter[k])} ${icon('close',14)}</button>`).join('')}</div>`:''}
    <div class="shelf${compact?' compact':''}"></div>
  </section><aside class="inspector"></aside></div>`;
  const search=$('[data-cmd=search]');
  const shortcut=/Mac|iPhone|iPad/.test(navigator.platform)?'⌘ K':'Ctrl K';
  search.setAttribute('aria-keyshortcuts','/ Meta+k Control+k');
  search.title=`搜索物品（/ 或 ${shortcut}）`;
  search.innerHTML+=`<span>搜索</span><kbd>${shortcut}</kbd>`;
  gestures($('.shelf'),index=>menu(filtered()[index],true));
  const startSearch=()=>{
    filter.q='';searching=!searching;render();
    $(searching?'.searchbox input':'[data-cmd=search]')?.focus({preventScroll:true});
  };
  $('.catalog').onclick=e=>{
    const btn=e.target.closest('button'); if(!btn)return;
    if(btn.dataset.group){
      const current=$('.tabs [aria-pressed=true]');
      const offset=current.offsetLeft-btn.offsetLeft;
      filter.group=btn.dataset.group;filter.category='';
      rearrange(render);
      const tab=$('.tabs [aria-pressed=true]');
      tab.focus({preventScroll:true});
      tab.style.setProperty('--offset',offset+'px');
      tab.parentElement.classList.add('moving');
      return;
    }
    switch(btn.dataset.cmd){
      case 'view':
        compact=!compact;
        localStorage.setItem('huiben.view',compact?'list':'grid');
        rearrange(render);
        $('[data-cmd=view]').focus({preventScroll:true});
        break;
      case 'clear':filter[btn.dataset.key]=clean()[btn.dataset.key];rearrange(render);break;
      case 'cancel':case 'search':startSearch();break;
      case 'filter':filters();break;
    }
  };
  if(searching){
    const input=$('.searchbox input');
    const update=()=>{
      if(input.value===filter.q)return;
      filter.q=input.value;
      drawShelf();
    };
    input.oninput=e=>{if(!e.isComposing)update()};
    input.oncompositionend=update;
    input.enterKeyHint='go';
    input.onkeydown=e=>{
      if(e.isComposing)return;
      if(e.key==='Escape'){e.preventDefault();startSearch();return}
      if(!['ArrowDown','ArrowUp','Enter'].includes(e.key))return;
      e.preventDefault();
      const list=filtered();
      if(!list.length)return;
      if(e.key==='Enter'){
        const item=list.find(it=>it.id===focusId)||list[0];
        if(e.metaKey||e.ctrlKey)return expense(item);
        input.blur();openDetail(item.id);
        $('.piece[aria-pressed=true]')?.focus({preventScroll:true});
        return;
      }
      const index=(list.findIndex(it=>it.id===focusId)+(e.key==='ArrowDown'?1:-1)+list.length)%list.length;
      focusId=list[index].id;
      $('.piece[aria-pressed=true]')?.setAttribute('aria-pressed','false');
      const next=$('.piece[data-i="'+index+'"]');
      next.setAttribute('aria-pressed','true');
      if(!narrow.matches){showItem($('.inspector'),list[index],list);$('.inspector').scrollTop=0}
      if(next.getBoundingClientRect().top<0||next.getBoundingClientRect().bottom>innerHeight-80)next.scrollIntoView({block:'center'});
    };
  }
  drawShelf();
}
function render(){
  if(!demo&&!user){auth();return}
  const selected=items.find(it=>it.id===focusId);
  if(history.state?.huibenDetail&&(!narrow.matches||!detailOpen||!selected))history.replaceState(null,'');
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
window.addEventListener('keydown',e=>{
  if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='k'&&!e.isComposing&&!e.altKey&&!$('dialog')&&(demo||user)){
    e.preventDefault();
    if(page!=='library'||detailOpen)go('library');
    if(!searching)$('[data-cmd=search]').click();
    $('.searchbox input')?.select();
    return;
  }
  if(e.defaultPrevented||e.isComposing||e.ctrlKey||e.altKey||e.metaKey||$('dialog')||
    e.target.closest('input,textarea,select,[contenteditable]'))return;
  if(e.key==='Escape'&&detailOpen&&narrow.matches)return back();
  if(page!=='library'||(!demo&&!user))return;
  if(e.key==='/'&&$('.catalog')){
    e.preventDefault();
    if(!searching)$('[data-cmd=search]').click();
    $('.searchbox input')?.select();
  }
  if(e.key==='ArrowLeft'||e.key==='ArrowRight'){
    const cmd=e.key==='ArrowLeft'?'prev':'next';
    const button=$('.hero-art [data-cmd='+cmd+']');
    if(button){e.preventDefault();button.click()}
  }
});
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
