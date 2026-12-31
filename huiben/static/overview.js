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

function categoryChart(rows, metric, ctx) {
  const map = new Map();
  for (const { item, values } of rows) {
    const key = item.category;
    map.set(key, (map.get(key) || 0) + values[metric]);
  }
  const data = [...map].sort((a,b) => b[1] - a[1]);
  const total = count(data, pair => pair[1]);
  const masked = ctx.hidden && metric !== 'qty';
  if (!data.length) return '<p class="ov-blank">暂无符合条件的记录</p>';
  return data.map(([key, value]) => {
    const ratio = total === 0 ? 0 : value * 100 / total;
    const percent = ratio > 0 && ratio < 0.1 ? '&lt;0.1' : +ratio.toFixed(1);
    return `<div class="ov-line">
      <span>${ctx.escape(key)}${masked ? '' : `<small>${percent}%</small>`}</span>
      <strong>${metric === 'qty' ? value + ' 件' : ctx.money(value)}</strong>
      <svg aria-hidden="true" height="6" width="100%"><rect x="0" width="100%" height="6" rx="3"/>
      <rect x="0" width="${masked ? 0 : ratio}%" height="6" rx="3"/></svg>
    </div>`;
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

function trend(items, group, { start, end }, ctx) {
  const tag = group === 'once' ? '累计消费' : group === 'past' ? '累计结算' : '日均成本';
  if (ctx.hidden || end === start) return '';
  const spanDays = dateNum(end) - dateNum(start);
  const n = Math.min(366, spanDays);
  const data = Array.from({ length:n + 1 }, (_, i) => {
    const date = shift(start, Math.round(i / n * spanDays));
    return { date, value:valueOn(items, group, date, ctx.cost) };
  });
  const vals = data.map(v => v.value);
  const min = Math.min(...vals), max = Math.max(...vals);
  const points = data.map(({ value }, i) => [
    (4 + 352 * i / n).toFixed(2),
    max === min ? 48 : (90 - (value-min) / (max-min) * 80).toFixed(2)
  ]);
  const line = points.map(p => p.join(',')).join(' ');
  return `<div class="ov-trend">
    <div class="ov-flex"><span>${tag}趋势</span>
      <output><span>${shortDate(end)}</span> <b>${ctx.money(vals[n])}</b></output></div>
    <div class="ov-plot">
      <svg width="100%" height="96" viewBox="0 0 360 96" preserveAspectRatio="none" aria-hidden="true">
        <defs><linearGradient id="ov-lavender" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stop-color="currentColor" stop-opacity=".24"/>
          <stop offset="1" stop-color="currentColor" stop-opacity=".015"/>
        </linearGradient></defs>
        <polygon points="4,96 ${line} 356,96" fill="url(#ov-lavender)"/>
        <polyline points="${line}" fill="none" stroke="currentColor" vector-effect="non-scaling-stroke" stroke-width="2.3" stroke-linejoin="round"/>
        <circle cx="356" cy="${points[n][1]}" r="3.7" fill="currentColor" stroke="var(--surface)" stroke-width="1.5"/>
      </svg>
      <input type="range" aria-label="逐日查看${tag}" min="0" max="${spanDays}" value="${spanDays}" aria-valuetext="${shortDate(end)} ${ctx.money(vals[n])}">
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
    else if (rank === 'low' || rank === 'high') result = money(record.values.daily) + (hidden ? '' : '/天');
    else result = money(value(record));
    return `<button class="ov-rank" data-item="${escape(it.id)}">
      <small>${index + 1}</small><span class="ov-img">${ctx.picture(it)}</span>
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
const stat = (label, value) => `<div class="ov-stat"><span>${label}</span><strong>${value}</strong></div>`;

export function renderOverview(root, ctx) {
  const { today, escape, icon, money, hidden } = ctx;
  const items = ctx.items.map(it => current(it, today));
  const categories = [...new Set(items.map(it => it.category))];
  const page = document.createElement('div');
  page.className = 'ov';
  root.replaceChildren(page);
  let scope = 'all', custom = new Set(categories), choosing = false;
  let group = items.length && !items.some(it => kinds(it)==='assets') ? kinds(items[0]) : 'assets';
  let metric = group === 'once' ? 'price' : 'daily';
  let interval = 'month', offset = 0, rank = group === 'once' ? 'added' : 'high', expanded = false;
  if (views.has(ctx.items)) ({scope,custom,group,metric,interval,offset,rank,expanded} = views.get(ctx.items));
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
    const headline = daily ? '当前日均成本' : once ? '累计消费' : '最终净支出';
    const headlineAmount = daily ? dailyTotal : purchases + fees - sales;
    const measures = { ...(daily ? {daily:'日均成本'}:{}), price:'购入金额', fees:'追加费用', qty:'数量' };
    const ranks = {
      ...(!once ? { high:'日均成本最高', low:'日均成本最低' } : {}),
      price:'购入金额最高', fees:'追加费用最多', ...(!once ? {long:'持有时间最长'}:{}),
      ...(daily ? {idle:'闲置时间最长'}:{}), added:'最近购入', ...(!once ? {sold:'最近出售'}:{})
    };
    const first = selection.reduce((d,it) => it.date < d ? it.date : d, today);
    let period = span(today, first, interval, offset);
    if (period.end < first) period = span(today, first, interval, offset=0);
    const cash = flow(selection,period);
    const privacy = hidden ? '显示金额' : '隐藏金额';
    const visibleScope = scope === 'custom' ? {chosen:'已选 '+custom.size+' 类', ...scopes, custom:'修改自选分类'} : scopes;
    const selectedScope = choosing ? 'custom' : scope==='custom' ? 'chosen' : scope;
    const countLabel = (daily ? (group==='period'?'使用中 ':'持有 ') : past?'已结束 ':'已记录 ') + active.length + (once ? ' 笔' : ' 件');
    views.set(ctx.items, {scope,custom,group,metric,interval,offset,rank,expanded});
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
        <div class="ov-amount ${headlineAmount>=1e8 || headlineAmount<=-1e8?'ov-long':''}">${money(headlineAmount)}${daily && !hidden ? '<small> /天</small>' : ''}</div>
        <div class="ov-pairs">
          ${stat(daily?'持有物品购入金额':'购入金额',money(purchases))}
          ${stat(daily?'持有物品追加费用':'追加费用',money(fees))}
          ${once ? stat('平均每笔',money(headlineAmount / active.length)) : stat('累计出售净收入',money(sales))}
          ${daily ? stat('已结束', (selection.length - active.length)+' 件') : ''}
        </div>
      </section>
      <section class="ov-section ov-cats">
        <div class="ov-flex"><h2>${daily?'持有物品占比':'分类占比'}</h2>${select('metric','分类指标',measures,metric)}</div>
        ${categoryChart(shown,metric,ctx)}
      </section>
      <section class="ov-section ov-cash">
        <div class="ov-flex"><h2>收支与趋势</h2>${switcher('interval','统计周期',intervals,interval)}</div>
        ${interval!=='all' ? `<div class="ov-daterow"><button data-act="prev" aria-label="上个周期" ${period.start<=first?'disabled':''}>${icon('chevron',16)}</button>
          <span>${period.label}</span><button data-act="next" aria-label="下个周期" ${!offset?'disabled':''}>${icon('chevron',16)}</button></div>` : ''}
        <div class="ov-net ov-flex"><span>净支出</span><strong>${money(cash.out)}</strong></div>
        <div class="ov-pairs">
          ${stat('新增数量',cash.added+(once?' 笔':' 件'))}${stat('购入金额',money(cash.purchases))}
          ${stat('追加费用',money(cash.fees))}${stat('出售净收入',money(cash.sales))}
        </div>
        ${trend(selection,group,period,ctx)}
      </section>
      <section class="ov-section ov-ranks">
        <div class="ov-flex"><h2>${once?'消费':'物品'}排行</h2>${select('rank','排序方式',ranks,rank)}</div>
        ${rankList(rank==='sold' ? rows : shown,rank,expanded,ctx)}
      </section>
    </div>`}`;
    if (focusSelector) page.querySelector(focusSelector)?.focus({ preventScroll:true });
    if (choosing) page.querySelector('.ov-options input')?.focus({preventScroll:true});
    const slider = page.querySelector('.ov-plot input');
    if (slider) slider.oninput = () => {
      const date = shift(period.start, +slider.value);
      const amount = money(valueOn(selection,group,date,ctx.cost));
      const output = page.querySelector('.ov-trend output');
      output.querySelector('span').textContent = shortDate(date);
      output.querySelector('b').textContent = amount;
      slider.setAttribute('aria-valuetext', shortDate(date)+' '+amount);
      const x = 4 + 352 * +slider.value / +slider.max;
      const line = page.querySelector('.ov-plot polyline');
      const p = line.points, index = +slider.value / +slider.max * (p.numberOfItems - 1);
      const l = p.getItem(Math.floor(index)), r = p.getItem(Math.ceil(index));
      const point = page.querySelector('.ov-plot circle');
      point.setAttribute('cx', x);
      point.setAttribute('cy', l.y + (r.y - l.y) * (index - Math.floor(index)));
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
      if (!choosing) scope = v;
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
    if (act === 'prev') offset--;
    if (act === 'next') offset++;
    if (act === 'more') expanded = !expanded;
    draw(['apply','cancel','all'].includes(act) ? '[data-select="scope"]' : '[data-act="'+act+'"]'+ (v ? '[data-v="'+v+'"]' : ''));
  };
  draw();
}
