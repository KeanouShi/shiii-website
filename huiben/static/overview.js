import { held, current, totalFees, dateNum, shift, net, stateText } from './cost.js';

const groups = { assets: '实物资产', period: '周期消费', once: '单次消费', past: '历史物品' };
const intervals = { month: '月', quarter: '季', year: '年', all: '全部' };
const scopes = { all: '全部分类', house: '不含房产', both: '不含房产及交通工具', custom: '自选分类' };
// Keep controls through a theme change or detail view, scoped to this account's loaded list.
const views = new WeakMap();
const count = (list, get) => list.reduce((a, it) => a + get(it), 0);
const proceeds = it => it.status === 'sold' ? it.sale - (it.fee || 0) : 0;
const kinds = it => it.single ? 'once' : ['个人养护', '会员订阅'].includes(it.category) ? 'period' : 'assets';
const shortDate = date => date.replaceAll('-', '.');
const dateString = (year, month) => String(year).padStart(4, '0') + '-' + String(month).padStart(2, '0') + '-01';

// Period boundaries are calendar dates, inclusive; only the current period ends today.
export function span(today, first, interval, offset) {
  if (interval === 'all') return { start: first, end: today, label: '全部时间' };
  const months = { month: 1, quarter: 3, year: 12 }[interval];
  const [year, m] = today.split('-').map(Number);
  const idx = year * 12 + Math.floor((m - 1) / months) * months + offset * months;
  const at = i => dateString(Math.floor(i / 12), i % 12 + 1);
  const label = Math.floor(idx / 12) + ' 年' + (interval === 'quarter' ?
    '第 ' + (idx % 12 / 3 + 1) + ' 季度' : interval === 'month' ? ' ' + (idx % 12 + 1) + ' 月' : '');
  return { start: at(idx), end: offset === 0 ? today : shift(at(idx + months), -1), label };
}

export function flow(items, { start, end }) {
  const inRange = d => d && d >= start && d <= end;
  const newItems = items.filter(it => inRange(it.date));
  const purchases = count(newItems, it => it.price);
  const fees = count(items, it => count(it.expenses, e => inRange(e.date) ? e.amount : 0));
  const sales = count(items, it => inRange(it.endDate) ? proceeds(it) : 0);
  return { added: newItems.length, purchases, fees, sales, out: purchases + fees - sales };
}

// Avoid exposing the sign of private balances through changing labels.
export function netLabel(value, hidden, expense='净支出', income='净收入') {
  if (hidden) return '净收支';
  return value < 0 ? income : expense;
}

function categoryChart(rows, metric, ctx, selected) {
  const map = new Map();
  for (const { item, values } of rows) {
    const key = item.category;
    map.set(key, (map.get(key) || 0) + values[metric]);
  }
  const data = [...map].sort((a,b) => b[1] - a[1]);
  const total = count(data, pair => pair[1]);
  if (!data.length) return '<p class="ov-blank">当前没有在用物品，可切换到历史物品查看结算。</p>';
  if (!total) return '<p class="ov-blank">该项合计为零，暂时无法计算占比。试试切换为数量。</p>';
  const segments = data.map(([,value],i) =>
    `<i style="--tone:var(--c${i%6});width:${100*value/total}%"></i>`).join('');
  return `<div class="ov-bar" aria-hidden="true">${segments}</div>` +
    data.map(([key,value],i) => {
      const ratio = value * 100 / total;
      const percent = ratio > 0 && ratio < 0.1 ? '&lt;0.1' : +ratio.toFixed(1);
      return `<button class="ov-line" data-act="category" data-cat="${ctx.escape(key)}"
          aria-pressed="${selected===key}" title="查看${ctx.escape(key)}排行">
        <i style="--tone:var(--c${i%6})"></i>
        <span>${ctx.escape(key)}</span><small>${percent}%</small>
        <strong>${metric === 'qty' ? value + ' 件' : ctx.money(value)}</strong>
        ${ctx.icon('chevron',14)}
      </button>`;
    }).join('');
}

// Recompute daily held cost based on what was actually in inventory on that date.
// Sale proceeds affect cash flow only on the sale date. Historical and one-off
// records instead use cumulative net spending, with no fictional holding period.
const endedBy = (it, day) => !held(it) &&
  (day > it.endDate || (day === it.endDate && it.status !== 'expired'));
function contribution(it, group, day, cost) {
  if (group === 'once') return net(it, day);
  if (group === 'past') return it.endDate <= day ? net(it, day) : 0;
  if (day < it.date) return 0;
  if (endedBy(it,day)) return 0;
  return cost(it, day);
}
export function valueOn(items, group, day, cost) {
  return count(items, it => contribution(it,group,day,cost));
}

// Compare endpoint balances, not cash flow. Re-price the earlier basket
// at today's denominators before adding charges that arrived in between.
export function movement(items, group, start, end, cost) {
  const changes = [];
  let before = 0, after = 0;
  for (const item of items) {
    const prev = contribution(item,group,start,cost);
    const now = contribution(item,group,end,cost);
    before += prev;
    after += now;
    const delta = now-prev;
    if (!delta) continue;
    const row = {item,delta,prev,now};
    if (group==='past') row.reason = stateText[item.status]+'结算';
    else if (group==='once') row.reason = item.date>start ? '新增消费' : '追加费用';
    else if (item.date>start) row.reason = item.method==='自己购买' ? '新购入' : '新增持有';
    else if (endedBy(item,end)) row.reason = stateText[item.status];
    else {
      const prior = item.expenses.filter(e=>e.date<=start);
      const rolled = cost({...item,expenses:prior},end);
      row.fees = now - rolled;
      row.time = rolled - prev;
      row.reason = row.fees ? '追加费用' : '持有天数增加';
    }
    changes.push(row);
  }
  changes.sort((a,b)=>Math.abs(b.delta)-Math.abs(a.delta));
  return {before,after,delta:after-before,changes};
}

// Evenly spaced calendar-day samples. The live marker uses the exact day,
// not an interpolation between two samples when the range exceeds a year.
export function series(start, end, read, limit = 366) {
  const days = dateNum(end) - dateNum(start);
  const steps = Math.min(days, limit);
  const data = Array.from({length: steps + 1}, (_,i) => {
    const offset = steps ? Math.round(i * days / steps) : 0;
    return {offset, value: read(shift(start, offset))};
  });
  const values = data.map(point => point.value);
  const min = Math.min(...values), max = Math.max(...values);
  const x = offset => days ? 4 + 352 * offset / days : 180;
  const y = value => max === min ? 48 : 90 - (value-min) / (max-min) * 80;
  const line = data.map(p => x(p.offset).toFixed(2) + ',' + y(p.value).toFixed(2)).join(' ');
  return { days, x, y, line, last:values[steps], min, max };
}

const signed = (n,money) => {
  if (!n) return '持平';
  if (Math.abs(n)<.5) return (n>0?'增加':'减少') + '不足 ¥0.01';
  return (n>0 ? '+' : '−') + money(Math.abs(n));
};

function comparison(group,start,ctx,read) {
  const days = dateNum(ctx.today)-dateNum(start);
  if (!days) return '<p class="ov-note">明天起可对比每日变化</p>';
  const delta = read(ctx.today)-read(start);
  const label = group==='past' ? '净支出' : group==='once' ? '消费' : '';
  return `<button class="ov-compare" data-act="changes" aria-haspopup="dialog">
    <span>较${days===1?'昨天':days+' 天前'}${label}</span>
    <strong class="${delta<0?'ov-down':delta>0?'ov-up':''}">${signed(delta,ctx.money)}</strong>
    <span>查看变化 ${ctx.icon('chevron',14)}</span>
  </button>`;
}

function showMovement(selection,group,start,ctx) {
  const {today,cost,money,icon,escape} = ctx;
  const {before,after,delta,changes} = movement(selection,group,start,today,cost);
  const daily = group==='assets' || group==='period';
  const metric = daily ? '日均成本' : group==='past' ? '累计净支出' : '累计消费';
  const rows = changes.map(({item,delta,reason,fees,time})=>{
    const explanation = fees && time ?
      `费用 ${signed(fees,money)} · 摊薄 ${signed(time,money)}` : reason;
    return `<button class="ov-change-row" data-item="${escape(item.id)}">
      <span class="ov-img">${ctx.picture(item,true)}</span>
      <span><b>${escape(item.name)}</b><small>${explanation}</small></span>
      <strong class="${delta<0?'ov-down':'ov-up'}">${signed(delta,money)}</strong>
      ${icon('chevron',14)}
    </button>`;
  }).join('');
  const {root,close} = ctx.modal(metric+'变化',`<div class="ov-details">
    <div class="ov-difference">
      <strong>${signed(delta,money)}${daily && delta?' /天':''}</strong>
      <p>${shortDate(start)} 至 ${shortDate(today)}</p>
      <div>${trendAmount(before,money)} ${icon('arrow-up',15)} ${trendAmount(after,money)}</div>
    </div>
    ${changes.length ? `<p>按影响大小排序 · ${changes.length} ${group==='once'?'笔':'件'}</p>${rows}`
      : '<p>两个日期的每项金额都相同。</p>'}
    <p>${daily ? '按各自当天持有的物品计算。结束持有后不再计入日均成本，出售款计入收支。各项先求和，再四舍五入。'
      : '比较两个日期的累计金额。'}</p>
  </div>`);
  root.onclick = e=>{
    const btn = e.target.closest('[data-item]');
    if (!btn) return;
    close();
    ctx.openDetail(btn.dataset.item);
  };
}

function sparkline(first,ctx,read) {
  const end=ctx.today;
  const monthStart=shift(end,-29);
  const start=first>monthStart ? first : monthStart;
  if (start===end) return '';
  const {days,line,y,last,min,max}=series(start,end,read);
  return `<div class="ov-spark">
    <div class="ov-flex">
      <span>近 ${days+1} 天 <small>· 拖动对比</small></span>
      <output><span>${shortDate(end)}</span> <b>${trendAmount(last,ctx.money)}</b></output>
    </div>
    <div class="ov-graph" data-min="${min}" data-max="${max}" data-from="${start}">
      <svg width="100%" viewBox="0 0 360 96" preserveAspectRatio="none" aria-hidden="true">
        <defs><linearGradient id="ov-spark-fill" x1="0" y1="0" x2="0" y2="1">
          <stop stop-color="currentColor" stop-opacity=".23"/><stop offset="1" stop-color="currentColor" stop-opacity=".01"/>
        </linearGradient></defs>
        <path d="M4 10H356M4 50H356M4 90H356" fill="none" stroke="currentColor" stroke-opacity=".16" stroke-dasharray="3 4" vector-effect="non-scaling-stroke"/>
        <polygon points="4,96 ${line} 356,96" fill="url(#ov-spark-fill)"/>
        <polyline points="${line}" fill="none" stroke="currentColor" vector-effect="non-scaling-stroke" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>
      </svg>
      <i style="left:${356/3.6}%;top:${y(last)/.96}%"></i>
      <input type="range" aria-label="查看近 ${days+1} 天的金额，选择日期与今天对比，移到今天恢复默认" min="0" max="${days}" value="${days}" aria-valuetext="${shortDate(end)} ${trendAmount(last,ctx.money)}">
    </div>
    <div class="ov-flex ov-baseline"><span>${shortDate(start)}</span><span>今天</span></div>
  </div>`;
}

function trendAmount(value, money) {
  return value < 0 ? '净收益 ' + money(-value) : money(value);
}

function trend(group, { start, end }, ctx, read) {
  const tag = group === 'once' ? '累计消费' : group === 'past' ? '累计结算' : '日均成本';
  if (ctx.hidden) return '';
  if (end === start) return `<p class="ov-single">仅有一天数据，切换周期可查看更长趋势。</p>`;
  const {days,line,last,y,min,max} = series(start,end,read);
  return `<div class="ov-trend">
    <div class="ov-flex"><span>${tag}趋势</span>
      <output><span>${shortDate(end)}</span> <b>${trendAmount(last, ctx.money)}</b></output></div>
    <div class="ov-plot" data-from="${start}" data-min="${min}" data-max="${max}">
      <svg width="100%" height="96" viewBox="0 0 360 96" preserveAspectRatio="none" aria-hidden="true">
        <defs><linearGradient id="ov-lavender" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stop-color="currentColor" stop-opacity=".24"/>
          <stop offset="1" stop-color="currentColor" stop-opacity=".015"/>
        </linearGradient></defs>
        <polygon points="4,96 ${line} 356,96" fill="url(#ov-lavender)"/>
        <polyline points="${line}" fill="none" stroke="currentColor" vector-effect="non-scaling-stroke" stroke-width="2.3" stroke-linejoin="round"/>
      </svg>
      <i style="left:${356/3.6}%;top:${y(last)/.96}%"></i>
      <input type="range" aria-label="逐日查看${tag}" min="0" max="${days}" value="${days}" aria-valuetext="${shortDate(end)} ${trendAmount(last, ctx.money)}">
    </div>
    <div class="ov-flex ov-baseline"><span>${shortDate(start)}</span><span>${shortDate(end)}</span></div>
  </div>`;
}

function rankList(rows, rank, expanded, ctx) {
  const { money, hidden, escape, today } = ctx;
  const candidates = rows.filter(({item}) => {
    if (rank === 'sold') return item.status === 'sold';
    if (rank === 'idle') return item.status === 'idle';
    return true;
  });
  const value = row => {
    const { item:it, values:v } = row;
    if (rank === 'added') return dateNum(it.date);
    if (rank === 'sold') return dateNum(it.endDate);
    if (rank === 'idle') return dateNum(today) - dateNum(it.idleDate || it.date) + 1;
    if (rank === 'long') return ctx.days(it, today);
    if (rank === 'low') return -v.daily;
    if (rank === 'high') return v.daily;
    return v[rank];
  };
  if (!candidates.length) {
    const text = { sold:'没有出售记录', idle:'没有闲置物品' }[rank] || '暂无符合条件的记录';
    return `<p class="ov-blank">${text}</p>`;
  }
  candidates.sort((a,b) => value(b) - value(a));
  const lines = candidates.slice(0, expanded ? candidates.length : 5).map((record, index) => {
    const { item:it } = record;
    let result;
    if (rank === 'added' || rank === 'sold') result = shortDate(rank === 'sold' ? it.endDate : it.date);
    else if (rank === 'long' || rank === 'idle') result = value(record) + ' 天';
    else if (rank === 'low' || rank === 'high') {
      const daily = record.values.daily;
      result = hidden ? money(daily) : (daily<0 ? '净收益 ' : '') + money(Math.abs(daily)) + '/天';
    }
    else result = money(value(record));
    return `<button class="ov-rank" data-item="${escape(it.id)}">
      <small>${index + 1}</small><span class="ov-img">${ctx.picture(it,index>=5)}</span>
      <span class="ov-name">${escape(it.name)}<small>${escape(it.sub)} · ${stateText[it.status]}</small></span>
      <strong>${escape(result)}</strong>
    </button>`;
  });
  if (candidates.length > 5) lines.push(`<button class="ov-more" data-act="more" aria-expanded="${expanded}">${expanded ? '收起' : '查看全部 ' + candidates.length + ' 件'}</button>`);
  return lines.join('');
}

function select(name, label, values, selected) {
  return `<select class="ov-select" data-select="${name}" aria-label="${label}">` +
    Object.entries(values).map(([key,text]) =>
      `<option value="${key}" ${key===selected ? 'selected' : ''} ${key==='chosen' ? 'disabled' : ''}>${text}</option>`).join('') + '</select>';
}
function switcher(name, label, values, selected) {
  return `<div class="ov-${name}" role="group" aria-label="${label}">` +
    Object.entries(values).map(([key,text]) =>
      `<button data-act="${name}" data-v="${key}" aria-pressed="${key===selected}">${text}</button>`).join('') + '</div>';
}
const stat = (label, value) => `<div class="ov-stat${String(value).length>12?' ov-wide':''}"><span>${label}</span><strong>${value}</strong></div>`;

export function renderOverview(root, ctx) {
  const { today, escape, icon, money, hidden } = ctx;
  const items = ctx.items.map(it => current(it, today));
  const categories = [...new Set(items.map(it => it.category))];
  const page = document.createElement('div');
  page.className = 'ov';
  root.replaceChildren(page);
  let category = null, scope = 'all', custom = new Set(categories), choosing = false;
  let group = items.length && !items.some(it => kinds(it)==='assets') ? kinds(items[0]) : 'assets';
  let metric = group === 'once' ? 'price' : 'daily';
  let interval = 'month', offset = 0, rank = group === 'once' ? 'added' : 'high', expanded = false;
  if (views.has(ctx.items)) ({scope,custom,group,metric,interval,offset,rank,expanded,category} = views.get(ctx.items));
  const inScope = it => scope === 'all' || (scope === 'custom' ? custom.has(it.category) :
    it.category !== '房产' && (scope !== 'both' || it.category !== '交通工具'));
  function scoped() {
    return items.filter(it => inScope(it) && (group === 'past' ? !held(it) && !it.single : kinds(it) === group));
  }

  function chooser() {
    return `<div class="ov-options">
      <div>${categories.map((cat,i) => `<label><input type="checkbox" value="${i}" ${custom.has(cat)?'checked':''}>${escape(cat)}</label>`).join('')}</div>
      <div><button data-act="check">${custom.size === categories.length ? '清空' : '全选'}</button>
        <button data-act="cancel">取消</button><button data-act="apply">应用筛选</button></div></div>`;
  }
  // Share day calculations across both charts and sorting changes.
  const cached = new Map();
  function draw(focusSelector) {
    const selection = scoped();
    const once = group==='once', past = group==='past', daily = !once && !past;
    const active = daily ? selection.filter(held) : selection;
    const rows = selection.map(item => ({item, values:{
      daily:ctx.cost(item,today), price:item.price, fees:totalFees(item,today), qty:1
    }}));
    const shown = daily ? rows.filter(r => held(r.item)) : rows;
    const purchases = count(active,it => it.price), fees = count(active,it => totalFees(it,today));
    const dailyTotal = count(shown,r => r.values.daily);
    const sales = count(selection, proceeds);
    const headlineAmount = daily ? dailyTotal : purchases + fees - sales;
    const headline = daily ? '当前日均成本' : once ? '累计消费' :
      '最终' + netLabel(headlineAmount, hidden, '净支出', '净收益');
    const ranked = hidden && ['high','low','price','fees'].includes(rank) ? 'added' : rank;
    const read = day => {
      if (!cached.has(day)) cached.set(day,valueOn(selection,group,day,ctx.cost));
      return cached.get(day);
    };
    const measures = { ...(daily ? {daily:'日均成本'}:{}), price:'购入金额', fees:'追加费用', qty:'数量' };
    const ranks = {
      ...(!once ? { high:'日均成本最高', low:'日均成本最低' } : {}),
      price:'购入金额最高', fees:'追加费用最多', ...(!once ? {long:'持有时间最长'}:{}),
      ...(daily ? {idle:'闲置时间最长'}:{}), added:'最近购入', ...(!once ? {sold:'最近出售'}:{})
    };
    if (hidden) {
      for (const key of ['low','high','price','fees']) delete ranks[key];
    }
    const first = selection.reduce((d,it) => it.date < d ? it.date : d, today);
    const firstBalance = past ? selection.reduce((d,it)=>it.endDate < d ? it.endDate : d,today) : first;
    const weekAgo = shift(today,-7);
    const baseline = firstBalance>weekAgo ? firstBalance : weekAgo;
    let period = span(today, first, interval, offset);
    if (period.end < first) period = span(today, first, interval, offset=0);
    const cash = flow(selection,period);
    const privacy = hidden ? '显示金额' : '隐藏金额';
    const visibleScope = scope === 'custom' ? {chosen:'已选 '+custom.size+' 类', ...scopes, custom:'修改自选分类'} : scopes;
    const selectedScope = choosing ? 'custom' : scope==='custom' ? 'chosen' : scope;
    const countLabel = (daily ? '持有 ' : past?'已结束 ':'已记录 ') + active.length + (once ? ' 笔' : ' 件');
    views.set(ctx.items, {scope,custom,group,metric,interval,offset,rank,expanded,category});
    page.innerHTML = `<div class="ov-flex ov-title">
      <h1>总览</h1>
      <button aria-label="${privacy}" title="${privacy}" data-act="privacy">${icon(hidden?'eye-off':'eye',22)}</button>
      ${items.length ? select('scope','分类筛选',visibleScope,selectedScope) : ''}
    </div>
    ${choosing ? chooser() : ''}
    ${items.length ? switcher('group','统计范围',groups,group) : ''}
    ${!items.length ? `<div class="ov-empty">
      <span>${icon('chart',42)}</span><h2>还没有物品</h2>
      <p>记下价格和日期，看看每天花了多少钱。</p>
      <button data-act="add">${icon('plus',18)}添加物品</button>
    </div>` : !selection.length ? `<div class="ov-empty"><h2>暂无${groups[group]}记录</h2>
      ${scope !== 'all' ? '<button data-act="all">清除分类筛选</button>' :
        past ? '<p>已出售、赠送、用完或到期的物品会出现在这里。</p>' : `<button data-act="add">${icon('plus',18)}添加物品</button>`}
    </div>` : `<div class="ov-layout">
      <section class="ov-hero">
        <div class="ov-primary">
          <div class="ov-flex"><h2>${headline}</h2><span>${countLabel}</span></div>
          <div class="ov-amount ${!hidden && Math.abs(headlineAmount)>=1e8?'ov-long':''}">${hidden?money(0):'<i>¥</i>'+money(Math.abs(headlineAmount)).slice(1)}${daily && !hidden ? '<small> /天</small>' : ''}</div>
          ${hidden ? '' : `<div class="ov-target">${comparison(group,baseline,ctx,read)}</div>`}
        </div>
        ${hidden ? '' : sparkline(firstBalance,ctx,read)}
        <div class="ov-pairs">
          ${stat(daily?'持有物品实付':'实付金额',money(purchases))}
          ${stat(daily?'持有物品追加费用':'追加费用',money(fees))}
          ${once ? stat('平均每笔',money(headlineAmount / active.length)) : stat(hidden?'累计出售结算':'累计出售净收入',money(sales))}
          ${daily ? stat('已结束', (selection.length - active.length)+' 件') : ''}
        </div>
      </section>
      <section class="ov-section ov-cats">
        <div class="ov-flex"><h2>${daily?'持有物品占比':'分类占比'}</h2>${hidden ? '<span class="ov-unit">按数量</span>' : select('metric','分类指标',measures,metric)}</div>
        ${categoryChart(shown,hidden?'qty':metric,ctx,category)}
      </section>
      <section class="ov-section ov-cash">
        <div class="ov-flex"><h2>收支与趋势</h2>${switcher('interval','统计周期',intervals,interval)}</div>
        ${interval!=='all' ? `<div class="ov-daterow"><button data-act="prev" aria-label="上个周期" ${period.start<=first?'disabled':''}>${icon('chevron',16)}</button>
          ${offset ? `<button data-act="now" title="回到当前周期">${period.label} ${icon('undo',14)}</button>` : `<span>${period.label}</span>`}<button data-act="next" aria-label="下个周期" ${!offset?'disabled':''}>${icon('chevron',16)}</button></div>` : ''}
        <div class="ov-net ov-flex"><span>${netLabel(cash.out,hidden)}</span><strong>${money(Math.abs(cash.out))}</strong></div>
        <div class="ov-pairs">
          ${stat('新增数量',cash.added+(once?' 笔':' 件'))}${stat('购入金额',money(cash.purchases))}
          ${stat('追加费用',money(cash.fees))}${stat(hidden?'出售结算':'出售净收入',money(cash.sales))}
        </div>
        ${trend(group,period,ctx,read)}
      </section>
      <section class="ov-section ov-ranks">
        <div class="ov-flex"><h2>${once?'消费':'物品'}排行</h2>${select('rank','排序方式',ranks,ranked)}</div>
        ${category ? `<button class="ov-clear" data-act="unrank" aria-label="清除排行分类筛选">${escape(category)} ${icon('close',14)}</button>` : ''}
        ${rankList((ranked==='sold' ? rows : shown).filter(r=>!category || r.item.category===category),ranked,expanded,ctx)}
      </section>
    </div>`}`;
    if (focusSelector) page.querySelector(focusSelector)?.focus({ preventScroll:true });
    if (choosing) page.querySelector('.ov-options input')?.focus({preventScroll:true});
    let reference=baseline;
    const target=page.querySelector('.ov-target');
    bindChart(page.querySelector('.ov-spark input'), read, date=>{
      const next=date===today?baseline:date;
      if(reference===next)return;
      reference=next;
      target.innerHTML=comparison(group,reference,ctx,read);
    });
    bindChart(page.querySelector('.ov-plot input'), read);
    if(target)target.onclick=e=>{
      if(!e.target.closest('[data-act=changes]'))return;
      e.stopPropagation();
      showMovement(selection,group,reference,ctx);
    };
  }
  function bindChart(slider,read,compare) {
    if (!slider) return;
    const plot = slider.parentElement;
    let selected=slider.max;
    function mark(commit=false){
      const date = shift(plot.dataset.from, +slider.value);
      const value = read(date), amount = trendAmount(value,money);
      const output = plot.parentElement.querySelector('output');
      output.querySelector('span').textContent = shortDate(date);
      output.querySelector('b').textContent = amount;
      slider.setAttribute('aria-valuetext', shortDate(date)+' '+amount);
      const min = +plot.dataset.min, max = +plot.dataset.max;
      const point = plot.querySelector('i');
      point.style.left = (4 + 352 * +slider.value / +slider.max)/3.6 + '%';
      plot.style.setProperty('--cursor',point.style.left);
      if(commit && compare){
        selected=slider.value;
        plot.classList.toggle('ov-selected',selected!==slider.max);
        compare(date);
      }
      const y = min===max ? 48 : 90 - (value-min)/(max-min)*80;
      point.style.top = Math.min(100,Math.max(0,y/.96)) + '%';
    };
    slider.oninput = ()=>mark(true);
    if(compare)slider.onpointerup = ()=>mark(true);
    slider.onpointermove = e => {
      if (e.pointerType!=='mouse' || e.buttons) return;
      const rect = slider.getBoundingClientRect();
      slider.value = Math.round(((e.clientX-rect.left)/rect.width*360-4)/352 * slider.max);
      mark();
    };
    slider.onpointerleave = e => {
      if (e.pointerType !== 'mouse'||e.buttons||(!compare&&slider.matches(':focus-visible'))) return;
      slider.value=selected;
      mark();
    };
  }
  function updateChooser() {
    page.querySelector('[data-act="apply"]').disabled = !page.querySelector('.ov-options input:checked');
    page.querySelector('[data-act="check"]').textContent = page.querySelector('.ov-options input:not(:checked)') ? '全选' : '清空';
  }
  page.onchange = e => {
    const key = e.target.dataset.select, v = e.target.value;
    if (key === 'scope') {
      choosing = v === 'custom';
      if (!choosing) { scope = v; category=null; cached.clear(); }
    } else if (key === 'metric') metric = v;
    else if (key === 'rank') { rank = v; expanded = false; }
    else if (e.target.type === 'checkbox') return updateChooser();
    else return;
    draw('[data-select="'+key+'"]');
  };
  page.onclick = e => {
    const b = e.target.closest('button');
    if (!b) return;
    const { item, act, v } = b.dataset;
    if (item) return ctx.openDetail(item);
    if (act === 'add') return ctx.add();
    if (act === 'privacy') return ctx.toggleHidden();
    if (act === 'check') {
      const check = !!page.querySelector('.ov-options input:not(:checked)');
      page.querySelectorAll('.ov-options input').forEach(input => input.checked = check);
      return updateChooser();
    }
    choosing = false;
    if (['all','apply','group'].includes(act)) { cached.clear(); category=null; }
    if (act === 'category' || act === 'unrank') {
      category = b.dataset.cat && b.dataset.cat!==category ? b.dataset.cat : null;
      expanded = false;
      if (category) rank = hidden || metric==='qty' ? 'added' : metric==='daily' ? 'high' : metric;
      draw('[data-select="rank"]');
      page.querySelector('.ov-ranks').scrollIntoView({
        block:'nearest',behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'
      });
      return;
    }
    if (act === 'all') scope = 'all';
    if (act === 'apply') {
      scope = 'custom';
      custom = new Set([...page.querySelectorAll('.ov-options input:checked')].map(el => categories[+el.value]));
    }
    if (act === 'group') {
      group = v;
      rank = v==='once' ? 'added' : 'high';
      metric = ['past','once'].includes(v) ? 'price' : 'daily';
      expanded = false;
      offset = 0;
    }
    if (act === 'interval') { interval = v; offset = 0; }
    if (act === 'now') offset=0;
    if (act === 'prev') offset--;
    if (act === 'next') offset++;
    if (act === 'more') expanded = !expanded;
    draw(['apply','cancel','all'].includes(act) ? '[data-select="scope"]' : '[data-act="'+act+'"]'+ (v ? '[data-v="'+v+'"]' : ''));
  };
  draw();
}
