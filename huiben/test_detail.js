import assert from 'node:assert/strict';
import {cost,days,net,shift,yuan} from './static/cost.js';
import {detail,projection} from './static/detail.js';

const today='2024-02-28';
const watch=Object.freeze({
  category:'数码电子',sub:'智能手表',name:'手表',date:'2023-04-18',status:'active',
  price:248800,expenses:Object.freeze([{date:today,type:'维修',amount:32300}])
});
const paid=net(watch,today),age=days(watch,today);
for(let ahead=0;ahead<=365;ahead++){
  const p=projection(today,paid,age,ahead,yuan);
  assert.equal(p.date,shift(today,ahead));
  assert.equal(p.days,days(watch,p.date));
  assert.equal(p.daily,yuan(cost(watch,p.date)));
}
assert.equal(projection(today,paid,age,1,yuan).date,'2024-02-29');
assert.equal(projection(today,paid,age,365,yuan).date,'2025-02-27');
assert.equal(projection(today,0,1,30,yuan).difference,'与今天相同');
assert.equal(projection(today,1,3,1,yuan).difference,'降幅不足 ¥0.01');
// ¥0.01 today and ¥0.00 tomorrow. Compare displayed values, not a separately rounded delta.
assert.equal(projection(today,1,2,1,yuan).difference,'比今天少 ¥0.01');
assert.equal(projection(today,999999999999,1,0,yuan).daily,'¥9,999,999,999.99');

// Minimal rendering surface. Browser tests cover actual range, focus and pointer events.
function inspect(item,hidden=false){
  const nodes=new Map();
  function find(selector){
    if(!nodes.has(selector))nodes.set(selector,{
      getBoundingClientRect:()=>({top:700,bottom:440}),style:{},setAttribute(){},classList:{toggle(){}},querySelector:find,querySelectorAll:()=>[]
    });
    return nodes.get(selector);
  }
  const root=find('root');
  detail(root,item,{today,money:hidden?()=>'••••':yuan,hidden},true);
  const header=find('.spark h3'),plot=find('.plot');
  return {root,header,plot,find,click:dataset=>header.onclick({target:{closest:()=>({dataset})}})};
}
const view=inspect(watch);
for(const n of [7,30,90,180])assert.match(view.header.innerHTML,new RegExp('data-period="'+n+'"'));
assert.equal(view.plot.className,'plot');
assert.match(view.find('.curve').innerHTML,/fee-mark/);
view.find('input').oninput();
assert.match(view.find('output').textContent,/追加 ¥323\.00/);
view.click({period:'180'});
view.click({track:'forecast'});
view.click({ahead:'365'});
assert.equal(view.find('[data-date]').dateTime,'2025-02-27');
assert.equal(view.find('[data-daily]').textContent,yuan(cost(watch,'2025-02-27')));
view.find('[data-step="1"]').onclick();
assert.equal(view.find('input').value,365);
view.find('input').value='0';
view.find('input').oninput();
view.find('[data-step="-1"]').onclick();
assert.equal(view.find('[data-daily]').textContent,yuan(cost(watch,today)));
view.find('[data-step="1"]').onclick();
view.click({track:'history'});
assert.match(view.find('.curve').innerHTML,/max="179"/);
view.click({track:'forecast'});
assert.equal(view.find('[data-date]').dateTime,'2024-02-29');
assert.equal(inspect({...watch,date:today}).plot.className,'plot forecast');
assert.match(inspect({...watch,status:'idle'}).header.innerHTML,/data-track="forecast"/);
for(const item of [
  {...watch,status:'sold',sale:500000,endDate:today},
  {...watch,status:'used',endDate:today},
  {...watch,category:'会员订阅',expiry:today}
])assert.doesNotMatch(inspect(item).header.innerHTML,/data-track="forecast"/);
assert.doesNotMatch(inspect({...watch,single:true,status:'used',date:today,endDate:today}).root.innerHTML,/spark|forecast/);
assert.doesNotMatch(inspect(watch,true).root.innerHTML,/spark|forecast|¥|净收益/);
console.log('物品详情历史区间、未来试算、分位精度、日期边界及隐私测试通过');
