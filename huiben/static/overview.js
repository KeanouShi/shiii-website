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
export function valueOn(items, group, day, cost) {
  if (group === 'once') return count(items, it => net(it, day));
  if (group === 'past') return count(items, it => it.endDate <= day ? net(it, day) : 0);
  return count(items, it => {
    if (day < it.date) return 0;
    if (!held(it) && (day > it.endDate || (day === it.endDate && it.status !== 'expired'))) return 0;
    return cost(it, day);
  });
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

function sparkline(first, today, read) {
  const days = Math.min(30,dateNum(today)-dateNum(first)+1);
  if (days < 2) return '';
  const {line,y,last} = series(shift(today,1-days),today,read);
  return `<div class="ov-spark"><svg width="100%" height="45" viewBox="0 0 360 96" preserveAspectRatio="none" aria-hidden="true">
    <defs><linearGradient id="ov-spark-fill" x1="0" y1="0" x2="0" y2="1">
      <stop stop-color="currentColor" stop-opacity=".2"/><stop offset="1" stop-color="currentColor" stop-opacity="0"/>
    </linearGradient></defs>
    <polygon points="4,96 ${line} 356,96" fill="url(#ov-spark-fill)"/>
    <polyline points="${line}" fill="none" stroke="currentColor" vector-effect="non-scaling-stroke" stroke-width="2" stroke-linejoin="round"/>
    </svg><i style="top:${y(last)/.96}%"></i><span>近 ${days} 天</span></div>`;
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
    <div class="ov-plot" data-min="${min}" data-max="${max}">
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
  if (candidates.length > 5) lines.push(`<button class="ov-more" data-act="more">${expanded ? '收起' : '查看全部 ' + candidates.length + ' 件'}</button>`);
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
        <div class="ov-flex"><h2>${headline}</h2><span>${countLabel}</span></div>
        <div class="ov-primary">
          <div class="ov-amount ${!hidden && Math.abs(headlineAmount)>=1e8?'ov-long':''}">${money(Math.abs(headlineAmount))}${daily && !hidden ? '<small> /天</small>' : ''}</div>
          ${hidden ? '' : sparkline(first,today,read)}
        </div>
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
    const slider = page.querySelector('.ov-plot input');
    if (!slider) return;
    slider.oninput = () => {
      const date = shift(period.start, +slider.value);
      const value = read(date), amount = trendAmount(value,money);
      const output = page.querySelector('.ov-trend output');
      output.querySelector('span').textContent = shortDate(date);
      output.querySelector('b').textContent = amount;
      slider.setAttribute('aria-valuetext', shortDate(date)+' '+amount);
      const plot = slider.parentElement;
      const min = +plot.dataset.min, max = +plot.dataset.max;
      const point = plot.querySelector('i');
      point.style.left = (4 + 352 * +slider.value / +slider.max)/3.6 + '%';
      const y = min===max ? 48 : 90 - (value-min)/(max-min)*80;
      point.style.top = Math.min(100,Math.max(0,y/.96)) + '%';
    };
    slider.onpointermove = e => {
      if (e.pointerType!=='mouse' || e.buttons) return;
      const rect = slider.getBoundingClientRect();
      slider.value = Math.round(((e.clientX-rect.left)/rect.width*360-4)/352 * slider.max);
      slider.oninput();
    };
    slider.onpointerleave = e => {
      if (e.pointerType !== 'mouse' || slider.matches(':focus-visible')) return;
      slider.value=slider.max;
      slider.oninput();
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
