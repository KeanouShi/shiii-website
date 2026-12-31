import {icons,defaultIcon} from './cost.js';

const symbols={
  tack:'M10 4l10 10m-2-2-5 2-2 5-6-6 5-2 2-5M8 16l-5 5',
  list:'M8 5h13M8 12h13M8 19h13M3 5h.3M3 12h.3M3 19h.3',
  'plus':'M12 5v14M5 12h14','close':'m6 6 12 12M6 18 18 6','check':'m4 12 5 5L20 6',
  'arrow-left':'M21 12H3m8-8-8 8 8 8','arrow-up':'M12 21V3m-7 7 7-7 7 7','arrow-down':'M12 3v18m-7-7 7 7 7-7',
  'chevron':'m9 5 7 7-7 7','down':'m5 9 7 7 7-7',
  'search':'M19 10.75a8.25 8.25 0 1 1-16.5 0 8.25 8.25 0 1 1 16.5 0Zm-2.5 6 5 5',
  'filter':'M3 6h6m4 0h8M3 18h10m4 0h4M13 6a2 2 0 1 0-4 0 2 2 0 1 0 4 0ZM17 18a2 2 0 1 0-4 0 2 2 0 1 0 4 0Z',
  'user':'M16 7a4 4 0 1 1-8 0 4 4 0 1 1 8 0ZM3.7 21v-1a8.5 7 0 0 1 16.6 0v1Z',
  'chart':'M10 3A9.45 9.45 0 1 0 21 14H10ZM14 2v8h8a10 10 0 0 0-8-8Z',
  'grid':'M3 4q0-1 1-1h5q1 0 1 1v5q0 1-1 1H4q-1 0-1-1ZM14 4q0-1 1-1h5q1 0 1 1v5q0 1-1 1h-5q-1 0-1-1ZM3 15q0-1 1-1h5q1 0 1 1v5q0 1-1 1H4q-1 0-1-1ZM14 15q0-1 1-1h5q1 0 1 1v5q0 1-1 1h-5q-1 0-1-1Z',
  'camera':'M2 8q0-2 2-2h3l2-3h6l2 3h3q2 0 2 2v10q0 2-2 2H4q-2 0-2-2ZM16 13a4 4 0 1 0-8 0 4 4 0 1 0 8 0Z',
  'image':'M3 3h18v18H3ZM3 17l5-5 4 4 5-6 4 5M11 8a2 2 0 1 0-4 0 2 2 0 1 0 4 0Z',
  'calendar':'M5 5h14q2 0 2 2v12q0 2-2 2H5q-2 0-2-2V7q0-2 2-2ZM3 10h18M8 3v4m8-4v4',
  'edit':'m4 16 13-13 4 4-13 13-5 1ZM14 6l4 4M13 21h8',
  'trash':'M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7m4-7v7',
  'eye':'M2 12q10-16 20 0-10 16-20 0ZM15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0Z',
  'eye-off':'M3 3l18 18M9 4.5q7-2 13 7.5l-2 3M5 8l-3 4q6 11 15 6M10 10a3 3 0 0 0 4 4',
  'moon':'M21 13A9 9 0 0 1 11 3a9 9 0 1 0 10 10Z',
  'sun':'M17 12a5 5 0 1 1-10 0 5 5 0 1 1 10 0ZM12 2v2m0 16v2M2 12h2m16 0h2M5 5l1 1m12 12 1 1M5 19l1-1M18 6l1-1',
  'logout':'M10 4H4v16h6M8 12h14m-5-5 5 5-5 5',
  'download':'M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5',
  'pin':'M20 10q0 5-8 12-8-7-8-12a8 8 0 0 1 16 0ZM15 10a3 3 0 1 1-6 0 3 3 0 1 1 6 0Z',
  'lock':'M5 10h14v11H5ZM8 10V7a4 4 0 1 1 8 0v3M12 14v3',
  'undo':'M4 4v6h6M4 10q4-5 10-4a7 7 0 0 1 0 14H7',
  'more':'M4 12h.05M12 12h.05M20 12h.05',
  'box':'M3 7l9-5 9 5v10l-9 5-9-5ZM3 7l9 5 9-5m-9 5v10M8 4.5l9 5'
};
export const icon=(name,size=20)=>`<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${name==='more'?3.8:1.85}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${symbols[name]||symbols.box}"/></svg>`;
export const escape = x=>String(x??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'","&#39;");
export function picture(it, lazy=false) {
  const slug=Object.hasOwn(icons,it.icon)?it.icon:defaultIcon(it.category,it.sub);
  const own=typeof it.image==='string' && /^data:image\/(jpeg|png|webp);base64,/.test(it.image);
  return `<img ${lazy?'loading="lazy" decoding="async" ':''}class="product-img${own?' uploaded':''}" draggable="false" src="${own?escape(it.image):'/icons/'+slug+'.png'}" alt="">`;
}
export const wordmark=`<span class="wordmark"><img src="/mark.svg" alt="">回本了么</span>`;
export const $=(sel,parent=document)=>parent.querySelector(sel);
let timer;
export function toast(message) {
  const node=$('dialog[open]:last-of-type .notice')||$('#toast');
  node.textContent=message;node.classList.add('live');
  clearTimeout(timer);
  timer=setTimeout(()=>document.querySelectorAll('.live').forEach(n=>n.classList.remove('live')),3100);
}
export function modal(title,html) {
  const el=document.createElement('dialog');
  el.className='sheet';
  el.setAttribute('aria-label',title);
  el.innerHTML=`<header class="sheet-head"><h2>${escape(title)}</h2><button type="button" class="round" aria-label="关闭">${icon('close')}</button></header><div class="sheet-body">${html}</div><div class="notice" role="status"></div>`;
  document.body.append(el);
  function close(){el.close();el.remove()}
  el.addEventListener('close',()=>el.remove());
  const saving=()=>!!$('form[inert],button[type=submit]:disabled,[aria-busy=true]',el);
  $('.sheet-head button',el).onclick=()=>{if(!saving())close()};
  let dirty=false;
  const changed=e=>{
    if(e.target.closest('form') && e.target.type!=='search')dirty=true;
  };
  el.addEventListener('input',changed);
  el.addEventListener('change',changed);
  el.addEventListener('click',e=>{
    if(e.target.closest('[data-art],[data-auto],[data-day]'))dirty=true;
  });
  const dismiss=e=>{
    if(saving()){e.preventDefault();return}
    if(!dirty)return close();
    e.preventDefault();
    toast('已保留正在填写的内容，放弃请点右上角关闭');
  };
  el.addEventListener('cancel',dismiss);
  el.addEventListener('click',e=>{
    if(e.target===el){
      const {left,right,top,bottom}=el.getBoundingClientRect();
      if(e.clientX<left||e.clientX>right||e.clientY<top||e.clientY>bottom) dismiss(e);
    }
  });
  el.showModal();
  return {root:$('.sheet-body',el),close};
}
export function confirmAction(title,copy,label,fn,danger=false){
  const {root,close}=modal(title,`<p class="confirm-copy">${escape(copy)}</p><div class="confirm-buttons"><button class="btn">取消</button><button class="btn ${danger?'danger':'primary'}">${escape(label)}</button></div><div class="error" role="alert"></div>`);
  const [cancel,submit]=root.querySelectorAll('button');
  cancel.onclick=close;
  submit.onclick=async()=>{submit.disabled=true;try{await fn();close()}catch(e){$('.error',root).textContent=e.message;submit.disabled=false}};
}
