// V1.3 full UI regression with separate temporary accounts and SQLite.
const {chromium}=require('playwright-core');
const {spawn}=require('child_process');
const {randomBytes}=require('crypto');
const fs=require('fs'), assert=require('node:assert/strict');
const dir=fs.mkdtempSync(require('path').join(require('os').tmpdir(),'huiben-ux-'));
const url='http://127.0.0.1:5214';
const server=spawn('python3',['-B','server.py'],{cwd:__dirname+'/../huiben',
  env:{...process.env,HUIBEN_ORIGIN:'',HUIBEN_PORT:'5214',HUIBEN_DATA_DIR:dir}});
let browser;
async function exercise(width){
  const mobile=width<820;
  const ctx=await browser.newContext({viewport:{width,height:812},isMobile:mobile,hasTouch:mobile,
    reducedMotion:mobile?'reduce':'no-preference'});
  const p=await ctx.newPage(),errors=[];
  p.on('pageerror',e=>errors.push(e.message));
  p.setDefaultTimeout(5500);
  const click=name=>p.getByRole('button',{name,exact:true}).click();
  const field=name=>p.locator('[name='+name+']');
  const fit=async()=>assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  const close=()=>click('关闭');
  await p.goto(url);
  const slider=p.locator('#duration');
  await slider.press('Home');
  assert.equal(await p.innerText('.trial output'),'¥3,600.00');
  const bounds=await p.locator('.blurb').boundingBox(),trial=await p.locator('.trial').boundingBox();
  assert.ok(trial.y>=bounds.y+bounds.height);
  await fit();
  await p.click('#sample');
  await p.click('[data-nav=summary]');
  await p.locator('[data-act=category]').first().click();
  await p.locator('.ov-clear').waitFor();
  await p.click('[data-act=unrank]');
  await p.click('[data-act=interval][data-v=all]');
  await p.locator('.ov-plot input').press('Home');
  await p.click('[data-act=privacy]');
  assert.equal(await p.locator('.ov-plot,.ov-spark').count(),0);
  assert.doesNotMatch(await p.innerText('.ov'),/¥|净收入|净收益/);
  await fit();
  await p.goto(url+'/?login');
  const credentials={username:randomBytes(8).toString('hex'),password:randomBytes(16).toString('hex')};
  const api=ctx.request;
  const get=async()=> (await api.get(url+'/api/vault')).json();
  const put=async vault=>assert.ok((await api.put(url+'/api/vault',{data:vault})).ok());
  const base={category:'数码电子',date:'2024-01-01',status:'active',expenses:[],method:'自己购买',price:120000,sub:'智能手表',icon:'watch'};
  const items=[
    {...base,id:'w',name:'Watch 42'},
    {...base,id:'p',name:'平板',sub:'平板',icon:'tablet',price:999999999999},
    {...base,id:'c',name:'相机',sub:'相机',icon:'camera',status:'sold',endDate:'2024-01-02',sale:122000},
    {...base,id:'a',name:'美甲',category:'个人养护',sub:'美甲',status:'used',single:true,endDate:base.date,price:6000}
  ];
  assert.ok((await api.post(url+'/api/register',{data:credentials})).ok());
  await put({version:0,data:{items}});
  await p.reload();
  await p.waitForSelector('.piece');
  await fit();
  assert.match(await p.innerText('.daily.gain'),/净收益/);
  await p.keyboard.press('/');
  await p.fill('.searchbox input','ｗａｔｃｈ４２');
  assert.equal(await p.locator('.piece').count(),1);
  await p.keyboard.press('Escape');
  await click('筛选与排序');
  await field('category').selectOption('数码电子');
  await field('sort').selectOption('日均从高到低');
  await click('查看 3 件');
  await click('移除数码电子');
  assert.equal(await p.locator('.piece').count(),4);
  assert.equal(await p.locator('.piece strong').last().textContent(),'美甲');
  await click('隐藏金额');
  assert.equal(await p.locator('.daily.gain,.applied,.curve').count(),0);
  await click('显示金额');
  await p.locator('.piece').first().click();
  assert.deepEqual(await p.locator('[data-period]').allTextContents(),['7 天','30 天','90 天','180 天']);
  await click('近7天');
  const plot=p.locator('.curve input');
  assert.equal(await plot.getAttribute('max'),'6');
  await plot.press('Home');
  assert.match(await plot.getAttribute('aria-valuetext'),/¥/);
  await fit();
  await click('添加费用');
  await field('amount').fill('31.25');
  await p.keyboard.press('Escape');
  assert.equal(await field('amount').inputValue(),'31.25');
  // Simulate a different device updating a different item during editing.
  const other=await get();
  other.data.items[1].name='平板二代';
  await put(other);
  await click('保存费用');
  await p.locator('dialog').waitFor({state:'detached'});
  const merged=await get();
  assert.equal(merged.data.items[0].expenses.at(-1).amount,3125);
  assert.equal(merged.data.items[1].name,'平板二代');
  // Changes to the very same item must never be overwritten.
  await click('添加费用');
  await field('amount').fill('66');
  merged.data.items[0].name='已修改';
  await put(merged);
  await click('保存费用');
  await p.locator('[data-error]:visible').waitFor();
  assert.match(await p.innerText('[data-error]'),/其他页面/);
  assert.equal(await field('amount').inputValue(),'66');
  assert.deepEqual((await get()).data,merged.data);
  await close();
  await p.reload();
  await p.locator('[data-nav=add]:visible').first().click();
  await field('itemName').fill('音乐会员');
  await field('price').fill('100');
  await field('date').fill('2024-01-01');
  await field('expiry').fill('2024-01-10');
  assert.match(await p.innerText('.hf-estimate'),/10 天[\s\S]*¥10\.00/);
  await p.click('.hf-picture');
  await field('iconSearch').fill('游戏手柄');
  await field('iconSearch').press('Enter');
  assert.match(await p.getAttribute('.hf-preview img','src'),/gamepad/);
  await fit();
  await close();
  assert.deepEqual(errors,[]);
  await ctx.close();
  console.log(width,'trial, privacy, ranking, filters, chart, multi-tab writes, estimates OK');
}
(async()=>{
  await new Promise((resolve,reject)=>{
    server.on('error',reject);
    server.on('exit',()=>reject(Error('Isolated server stopped')));
    server.stderr.on('data',chunk=>{if(String(chunk).includes('Uvicorn running'))resolve()});
  });
  browser=await chromium.launch({channel:'chrome'});
  for(const width of [320,1280])await exercise(width);
})().catch(e=>{console.error(e);process.exitCode=1}).finally(async()=>{
  if(browser)await browser.close();
  const clean=()=>fs.rmSync(dir,{recursive:true,force:true});
  if(server.exitCode!==null||!server.pid)clean();
  else{server.once('exit',clean);server.kill()}
});
