// 金额只以整数分保存。自然日用 UTC 序号相减，避免夏令时跨日误差。
export const todayString = () => {
  const now = new Date();
  return new Date(now.getTime() - now.getTimezoneOffset()*60000).toISOString().slice(0,10);
};
export const dateNum = iso => Date.parse(iso + 'T00:00:00Z') / 86400000;
export const shift = (iso,n) => new Date((dateNum(iso)+n)*86400000).toISOString().slice(0,10);
export const held = it => ['active','idle'].includes(it.status);
export const stateText = {active:'使用中',idle:'闲置中',given:'已赠送',sold:'已出售',used:'已用完',expired:'已到期',scrapped:'已报废',lost:'已遗失'};
export function current(it, today=todayString()) {
  if (held(it) && it.expiry && it.expiry < today) return {...it,status:'expired',endDate:it.expiry,autoExpired:true};
  return it;
}
export function days(it, at=todayString()) {
  if (at < it.date) return 0;
  const last=it.endDate && it.endDate < at ? it.endDate : at;
  return dateNum(last)-dateNum(it.date)+1;
}
export function totalFees(it,at=todayString()) {
  return it.expenses.reduce((sum,e) => sum + (e.date<=at ? e.amount : 0),0);
}
export function net(it,at=todayString()) {
  if (at < it.date) return 0;
  const sold = it.status==='sold' && it.endDate<=at;
  return it.price+totalFees(it,at) - (sold ? it.sale-(it.fee||0) : 0);
}
export function cost(it,at=todayString()) {
  const n = it.category==='会员订阅' && it.expiry && (held(it)||it.status==='expired') ? days(it,it.expiry) : days(it,at);
  return n===0 ? 0 : net(it,at)/n;
}
export function yuan(cents,brief=false) {
  const rounded=Math.round(Math.abs(cents)+1e-8);
  return (cents<0 && rounded ? '−' : '')+'¥'+Math.floor(rounded/100).toLocaleString('zh-CN')+
    (brief && rounded%100===0 ? '' : '.'+String(rounded%100).padStart(2,'0'));
}
export const defaults = {
  '房产':['住宅','公寓','商铺','车位'],
  '交通工具':['汽车','摩托车','电动车','自行车'],
  '数码电子':['手机','电脑','平板','智能手表','耳机','头戴耳机','相机','游戏机','其他数码设备'],
  '家用电器':['电视','冰箱','洗衣机','空调','厨房电器','清洁电器'],
  '家具家居':['床','床垫','沙发','桌椅','柜子','灯具'],
  '服装鞋包':['衣服','鞋子','箱包','行李箱'],
  '珠宝配饰':['腕表','眼镜','首饰','珠宝'],
  '运动户外':['健身器材','露营装备','骑行装备','球类装备','滑雪装备'],
  '兴趣爱好':['乐器','收藏品','模型','手办'],
  '个人养护':['护肤品','化妆品','医美','美发','美甲','健身','其他护理'],
  '会员订阅':['视频会员','音乐会员','软件订阅','AI订阅','其他会员'],
  '其他物品':['其他']
};
export const icons = {
  phone:'手机', laptop:'笔记本电脑', watch:'智能手表',buds:'无线耳机',camera:'相机',headphones:'头戴耳机',car:'汽车',chair:'休闲椅',case:'行李箱',
  house:'房屋',fridge:'冰箱',washer:'洗衣机',bed:'床',tv:'电视',shirt:'衣服',shoe:'运动鞋',bag:'手提包',clock:'腕表',
  bike:'自行车',gym:'健身',guitar:'吉他',tent:'帐篷',serum:'精华液',cream:'面霜',dryer:'吹风机',card:'会员卡',box:'其他',
  tablet:'平板电脑',gamepad:'游戏手柄',monitor:'显示器',keyboard:'键盘',mouse:'鼠标',speaker:'音箱',router:'路由器',printer:'打印机',
  scooter:'电动车',motorcycle:'摩托车',sofa:'沙发',lamp:'台灯',wardrobe:'衣柜',ac:'空调',vacuum:'扫地机器人',cooker:'电饭煲',
  glasses:'眼镜',ring:'戒指',necklace:'项链',lipstick:'口红',perfume:'香水',basketball:'篮球',racket:'网球拍',skis:'滑雪板',
  piano:'电子琴',robot:'机器人',video:'视频会员',music:'音乐会员',ai:'AI 订阅',backpack:'背包',parking:'车位',storefront:'商铺'
};
const mappings = {
  '手机':'phone','电脑':'laptop','平板':'tablet','智能手表':'watch','耳机':'buds','头戴耳机':'headphones','相机':'camera','汽车':'car','自行车':'bike',
  '电视':'tv','冰箱':'fridge','洗衣机':'washer','床':'bed','床垫':'bed','衣服':'shirt','鞋子':'shoe','行李箱':'case','箱包':'bag','腕表':'clock',
  '露营装备':'tent','骑行装备':'bike','乐器':'guitar','护肤品':'serum','美发':'dryer','健身':'gym','健身器材':'gym',
  '车位':'parking','商铺':'storefront','摩托车':'motorcycle','电动车':'scooter','游戏机':'gamepad',
  '空调':'ac','清洁电器':'vacuum','厨房电器':'cooker','沙发':'sofa','灯具':'lamp','柜子':'wardrobe',
  '眼镜':'glasses','首饰':'ring','珠宝':'necklace','化妆品':'lipstick','球类装备':'basketball','滑雪装备':'skis',
  '手办':'robot','模型':'robot','视频会员':'video','音乐会员':'music','AI订阅':'ai',
  '房产':'house','数码电子':'laptop','交通工具':'bike','个人养护':'cream','会员订阅':'card','家具家居':'chair','运动户外':'gym'
};
export const defaultIcon = (cat,sub) => Object.hasOwn(mappings,sub) ? mappings[sub] : Object.hasOwn(mappings,cat)?mappings[cat]:'box';
export function sampleItems(today) {
  // 独立的只读示例，不写入用户数据库。
  return [
    ['iPhone 15 Pro','数码电子','手机','phone',7888,800],
    ['MacBook Pro','数码电子','电脑','laptop',14880,800],
    ['智能手表','数码电子','智能手表','watch',3200,800],
    ['AirPods Pro','数码电子','耳机','buds',1400,500],
    ['微单相机','数码电子','相机','camera',9840,800],
    ['头戴耳机','数码电子','头戴耳机','headphones',1800,500],
    ['汽车','交通工具','汽车','car',126000,1500],
    ['休闲椅','家具家居','桌椅','chair',840,500],
    ['行李箱','服装鞋包','行李箱','case',1260,600]
  ].map(([name,category,sub,icon,amount,age])=>{
    const it={id:crypto.randomUUID(),name,category,sub,icon,price:amount*100,date:shift(today,1-age),method:'自己购买',status:'active',expenses:[],sample:true};
    if(icon==='watch') it.expenses=[{id:crypto.randomUUID(),type:'维修',date:shift(today,-480),amount:40000}];
    if(icon==='car') Object.assign(it,{energy:'纯电',mileage:28200,cities:['上海','杭州','绍兴','苏州'],expenses:[
      {id:crypto.randomUUID(),type:'保险',date:shift(today,-120),amount:325000},
      {id:crypto.randomUUID(),type:'充电',date:shift(today,-8),amount:50000}
    ]});
    return it;
  });
}
