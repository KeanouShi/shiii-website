import { cost, net, days, held, shift, defaults, defaultIcon, icons } from './cost.js';

// Editors all submit one complete item. A failed save leaves the form open.
const METHODS = ['自己购买', '他人赠予', '抽奖获得'];
const ENERGY = ['燃油', '纯电', '混动'];
const END = { sold: '出售', given: '赠送', used: '用完', scrapped: '报废', lost: '遗失', expired: '到期' };
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

function invalid(input, message) {
  throw Object.assign(new Error(message), { input });
}

function dateValue(input, min, max) {
  const date = input.value;
  if (!ISO_DATE.test(date) || date < '0001-01-01' || !Number.isFinite(Date.parse(date)) ||
      new Date(date).toISOString().slice(0, 10) !== date) invalid(input, '请选择有效日期');
  if (min && date < min) invalid(input, '日期不能早于 ' + min);
  if (max && date > max) invalid(input, '日期不能晚于 ' + max);
  return date;
}

function requiredText(input, message) {
  const value = input.value.trim();
  if (!value) invalid(input, message);
  if (input.maxLength > 0 && value.length > input.maxLength) invalid(input, '最多填写 ' + input.maxLength + ' 个字符');
  return value;
}

// Parse currency as integer fen, without rounding the user's input.
function cents(input, optional = false) {
  let text = input.value.trim().normalize('NFKC');
  if (optional && !text) return 0;
  if (!text) invalid(input, '请输入金额');
  if (/^\d{1,3}(,\d{3})+(\.\d{0,2})?$/.test(text)) text = text.replaceAll(',', '');
  if (/^\.\d/.test(text)) text = '0' + text;
  if (!/^\d+(\.\d{0,2})?$/.test(text)) invalid(input, '请填写非负金额，最多保留两位小数');
  const [yuan, fen = ''] = text.split('.');
  const amount = Number(yuan) * 100 + Number(fen.padEnd(2, '0'));
  if (!Number.isSafeInteger(amount) || amount >= 1e12) invalid(input, '金额请小于 100 亿元');
  return amount;
}

function inputAmount(value) {
  return value == null ? '' : String(value / 100);
}

function dateInput(name, title, value, min = '', max = '') {
  return `<label class="field"><span>${title}</span>
    <input type="date" name="${name}" value="${ISO_DATE.test(value) ? value : ''}" min="${ISO_DATE.test(min) ? min : ''}" max="${ISO_DATE.test(max) ? max : ''}">
  </label>`;
}

function amountInput(name, title, value) {
  return `<label class="field"><span>${title}</span>
    <span class="hf-price"><b aria-hidden="true">¥</b><input type="text" name="${name}" inputmode="decimal" enterkeyhint="done"
      placeholder="0.00" autocomplete="off" value="${inputAmount(value)}"></span></label>`;
}

function options(ctx, entries, selected) {
  return entries.map(entry => {
    const [key, title] = Array.isArray(entry) ? entry : [entry, entry];
    return `<option value="${ctx.escape(key)}"${selected === key ? ' selected' : ''}>${ctx.escape(title)}</option>`;
  }).join('');
}

function choices(name, title, labels, selected) {
  return `<div class="hf-group" role="group" aria-label="${title}">
    <span>${title}</span><div class="hf-options">${labels.map(label =>
      `<label><input type="radio" name="${name}" value="${label}" ${label === selected ? 'checked' : ''}><span>${label}</span></label>`
    ).join('')}</div></div>`;
}

function mini(ctx, item) {
  return `<div class="hf-mini">${ctx.picture(item)}<strong>${ctx.escape(item.name)}</strong></div>`;
}

function editor(ctx, title, markup, action, success) {
  const { root, close } = ctx.modal(title, `<form class="hf-form" novalidate>
    ${markup}
    <div class="hf-alert" data-error role="alert" hidden></div>
    <button class="btn primary hf-submit" type="submit">${action}</button>
  </form>`);
  const form = root.querySelector('.hf-form');
  const get = selector => form.querySelector(selector);
  const field = name => form.elements.namedItem(name);
  // Keep the native iOS picker and its accessible value. A fixed-width date
  // avoids truncation from localized picker spacing in narrow columns.
  const dateControl = get('.hf-date-pair input[type=date]');
  if (dateControl && CSS.supports('selector(:has(+ span))') && CSS.supports('-webkit-touch-callout','none')) {
    const display = document.createElement('span');
    display.className = 'hf-date-value';
    display.setAttribute('aria-hidden','true');
    dateControl.after(display);
    const sync = () => { display.textContent = dateControl.value; };
    dateControl.addEventListener('input', sync);
    dateControl.addEventListener('change', sync);
    sync();
  }
  const error = get('[data-error]');
  error.id = 'hf-error-' + ctx.uuid();
  const submit = get('.hf-submit');
  let busy = false;
  function clearError() {
    error.hidden = true;
    const invalid = get('[aria-invalid="true"]');
    invalid?.removeAttribute('aria-invalid');
    invalid?.removeAttribute('aria-errormessage');
  }
  function warn(reason) {
    clearError();
    error.textContent = reason.message || '未能保存，请稍后再试';
    error.hidden = false;
    if (reason.input) {
      const fold = reason.input.closest('details');
      if (fold) fold.open = true;
      // Keep the message next to the invalid field, even on a small screen.
      reason.input.closest('.hf-form > *')?.after(error);
      reason.input.setAttribute('aria-invalid', 'true');
      reason.input.setAttribute('aria-errormessage', error.id);
      reason.input.focus();
    } else submit.before(error);
    error.scrollIntoView({ block: 'nearest' });
  }
  async function commit(build, message = success) {
    if (busy || submit.disabled) return;
    clearError();
    try {
      const item = build();
      busy = true;
      submit.disabled = true;
      submit.textContent = '保存中…';
      form.inert = true;
      await ctx.save(item);
      close();
      ctx.toast(message);
    } catch (e) {
      form.inert = false;
      submit.disabled = false;
      submit.textContent = action;
      busy = false;
      warn(e);
    }
  }
  form.addEventListener('input', clearError);
  function onSave(build) {
    form.addEventListener('submit', event => {
      event.preventDefault();
      commit(build);
    });
  }
  return { form, get, field, warn, submit, onSave, commit };
}

// Decode only in this browser. Re-encoding discards EXIF, including location.
async function thumbnail(file) {
  if (!/^image\/(jpeg|png|webp|heic|heif|avif|gif|bmp)$/i.test(file.type))
    throw new Error('请选择手机照片、JPG、PNG 或 WebP 图片');
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const side = Math.min(img.naturalWidth, img.naturalHeight);
    if (!side) throw new Error();
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = Math.min(420, side);
    const draw = canvas.getContext('2d');
    draw.fillStyle = '#f7f8fc';
    draw.fillRect(0, 0, canvas.width, canvas.height);
    draw.drawImage(img, (img.naturalWidth - side) / 2, (img.naturalHeight - side) / 2,
      side, side, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/jpeg', 0.86);
  } catch {
    throw new Error('图片无法读取，请换用 JPG 或 PNG 照片');
  } finally {
    URL.revokeObjectURL(url);
  }
}

// Shared vocabulary for finding artwork and suggesting a type from a new item's name.
// The first entry is the exact type from defaults. No personal names are sent anywhere.
const aliases = {
  phone:['手机','iPhone'], laptop:['电脑','笔记本','MacBook','台式机'],
  tablet:['平板','iPad','平板电脑'], watch:['智能手表','Apple Watch','手环','手表'],
  buds:['耳机','AirPods','蓝牙耳机'], headphones:['头戴耳机','头戴式耳机','AirPods Max'],
  camera:['相机','单反','微单'], gamepad:['游戏机','手柄','Switch','PS5'],
  monitor:['其他数码设备','显示屏','显示器'], keyboard:['其他数码设备','机械键盘'],
  mouse:['其他数码设备'], speaker:['其他数码设备','音响'], router:['其他数码设备'],
  printer:['其他数码设备'], scooter:['电动车','电瓶车'], motorcycle:['摩托车','摩托'],
  bike:['自行车','单车','公路车'], car:['汽车','轿车','SUV'],
  house:['住宅','房子'], chair:['桌椅','椅子','办公椅','餐桌'],
  wardrobe:['柜子','衣柜'], lamp:['灯具','台灯'], ac:['空调'],
  cooker:['厨房电器','电饭煲','电饭锅'], vacuum:['清洁电器','扫地机','吸尘器'],
  shirt:['衣服','外套','衬衫'], shoe:['鞋子','球鞋','跑鞋'],
  backpack:['箱包','双肩包'], bag:['箱包','包包'], ring:['首饰','钻戒'], necklace:['首饰'],
  gym:['健身器材','哑铃'], guitar:['乐器'], piano:['乐器','钢琴'], robot:['手办'],
  tent:['露营装备'], basketball:['球类装备'], racket:['球类装备','网球拍','羽毛球拍'],
  skis:['滑雪装备'], cream:['护肤品','乳霜'], serum:['护肤品','精华'],
  lipstick:['化妆品','唇膏'], perfume:['化妆品'], dryer:['美发'],
  video:['视频会员'], music:['音乐会员'], ai:['AI订阅','ChatGPT','Claude']
};
const normalize = value => value.normalize('NFKC').toLowerCase().replace(/\s+/g,'');
const catalog = Object.entries(defaults).flatMap(([cat, types]) => types.map(sub => ({
  cat, sub, key:defaultIcon(cat,sub)
})));
const artIndex = Object.entries(icons).map(([key, name]) => {
  const [sub, ...words] = aliases[key] || [];
  const match = catalog.find(row => row.sub === sub) || catalog.find(row => row.key === key);
  const terms = [name, ...words].map(normalize);
  const search = [key, match?.cat, match?.cat === '家用电器' ? '家电' : '', sub,
    ...catalog.filter(r=>r.key===key).map(r=>r.sub), ...terms];
  return { key, name, match, terms, search:normalize(search.join('|')) };
});
const nameRules = [
  ...catalog.map(row => ({...row, term:normalize(row.sub)})),
  ...artIndex.filter(row=>row.match).flatMap(({match,key,terms}) =>
    terms.map(term=>({...match, key, term})))
].filter(row=>row.term.length > 1 && !row.term.startsWith('其他'))
  .sort((a,b)=>b.term.length-a.term.length);

function artChooser(ctx, ui, item, auto, currentCat) {
  const { get, field, submit, warn } = ui;
  const trigger = get('.hf-picture');
  const panel = get('.hf-picker');
  const file = field('photo');
  let image = item?.image || '';
  let icon = item?.icon || auto();
  let shownIcon, shownImage;
  // An existing icon can be a deliberate choice even if it matches the old type.
  let manual = !!item?.icon;
  const grid = get('.hf-art-grid');
  const search = field('iconSearch');
  function filterIcons() {
    const q = normalize(search.value);
    const cat = currentCat();
    const recommended = auto();
    const rank = row => row.key===icon ? 0 : row.key===recommended ? 1 : row.match?.cat===cat ? 2 : 3;
    const list = artIndex.filter(row=>row.search.includes(q)).sort((a,b)=>rank(a)-rank(b));
    get('[data-results]').textContent = q ? (list.length ? '找到 ' + list.length + ' 个图标' : '没有匹配的图标')
      : list.length + ' 个图标 · 同类优先';
    get('[data-reset-search]').hidden = !search.value;
    get('[data-no-icons]').hidden = list.length > 0;
    grid.hidden = !list.length;
    grid.innerHTML = list.map(({key,name}) =>
      `<button type="button" data-art="${ctx.escape(key)}" aria-label="${ctx.escape(name)}" aria-pressed="${!image && icon===key}">
        ${ctx.picture({ icon:key }, true)}<span>${ctx.escape(name)}</span>
      </button>`).join('');
    grid.scrollTop = 0;
  }
  search.oninput = filterIcons;
  search.onkeydown = e => {
    if (e.key === 'Enter' && !e.isComposing) {
      e.preventDefault();
      if (grid.childElementCount === 1) return grid.firstElementChild.click();
      grid.querySelector('button')?.focus();
    }
  };
  function preview() {
    if (!manual) icon = auto();
    if (shownIcon !== icon || shownImage !== image) {
      get('.hf-preview').innerHTML = ctx.picture({ icon, image });
      shownIcon = icon;
      shownImage = image;
    }
    if (!panel.hidden) filterIcons();
  }
  function toggle(open) {
    // The full set of high-resolution icons is only needed if the chooser opens.
    panel.hidden = !open;
    if (open) {
      search.value = '';
      filterIcons();
    }
    trigger.setAttribute('aria-expanded', String(open));
    get('.hf-photo-mark span').textContent = open ? '收起' : '换图';
    if (!open) trigger.focus({ preventScroll: true });
  }
  trigger.onclick = () => toggle(panel.hidden);
  // Escape dismisses the nested picker before the editor handles the next Escape.
  ui.form.closest('dialog').addEventListener('cancel', event => {
    if (!panel.hidden) {
      event.preventDefault();
      event.stopImmediatePropagation();
      toggle(false);
    }
  }, { capture:true });
  panel.addEventListener('click', e => {
    const button = e.target.closest('button');
    if (!button || submit.disabled) return;
    if (button.hasAttribute('data-upload')) return file.click();
    if (button.matches('[data-reset-search],[data-show-all]')) {
      search.value = '';
      filterIcons();
      return search.focus();
    }
    manual = !!button.dataset.art;
    image = '';
    icon = button.dataset.art || auto();
    toggle(false);
    preview();
  });
  file.onchange = async () => {
    const [selected] = file.files;
    file.value = '';
    if (!selected) return;
    submit.disabled = true;
    const upload = get('[data-upload]');
    upload.disabled = true;
    get('[data-upload] span').textContent = '处理中…';
    try {
      image = await thumbnail(selected);
      toggle(false);
      preview();
    } catch (reason) {
      warn(reason);
    } finally {
      submit.disabled = false;
      upload.disabled = false;
      get('[data-upload] span').textContent = '选择照片';
    }
  };
  preview();
  return { preview, data: () => ({ icon, image }) };
}

function commonTypes(items) {
  const counts = new Map();
  for (const {category,sub} of items) {
    if (Object.hasOwn(defaults, category) && defaults[category].includes(sub) && !sub.startsWith('其他')) {
      counts.set(sub, (counts.get(sub) || 0) + 1);
    }
  }
  const frequent = [...counts.keys()].sort((a,b) => counts.get(b)-counts.get(a)).slice(0,3);
  const names = new Set([...frequent, '手机','电脑','智能手表','汽车','护肤品','视频会员','耳机','住宅']);
  return [...names].map(name => catalog.find(row => row.sub === name));
}

export function openItemForm(ctx, item = null) {
  const isNew = !item;
  const shortcuts = isNew ? commonTypes(ctx.items) : [];
  const cats = ctx.cats;
  const categories = Object.keys(cats);
  const main = item?.category || (Object.hasOwn(cats, '数码电子') ? '数码电子' : categories[0]);
  if (main && !categories.includes(main)) categories.push(main);
  const method = item?.method || METHODS[0];
  const ui = editor(ctx, isNew ? '添加物品' : '编辑物品', `
    <div class="hf-identity">
      <button class="hf-picture" type="button" aria-label="更换图标或照片" aria-expanded="false">
        <span class="hf-preview"></span><span class="hf-photo-mark">${ctx.icon('camera',13)}<span>换图</span></span>
      </button>
      <label class="field"><span>物品名称</span>
        <input name="itemName" type="text" maxlength="32" required placeholder="例如，iPad Pro"
          value="${ctx.escape(item?.name || '')}" autocomplete="off">
      </label>
    </div>
    <div class="hf-picker" hidden>
      <input name="photo" type="file" accept="image/*" hidden>
      <div class="hf-art-actions">
        <button type="button" data-upload>${ctx.icon('image',17)}<span>选择照片</span></button>
        <button type="button" data-auto>按分类匹配</button>
      </div>
      <div class="hf-art-search">${ctx.icon('search',17)}
        <input type="search" name="iconSearch" aria-label="搜索图标" placeholder="搜索图标，如耳机、家电" autocomplete="off" enterkeyhint="search">
        <button type="button" data-reset-search hidden aria-label="清空搜索">${ctx.icon('close',17)}</button>
      </div>
      <p class="hf-muted" role="status" data-results></p>
      <div class="hf-no-icons" data-no-icons hidden>
        <span>试试「耳机」或「家电」</span>
        <button type="button" data-show-all>查看全部</button>
      </div>
      <div class="hf-art-grid"></div>
    </div>
    ${isNew ? `<div class="hf-shortcuts hf-item-types" role="group" aria-label="常用物品类型">
      ${shortcuts.map(({key,sub}) => `<button type="button" data-item-type="${ctx.escape(sub)}">
        ${ctx.picture({ icon:key },true)}${ctx.escape(sub)}
      </button>`).join('')}
    </div>` : ''}
    <div class="hf-pair">
      <label class="field"><span>物品分类</span>
        <select name="category">${options(ctx, [...categories, ['', '＋ 自定义分类']], main)}</select>
      </label>
      <label class="field"><span>类型</span><select name="sub"></select></label>
    </div>
    <div class="hf-pair hf-custom" hidden>
      <label class="field" hidden><span>分类名称</span><input name="otherCat" maxlength="12" placeholder="输入新分类"></label>
      <label class="field" hidden><span>类型名称</span><input name="otherSub" maxlength="16" placeholder="输入新类型"></label>
    </div>
    ${choices('method', '获取方式', METHODS, method)}
    <div class="hf-pair hf-date-pair">
      ${dateInput('date', '获取日期', item?.date || ctx.today, '', ctx.today)}
      ${amountInput('price', '实付金额', item?.price)}
    </div>
    <div class="hf-pair hf-car" hidden>
      <label class="field"><span>能源类型</span><select name="energy">
        ${options(ctx, [['','可选'], ...ENERGY], item?.energy)}</select>
      </label>
      <label class="field"><span>累计里程（公里）</span>
        <input name="mileage" inputmode="decimal" placeholder="可选" value="${ctx.escape(String(item?.mileage || ''))}">
      </label>
    </div>
    <div class="hf-period" hidden>
      ${choices('period', '消费方式', ['周期使用','单次消费'], item?.single ? '单次消费' : '周期使用')}
    </div>
    <div class="hf-expiry" hidden>
      ${dateInput('expiry', '到期日期（可选）', item?.expiry || '')}
    </div>
    ${ctx.hidden ? '' : '<output class="hf-estimate" aria-live="polite" aria-atomic="true"><span></span><strong></strong></output>'}
    <details class="hf-details" ${item?.brand || item?.model ? 'open' : ''}>
      <summary>品牌与型号<span>选填 ${ctx.icon('down',16)}</span></summary>
      <div class="hf-pair">
        <label class="field"><span>品牌</span><input name="brand" maxlength="32" value="${ctx.escape(item?.brand || '')}"></label>
        <label class="field"><span>型号</span><input name="model" maxlength="40" value="${ctx.escape(item?.model || '')}"></label>
      </div>
    </details>`, isNew ? '保存物品' : '保存修改', isNew ? '已添加到物品库' : '物品已更新');

  const { field, get } = ui;
  const category = field('category');
  const sub = field('sub');
  const typeButtons = ui.form.querySelectorAll('[data-item-type]');
  const currentCat = () => category.value || field('otherCat').value.trim();
  const currentSub = () => sub.value || field('otherSub').value.trim();

  function fillTypes(selected) {
    const list = Object.hasOwn(cats, category.value) ? [...cats[category.value]] : [];
    if (selected && !list.includes(selected)) list.push(selected);
    sub.innerHTML = options(ctx, [...list, ['', '＋ 自定义类型']], selected);
    sub.disabled = !list.length;
  }
  fillTypes(item?.sub);
  let suggestion;
  let infer = isNew;
  const art = artChooser(ctx, ui, item, () => suggestion?.key || ctx.defaultIcon(currentCat(), currentSub()), currentCat);
  function configure() {
    get('.hf-custom').hidden = !!(category.value && sub.value);
    field('otherCat').closest('label').hidden = !!category.value;
    field('otherSub').closest('label').hidden = !!sub.value;
    get('.hf-car').hidden = currentSub() !== '汽车';
    get('.hf-period').hidden = currentCat() !== '个人养护' || (item?.endDate && !item.single);
    get('.hf-expiry').hidden = currentCat() !== '会员订阅';
    typeButtons.forEach((button,i) => {
      button.setAttribute('aria-pressed', String(shortcuts[i].cat === category.value && shortcuts[i].sub === sub.value));
    });
    art.preview();
  }
  // Only replace a name that a shortcut supplied. Typed names and chosen photos stay put.
  let suppliedName = false;
  function manualType() {
    infer = false;
    suggestion = null;
    if (suppliedName) field('itemName').value = sub.value;
    configure();
  }
  category.onchange = () => { fillTypes(); manualType(); };
  sub.onchange = manualType;
  typeButtons.forEach((button,i) => {
    button.onclick = () => {
      const preset = shortcuts[i];
      category.value = preset.cat;
      fillTypes(preset.sub);
      if (!field('itemName').value.trim()) suppliedName = true;
      sub.dispatchEvent(new Event('change', { bubbles:true }));
      sub.dispatchEvent(new Event('input', { bubbles:true }));
    };
  });
  function suggestType(e) {
    suppliedName = false;
    if (!infer || e.isComposing) return;
    const name = normalize(field('itemName').value);
    const next = nameRules.find(row=>name.includes(row.term));
    if (suggestion === next) return;
    suggestion = next;
    category.value = next?.cat || main;
    fillTypes(next?.sub);
    configure();
  }
  field('itemName').oninput = suggestType;
  field('itemName').addEventListener('compositionend', suggestType);
  field('otherCat').oninput = field('otherSub').oninput = configure;
  field('date').oninput = () => { field('expiry').min = field('date').value; };
  field('date').oninput();
  configure();

  const prices = new Map([[method, field('price').value]]);
  let previous = method;
  for (const radio of field('method')) {
    radio.onchange = () => {
      const next = field('method').value;
      prices.set(previous, field('price').value);
      field('price').value = prices.get(next) ?? (next === METHODS[0] ? '' : '0');
      previous = next;
    };
  }

  // Calculation and save must agree about dates, periods and existing expenses.
  function readCosts() {
    const date = dateValue(field('date'), '', ctx.today);
    const method = field('method').value;
    const price = cents(field('price'), method !== METHODS[0]);
    const expenses = item?.expenses || [];
    if (expenses.some(e => e.date < date)) invalid(field('date'), '获取日期不能晚于已有费用记录');
    if (item?.status === 'idle' && item.idleDate < date) invalid(field('date'), '获取日期不能晚于闲置日期');

    let status = item?.status || 'active';
    let endDate = item?.endDate || '';
    const single = !get('.hf-period').hidden && field('period').value === '单次消费';
    const expiry = !get('.hf-expiry').hidden && (field('expiry').value || field('expiry').validity.badInput)
      ? dateValue(field('expiry'), date) : '';
    if (item?.single || (item?.status === 'expired' && item.expiry === item.endDate)) {
      status = 'active';
      endDate = '';
    }
    if (single) {
      status = 'used';
      endDate = date;
    } else if (expiry && expiry < ctx.today && !endDate) {
      status = 'expired';
      endDate = expiry;
    }
    if (endDate && endDate < date) invalid(field('date'), '获取日期不能晚于结束日期');
    if (endDate && expenses.some(e => e.date > endDate))
      invalid(expiry ? field('expiry') : field('date'), '已有费用日期晚于结束日期，请先修改费用记录');

    return { date, method, price, expenses, status, endDate, expiry, single };
  }

  const estimate = get('.hf-estimate');
  function updateEstimate() {
    let label = '日均成本', value = '—';
    try {
      const draft = { ...item, category:currentCat(), ...readCosts() };
      const daily = cost(draft, ctx.today);
      const fixed = draft.category === '会员订阅' && draft.expiry && (held(draft) || draft.status === 'expired');
      const count = days(draft, fixed ? draft.expiry : ctx.today);
      label = draft.single ? '单次消费 · 不计日均' : (fixed ? '有效期 ' : '持有 ') + count + ' 天';
      value = draft.single ? ctx.money(net(draft, ctx.today))
        : (daily < 0 ? '净收益 ' : '') + ctx.money(Math.abs(daily)) + ' / 天';
    } catch (error) {
      // An incomplete amount or date must not leave the previous price on screen.
      if (!error.input) throw error;
    }
    if (estimate.firstChild.textContent !== label) estimate.firstChild.textContent = label;
    if (estimate.lastChild.textContent !== value) estimate.lastChild.textContent = value;
  }
  if (estimate) {
    ui.form.addEventListener('input', updateEstimate);
    ui.form.addEventListener('change', updateEstimate);
    field('itemName').addEventListener('compositionend', updateEstimate);
    updateEstimate();
  }

  ui.onSave(() => {
    const name = requiredText(field('itemName'), '请填写物品名称');
    const cat = category.value || requiredText(field('otherCat'), '请填写分类名称');
    const subtype = sub.value || requiredText(field('otherSub'), '请填写物品类型');
    if (!category.value && (Object.hasOwn(Object.prototype, cat) || cat === 'prototype')) invalid(field('otherCat'), '请换一个分类名称');
    const costs = readCosts();
    let mileage = 0;
    const car = subtype === '汽车';
    if (car && field('mileage').value.trim()) {
      const value = field('mileage').value.normalize('NFKC').trim();
      if (!/^\d{1,8}(\.\d{1,2})?$/.test(value)) invalid(field('mileage'), '请输入有效公里数，最多两位小数');
      mileage = Number(value);
    }
    return {
      id: ctx.uuid(), cities: [], sale: 0, fee: 0, ...item,
      name, category: cat, sub: subtype, ...costs, ...art.data(),
      brand: field('brand').value.trim(), model: field('model').value.trim(),
      mileage: car ? mileage : item?.mileage || 0, energy: car ? field('energy').value : item?.energy || '',
      autoExpired:false, idleDate: costs.status === 'idle' ? item?.idleDate || costs.date : ''
    };
  });
}

function feeTypes(item) {
  if (item.category === '房产') return ['物业费','契税及交易费用','装修','家具家电','维修','房贷利息','其他'];
  if (item.sub === '汽车') {
    const energy = item.energy === '纯电' ? ['充电'] : item.energy === '燃油' ? ['加油'] : ['加油','充电'];
    return [...energy,'保险','停车','高速通行费','保养','维修','洗车','购置税','改装及配件','其他'];
  }
  if (item.category === '会员订阅') return ['续费','升级','其他'];
  if (item.category === '个人养护') return ['补购','续费','护理','其他'];
  return ['维修','保养','配件','耗材','安装','其他'];
}

export function openExpense(ctx, item, expense = null) {
  const latest = item.endDate || ctx.today;
  const types = feeTypes(item);
  const recent = !expense && item.expenses.reduce((last,e)=>!last || e.date>=last.date ? e : last, null);
  if (expense && !types.includes(expense.type)) types.push(expense.type);
  if (recent && !types.includes(recent.type)) types.push(recent.type);
  const favorites = [...new Set([recent?.type, ...types].filter(Boolean))].slice(0,3);
  const ui = editor(ctx, expense ? '编辑费用' : '添加费用', `
    ${mini(ctx, item)}
    ${recent ? `<button type="button" class="hf-repeat" data-repeat>
      <span>${ctx.icon('undo',16)} 沿用上次</span><strong>${ctx.escape(recent.type)} ${ctx.money(recent.amount)}</strong>
    </button>` : ''}
    ${expense ? amountInput('amount', '支出金额', expense.amount) : `
      <div class="hf-expense-amount">
        ${amountInput('amount', '支出金额')}
        <div class="hf-increments" role="group" aria-label="快捷累加金额">
          ${[10,50,100].map(n => `<button type="button" data-add-yuan="${n}" aria-label="加 ${n} 元">+${n}</button>`).join('')}
        </div>
      </div>`}
    <div class="hf-pair">
      <label class="field"><span>费用类型</span>
        <select name="type">${options(ctx, [...types, ['', '＋ 自定义']], expense?.type)}</select>
      </label>
      ${dateInput('date', '支出日期', expense?.date || latest, item.date, latest)}
    </div>
    ${expense ? '' : `<div class="hf-shortcuts hf-fee-types" role="group" aria-label="常用费用类型">
      ${[...favorites, ''].map(type => `<button type="button" data-fee-type="${ctx.escape(type)}">
        <span>${ctx.escape(type || '自定义')}</span>
      </button>`).join('')}
    </div>`}
    <label class="field" hidden><span>费用名称</span>
      <input name="otherFee" maxlength="16" autocomplete="off" placeholder="输入费用名称">
    </label>
    ${ctx.hidden?'':`<output class="hf-estimate hf-impact" aria-live="polite" aria-atomic="true">
      <span></span><strong></strong></output>`}
    ${item.category === '房产' ? '<p class="hf-muted">已单独录入的家具、家电无需重复记账。</p>' : ''}
    ${expense ? `<button type="button" class="hf-remove">${ctx.icon('trash',16)} 删除费用</button>
      <div class="hf-confirm" hidden>
        <strong>确定删除这笔费用？</strong><p class="hf-muted">删除后会重新计算日均成本。</p>
        <div class="hf-pair"><button type="button" class="btn" data-cancel>取消</button>
          <button type="button" class="btn hf-danger" data-confirm>确定删除</button></div>
      </div>` : ''}
  `, expense ? '保存修改' : '保存费用', '费用已更新');

  const { field, get } = ui;
  const amountInputField = field('amount');
  const feeButtons = ui.form.querySelectorAll('[data-fee-type]');
  function highlightType() {
    feeButtons.forEach(button => {
      button.setAttribute('aria-pressed', String(button.dataset.feeType === field('type').value));
    });
  }
  field('type').onchange = () => {
    highlightType();
    field('otherFee').closest('label').hidden = !!field('type').value;
    if (!field('type').value) field('otherFee').focus();
  };
  highlightType();
  feeButtons.forEach(button => {
    button.onclick = () => {
      field('type').value = button.dataset.feeType;
      field('type').dispatchEvent(new Event('input', { bubbles:true }));
      field('type').dispatchEvent(new Event('change', { bubbles:true }));
    };
  });
  ui.form.querySelectorAll('[data-add-yuan]').forEach(button => {
    // Keep the decimal keyboard up when adjusting an amount in progress.
    button.onpointerdown = e => {
      if (document.activeElement === amountInputField) e.preventDefault();
    };
    button.onclick = () => {
      try {
        const next = cents(amountInputField, true) + Number(button.dataset.addYuan) * 100;
        if (next >= 1e12) invalid(amountInputField, '金额请小于 100 亿元');
        amountInputField.value = inputAmount(next);
        amountInputField.dispatchEvent(new Event('input', {bubbles:true}));
      } catch (reason) {
        ui.warn(reason);
      }
    };
  });
  if (recent) get('[data-repeat]').onclick = () => {
    field('amount').value = inputAmount(recent.amount);
    field('type').value = recent.type;
    field('type').dispatchEvent(new Event('change'));
    field('amount').dispatchEvent(new Event('input', { bubbles:true }));
  };

  if (expense) {
    const confirm = get('.hf-confirm');
    const remove = get('.hf-remove');
    remove.onclick = () => {
      confirm.hidden = false;
      remove.hidden = ui.submit.hidden = true;
      get('[data-cancel]').focus();
    };
    get('[data-cancel]').onclick = () => {
      confirm.hidden = true;
      remove.hidden = ui.submit.hidden = false;
      remove.focus();
    };
    get('[data-confirm]').onclick = () => ui.commit(() => ({
      ...item, expenses:item.expenses.filter(e => e.id !== expense.id)
    }), '费用已删除');
  }

  // The preview and the saved record use the same dates, replacements and rounding.
  function withFee(entry) {
    const expenses = expense
      ? item.expenses.map(e => e.id === expense.id ? entry : e)
      : [...item.expenses, entry];
    return { ...item, expenses };
  }
  const impact = get('.hf-impact');
  if (impact) {
    const describe = record => {
      const sum = record.single ? net(record, ctx.today) : cost(record, ctx.today);
      return (sum < 0 ? '净收益 ' : '') + ctx.money(Math.abs(sum));
    };
    const before = describe(item);
    const showImpact = () => {
      const label = item.single ? '合计' : '日均';
      let after;
      try {
        const amount = cents(amountInputField, true);
        const date = dateValue(field('date'), item.date, latest);
        if (amount) after = describe(withFee({ amount, date }));
      } catch (error) {
        if (!error.input) throw error;
      }
      impact.firstElementChild.textContent = after ? label+' '+before+' →' : '当前'+label;
      impact.lastElementChild.textContent = after || before;
    };
    ui.form.addEventListener('input', showImpact);
    ui.form.addEventListener('change', showImpact);
    showImpact();
  }
  ui.onSave(() => {
    const amount = cents(field('amount'));
    if (!amount) invalid(field('amount'), '费用必须大于 0 元');
    const type = field('type').value || requiredText(field('otherFee'), '请填写费用名称');
    const date = dateValue(field('date'), item.date, latest);
    return withFee({ id:expense?.id || ctx.uuid(), type, date, amount });
  });
}

export function openEnd(ctx, item, selected = null) {
  const terminal = Object.hasOwn(END, selected) ? selected
    : !held(item) ? item.status : ['会员订阅','个人养护'].includes(item.category) ? 'used' : 'sold';
  const minDate = item.date;
  const maxDate = item.expiry && item.expiry < ctx.today ? item.expiry : ctx.today;
  const ui = editor(ctx, held(item) ? '结束持有' : '修改结算', `
    ${mini(ctx,item)}
    <div class="hf-pair hf-date-pair">
      <label class="field"><span>处理方式</span>
        <select name="status">${options(ctx, Object.entries(END).filter(([key]) =>
          key !== 'expired' || item.category === '会员订阅' || terminal === 'expired'), terminal)}</select>
      </label>
      ${dateInput('date', '结束日期', item.endDate || maxDate, minDate, maxDate)}
    </div>
    <div class="hf-quick" role="group" aria-label="快捷日期">
      ${[[minDate,'获取日'],[shift(ctx.today,-1),'昨天'],[ctx.today,'今天']]
        .filter(([d],i,list) => d >= minDate && d <= maxDate && (i || !list.slice(1).some(([day])=>day===d)))
        .map(([d,label]) => `<button type="button" data-day="${ctx.escape(d)}">${label}</button>`).join('')}
    </div>
    <p class="hf-muted">可选日期 ${ctx.escape(minDate)} 至 ${ctx.escape(maxDate)}</p>
    <p class="hf-alert" data-conflict hidden role="alert"></p>
    <div class="hf-pair hf-sale">
      ${amountInput('sale', '出售金额', item.status === 'sold' ? item.sale : null)}
      ${amountInput('fee', '交易费用（可选）', item.fee || null)}
    </div>
    <div class="hf-settlement" aria-live="polite"></div>
    <p class="hf-muted">结算后移入历史物品，持有天数停在结束当天。</p>
  `, '确认结算', '已更新结算记录');

  const { field, get } = ui;
  function build() {
    const status = field('status').value;
    const endDate = dateValue(field('date'), minDate, maxDate);
    const later = item.expenses.filter(e => e.date > endDate);
    if (later.length) {
      const last = later.reduce((a,b) => a.date > b.date ? a : b);
      invalid(field('date'), '所选日期之后还有 ' + later.length + ' 笔费用，最后一笔为 ' +
        last.date + ' 的' + last.type + '。请选该日或之后的日期，或关闭窗口，在收支明细中核对费用。');
    }
    const sold = status === 'sold';
    return {
      ...item, status, endDate, sale:sold ? cents(field('sale')) : 0,
      expiry:status === 'expired' ? endDate : item.expiry || '',
      single:!!item.single && status === 'used' && endDate === item.date,
      fee:sold ? cents(field('fee'), true) : 0, idleDate:'', autoExpired:false
    };
  }
  function refresh() {
    const sold = field('status').value === 'sold';
    get('.hf-sale').hidden = !sold;
    field('date').previousElementSibling.textContent = sold ? '出售日期' : '结束日期';
    const box = get('.hf-settlement');
    const conflict = get('[data-conflict]');
    conflict.hidden = true;
    for (const button of ui.form.querySelectorAll('[data-day]')) {
      button.setAttribute('aria-pressed', String(button.dataset.day === field('date').value));
    }
    try {
      const record = build();
      const total = net(record, ctx.today);
      const daily = cost(record, ctx.today);
      box.innerHTML = `<div><span>持有天数</span><strong>${days(record,ctx.today)} 天</strong></div>
        <div><span>${ctx.hidden ? '结算金额' : total < 0 ? '实际净收入' : '实际净支出'}</span><strong>${ctx.money(Math.abs(total))}</strong></div>
        <div><span>${ctx.hidden ? '日均结算' : daily < 0 ? '日均净收益' : '最终日均成本'}</span><strong>${ctx.money(Math.abs(daily))}</strong></div>`;
      box.hidden = false;
    } catch (reason) {
      if (!reason.input) throw reason;
      box.hidden = true;
      if (reason.input === field('date')) {
        conflict.textContent = reason.message;
        conflict.hidden = false;
      }
    }
  }
  ui.form.addEventListener('input', refresh);
  ui.form.addEventListener('change', refresh);
  for (const button of ui.form.querySelectorAll('[data-day]')) {
    button.onclick = () => {
      field('date').value = button.dataset.day;
      field('date').dispatchEvent(new Event('input', { bubbles:true }));
    };
  }
  refresh();
  ui.onSave(() => {
    get('[data-conflict]').hidden = true;
    return build();
  });
}

export function openCity(ctx, item) {
  const cities = [...(item.cities || [])];
  const ui = editor(ctx, '车辆足迹', `
    ${mini(ctx,item)}
    <label class="field"><span>去过的城市</span>
      <input name="cities" autocomplete="off" placeholder="上海、杭州、苏州">
    </label>
    <p class="hf-muted">多个城市可用顿号或逗号分隔。</p>
    <div class="hf-cities"></div>`, '保存足迹', '车辆足迹已更新');
  const { field, get } = ui;
  const list = get('.hf-cities');
  function refresh() {
    list.innerHTML = cities.map((city,i) =>
      `<button type="button" data-index="${i}" aria-label="移除${ctx.escape(city)}">${ctx.escape(city)} ${ctx.icon('close',14)}</button>`).join('');
    list.hidden = !cities.length;
  }
  list.addEventListener('click', e => {
    const button = e.target.closest('button');
    if (!button) return;
    cities.splice(Number(button.dataset.index), 1);
    refresh();
  });
  refresh();
  ui.onSave(() => {
    const input = field('cities');
    const added = input.value.split(/[、,，;；]+/).map(city => city.trim()).filter(Boolean);
    if (!added.length && !item.cities?.length) invalid(input, '请填写城市名称');
    if (added.some(city => city.length > 32)) invalid(input, '每个城市名称最多 32 个字符');
    return { ...item, cities:[...new Set([...cities, ...added])] };
  });
}
