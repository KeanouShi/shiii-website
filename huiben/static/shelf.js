import {$} from './ui.js';

const reduced=matchMedia('(prefers-reduced-motion: reduce)');
const fine=matchMedia('(hover:hover) and (pointer:fine)');
const finish={
  sand:'watch chair sofa lamp basketball bag lipstick cooker coffee'.split(' '),
  ice:'case phone tablet car bike scooter skis ac'.split(' '),
  mint:'headphones buds gym sneaker plant fridge'.split(' '),
  silver:'camera glasses lens motorcycle'.split(' ')
};
export function material(item){
  return Object.keys(finish).find(key=>finish[key].includes(item.icon))||'iris';
}

// Only measure visible cards. The same item can move between rows or change views.
function positions(){
  const result=new Map();
  for(const slot of document.querySelectorAll('.slot')){
    const art=$('.art',slot).getBoundingClientRect();
    if(art.top>innerHeight+140)break;
    if(art.bottom>0)result.set(slot.itemKey,{slot,art});
  }
  return result;
}
export function rearrange(update){
  if(reduced.matches)return update();
  const before=positions();
  update();
  const after=positions();
  let i=0;
  for(const [key,{slot,art}] of after){
    const prev=before.get(key)?.art;
    const options={duration:350,delay:Math.min(6,i++)*14,fill:'backwards',easing:'cubic-bezier(.18,.76,.23,1)'};
    if(!prev){
      slot.animate([{opacity:0,transform:'translateY(12px) scale(.95)'},{opacity:1,transform:'none'}],options);
      continue;
    }
    const x=prev.left-art.left+(prev.width-art.width)/2,y=prev.top-art.top+(prev.height-art.height)/2;
    if(Math.abs(prev.height-art.height)>2){
      $('.art',slot).animate([{transform:`translate(${x}px,${y}px) scale(${prev.height/art.height})`},{transform:'none'}],options);
      slot.animate([{opacity:.35},{opacity:1}],options);
    }else if(x||y){
      slot.animate([{transform:`translate(${x}px,${y}px)`},{transform:'none'}],options);
    }
  }
}

export function gestures(grid,show){
  let start=null, timer, held=false;
  const cancel=()=>{clearTimeout(timer);start=null};
  grid.onpointerdown=e=>{
    cancel(); held=false;
    const btn=e.target.closest('.piece');
    if(!btn||!e.isPrimary||e.pointerType==='mouse')return;
    start={x:e.clientX,y:e.clientY};
    timer=setTimeout(()=>{
      if(!btn.isConnected||$('dialog'))return;
      held=true;
      cancel();show(+btn.dataset.i);
    },530);
  };
  grid.onpointerup=grid.onpointercancel=grid.onpointerleave=cancel;
  grid.oncontextmenu=e=>{
    const btn=e.target.closest('.piece');
    if(!btn||e.shiftKey)return;
    e.preventDefault();
    if(start)held=true;
    cancel();
    if(!$('dialog'))show(+btn.dataset.i);
  };
  // A compatibility click after lifting the finger could land on the new dialog.
  grid.addEventListener('touchend',e=>{
    if(held&&e.cancelable)e.preventDefault();
  },{passive:false});
  grid.addEventListener('click',e=>{
    if(held && e.detail){held=false;e.stopPropagation();e.preventDefault()}
  },true);
  const compact=grid.classList.contains('compact');
  let last;
  grid.onpointermove=e=>{
    if(start&&Math.hypot(e.clientX-start.x,e.clientY-start.y)>9)cancel();
    if(compact||!fine.matches||reduced.matches||e.pointerType!=='mouse')return;
    const btn=e.target.closest('.piece');
    if(!btn)return;
    const r=btn.getBoundingClientRect();
    btn.style.setProperty('--u',((e.clientX-r.left)/r.width*100).toFixed(1)+'%');
    btn.style.setProperty('--v',((e.clientY-r.top)/r.height*100).toFixed(1)+'%');
    last=btn;
  };
  grid.onpointerout=e=>{
    if(!last||last.contains(e.relatedTarget))return;
    last.style.removeProperty('--u');last.style.removeProperty('--v');last=null;
  };
}
