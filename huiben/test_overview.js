import assert from 'node:assert/strict';
import { cost, current, shift, yuan } from './static/cost.js';
import { flow, span, valueOn, netLabel, series, renderOverview } from './static/overview.js';

// 固定为第二季度首日。当前区间只到今天，历史区间含首尾两天。
const today = '2024-04-01', first = '2024-02-28';
const q1 = span(today, first, 'quarter', -1);
const q2 = span(today, first, 'quarter', 0);
const all = span(today, first, 'all', 0);
assert.deepEqual(q1, {start:'2024-01-01', end:'2024-03-31', label:'2024 年第 1 季度'});
assert.deepEqual(q2, {start:today, end:today, label:'2024 年第 2 季度'});
assert.deepEqual(all, {start:first, end:today, label:'全部时间'});
assert.equal(span(today, first, 'quarter', -2).start, '2023-10-01');
assert.equal(span(today, first, 'year', -1).end, '2023-12-31');
assert.equal(span(today, first, 'month', -2).end, '2024-02-29');
assert.equal(span('2023-03-01', first, 'month', -1).end, '2023-02-28');

for (const unit of ['month','quarter','year']) {
  for (let offset = 0; offset >= -48; offset--) {
    const period = span(today, first, unit, offset);
    const prev = span(today, first, unit, offset - 1);
    assert.equal(shift(prev.end, 1), period.start, period.label);
    assert.ok(period.start <= period.end && period.end <= today, period.label);
  }
}

// 金额单位为分。手表购于第一季度，第二季度出售，卖出当天还有一笔费用。
const watch = {
  date:first, price:10000, status:'sold', endDate:today, sale:6000, fee:500,
  expenses:[
    {date:'2024-02-29', amount:2000},
    {date:'2024-03-31', amount:400},
    {date:today, amount:100}
  ]
};
const idle = {date:'2024-03-31', price:3100, status:'idle', idleDate:today, expenses:[]};
const gift = {date:today, price:0, status:'active', method:'他人赠予', expenses:[]};
const assets = [watch, idle, gift];
assert.deepEqual(flow([], all), {added:0, purchases:0, fees:0, sales:0, out:0});
assert.deepEqual(flow(assets, q1), {added:2, purchases:13100, fees:2400, sales:0, out:15500});
assert.deepEqual(flow(assets, q2), {added:1, purchases:0, fees:100, sales:5500, out:-5400});
assert.deepEqual(flow(assets, all), {added:3, purchases:13100, fees:2500, sales:5500, out:10100});

// 回看持有成本时，未来的费用、出售和购入都不能提前计入。闲置仍算持有。
const daily = date => valueOn(assets, 'assets', date, cost);
assert.equal(daily('2024-02-27'), 0);
assert.equal(daily(first), 10000);
assert.equal(daily('2024-02-29'), 6000);
assert.equal(daily('2024-03-31'), 12400 / 33 + 3100);
assert.equal(daily(today), 1550);
assert.equal(valueOn([watch], 'past', '2024-03-31', cost), 0);
assert.equal(valueOn([watch], 'past', today, cost), 7000);

// 各件物品的日均先相加，再统一显示到分。
const tiny = {date:'2024-03-30', price:1, status:'active', expenses:[]};
assert.equal(yuan(valueOn([tiny, tiny], 'assets', today, cost)), '¥0.01');

// 订阅按完整有效期分摊，到期当天仍有效。单次消费只累计实付金额。
const pass = current({
  category:'会员订阅', date:'2024-02-01', expiry:'2024-02-29',
  price:2900, status:'active', expenses:[]
}, today);
assert.equal(valueOn([pass], 'period', '2024-02-01', cost), 100);
assert.equal(valueOn([pass], 'period', '2024-02-29', cost), 100);
assert.equal(valueOn([pass], 'period', '2024-03-01', cost), 0);
const haircut = {date:first, endDate:first, price:5000, status:'used', single:true, expenses:[]};
assert.equal(valueOn([haircut], 'once', '2024-02-27', cost), 0);
assert.equal(valueOn([haircut], 'once', today, cost), 5000);

// 收入和支出应从数值正负判断。隐藏金额时文案、曲线与排行不能泄露方向。
assert.equal(netLabel(flow(assets,q2).out,false),'净收入');
assert.equal(netLabel(0,false),'净支出');
assert.equal(netLabel(8765,true),netLabel(-8765,true));
const single = series(today,today,()=>123);
assert.equal(single.line,'180.00,48.00');
assert.equal(single.last,123);
const samples = [];
const sampled = series('2020-02-28',today,date=>{samples.push(date);return -1234});
assert.equal(samples.length,367);
assert.equal(samples[0],'2020-02-28');
assert.equal(samples.at(-1),today);
assert.equal(sampled.x(sampled.days),356);
assert.equal(sampled.y(-1234),48);
assert.ok(samples.every((day,i)=>i===0 || samples[i-1]<day));

const oldDocument = globalThis.document;
try {
  let page;
  globalThis.document = {createElement:()=>({querySelector:()=>null})};
  const root = {replaceChildren:child=>page=child};
  const items = [{...watch,id:'abc',name:'手表',sub:'腕表',category:'珠宝配饰',sale:50000}];
  const ctx = {items,today,cost,escape:String,icon:()=>'',picture:()=>'',money:yuan};
  renderOverview(root,ctx);
  page.onclick({target:{closest:()=>({dataset:{act:'group',v:'past'}})}});
  assert.match(page.innerHTML,/最终净收益/);
  assert.match(page.innerHTML,/净收益 ¥[0-9.]+.天/);
  renderOverview(root,{...ctx,hidden:true,money:()=>'••••'});
  assert.match(page.innerHTML,/最终净收支/);
  assert.doesNotMatch(page.innerHTML,/净收益|日均成本最高|¥|ov-spark|ov-plot/);
  assert.match(page.innerHTML,/按数量/);
} finally {
  if (oldDocument) globalThis.document=oldDocument;
  else delete globalThis.document;
}
console.log('总览的日期区间、收支方向、日均成本、历史结算、消费分组、曲线采样和隐私测试通过');
