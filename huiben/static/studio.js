// A local, reversible cost experiment. No account data or network calls.
import {yuan} from './cost.js';
import {$,picture} from './ui.js';

const samples=[
  ['watch','智能手表',360000],
  ['camera','微单相机',984000],
  ['headphones','头戴耳机',180000],
];
export const studio=`<div class="scene">
  <div class="object">
    <svg class="dial" viewBox="-100 -100 200 200" aria-hidden="true">
      <circle r="91" fill="none" stroke="currentColor" stroke-width="1"/>
      <circle r="96" fill="none" stroke="currentColor" stroke-width="4" pathLength="100" stroke-dasharray=".21 .79"/>
      <g transform="rotate(-130)">
        <circle class="elapsed" r="91" pathLength="100" stroke-width="1.7" stroke-linecap="round" fill="none" stroke="currentColor"/>
        <g class="hand"><circle cx="91" r="3" stroke="#fff" stroke-width="1.4" fill="currentColor"/></g>
      </g>
    </svg>
    ${picture({icon:'watch'})}
  </div>
  <div class="instruments">
    <div class="specimens" role="group" aria-label="选择试算物品">
      ${samples.map(([icon,name],i)=>`<button aria-label="试算${name}" title="${name}" data-sample="${i}" aria-pressed="${!i}">${picture({icon})}</button>`).join('')}
    </div>
    <div class="trial">
      <div class="trial-head"><span></span><span>试算</span></div>
      <output for="duration"></output><small> / 天</small>
      <label for="duration">持有 <b>800</b> 天</label>
      <input id="duration" aria-label="试算持有天数" type="range" min="1" max="1095" value="800">
    </div>
  </div>
</div>`;
export function mountStudio(animate){
  const slider=$('#duration'), scene=$('.scene'), elapsed=$('.elapsed'), hand=$('.hand');
  let price;
  slider.oninput=()=>{
    const n=Number(slider.value), daily=yuan(price/n), progress=(n-1)/1094;
    $('.trial b').textContent=n;
    $('.trial output').textContent=daily;
    slider.style.setProperty('--progress',progress*100+'%');
    slider.setAttribute('aria-valuetext',`${n} 天，每天 ${daily}`);
    elapsed.setAttribute('stroke-dasharray',progress*72+' 100');
    hand.setAttribute('transform',`rotate(${progress*259.2})`);
  };
  const choose=b=>{
    const [icon,name,cents]=samples[b.dataset.sample];
    const previous=$('.specimens [aria-pressed=true]');
    const direction=+b.dataset.sample>+previous.dataset.sample?1:-1;
    previous.setAttribute('aria-pressed','false');
    b.setAttribute('aria-pressed','true');
    $('.poster').dataset.model=icon;
    $('.trial-head span').textContent=`${name} · ${yuan(cents,true)}`;
    price=cents;
    slider.oninput();
    if(previous===b)return;
    const photo=$('.object img',scene);
    photo.src=$('img',b).src;
    animate(photo,[{opacity:0,transform:`translateX(${direction*28}px) scale(.81) rotate(${direction*12}deg)`},
      {opacity:1,transform:'scale(1.04)',offset:.63},{transform:'none'}],470);
    animate($('.trial output'),[{opacity:.2,translate:'0 5px'},{opacity:1,translate:'0 0'}]);
  };
  for(const b of scene.querySelectorAll('[data-sample]'))b.onclick=()=>choose(b);
  choose($('[data-sample]'));
}
