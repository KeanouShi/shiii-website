// Run with playwright-core and Chrome installed. Only touches a temporary loopback database.
const {chromium}=require('playwright-core');
const {spawn}=require('child_process');
const {randomBytes}=require('crypto');
const fs=require('fs'), assert=require('assert/strict');
const dir=fs.mkdtempSync(require('path').join(require('os').tmpdir(),'catalog-'));
const url='http://127.0.0.1:5212';
const server=spawn('python3',['-B','server.py'],{cwd:__dirname+'/../huiben',
  env:{...process.env,HUIBEN_ORIGIN:'',HUIBEN_PORT:'5212',HUIBEN_DATA_DIR:dir}});
let browser;
async function check(width){
  const context=await browser.newContext({viewport:{width,height:844},isMobile:width===390,hasTouch:width===390});
  const p=await context.newPage();
  p.setDefaultTimeout(6000);
  const click=name=>p.getByRole('button',{name,exact:true}).click();
  const field=name=>p.locator('[name='+name+']');
  const closed=()=>p.locator('dialog').waitFor({state:'detached'});
  const read=async()=> (await context.request.get(url+'/api/vault')).json();
  const photo=async key=>assert.match(await p.getAttribute('.hf-preview img','src'),new RegExp('/'+key+'\\.(png|svg|webp)$'));
  const username=randomBytes(9).toString('hex'), password=randomBytes(16).toString('hex');
  await p.goto(url);
  await click('立即注册');
  for(const action of ['注册并登录','登录']){
    await field('username').fill(username);
    await field('password').fill(password);
    await click(action);
    await p.locator('[data-nav=add]:visible').first().waitFor();
    if(action==='注册并登录'){await context.clearCookies();await p.reload()}
  }
  await p.locator('[data-nav=add]:visible').first().click();
  await field('itemName').fill('iPad Pro');
  assert.equal(await field('category').inputValue(),'数码电子');
  assert.equal(await field('sub').inputValue(),'平板');
  await photo('tablet');
  await p.click('.hf-picture');
  const search=p.getByRole('searchbox',{name:'搜索图标'});
  await search.fill('完全不存在的图标');
  await p.getByText('没有匹配的图标').waitFor();
  await p.click('[data-reset-search]');
  assert.equal(await search.inputValue(),'');
  assert.equal(await p.locator('[data-art]').count(),59);
  await p.locator('[data-art] img').evaluateAll(icons=>Promise.all(icons.map(icon=>icon.decode())));
  await search.fill('相机');
  await p.click('[data-art=camera]');
  await field('itemName').fill('智能手表');
  assert.equal(await field('sub').inputValue(),'智能手表');
  await photo('camera');
  await field('itemName').fill('iPad Pro');
  await field('date').fill('2024-01-01');
  await field('price').fill('4999');
  await click('保存物品');await closed();
  await p.reload();
  await p.locator('.piece').filter({hasText:'iPad Pro'}).click();
  await click('编辑物品');
  await photo('camera');
  await field('itemName').fill('汽车测试');
  assert.equal(await field('sub').inputValue(),'平板');
  await photo('camera');
  await click('保存修改');await closed();

  await click('添加费用');
  await field('type').selectOption('配件');
  await field('date').fill('2024-02-03');
  await field('amount').fill('46.58');
  await click('保存费用');await closed();
  const saved=await read();
  const item=saved.data.items[0];
  assert.equal(item.name,'汽车测试');
  assert.equal(item.icon,'camera');
  assert.equal(item.expenses.length,1);
  assert.equal(item.expenses[0].amount,4658);
  await click('添加费用');
  const date=field('date');
  await p.click('[data-repeat]');
  assert.equal(await date.inputValue(),await date.getAttribute('max'));
  assert.notEqual(await date.inputValue(),'2024-02-03');
  assert.equal(await field('type').inputValue(),'配件');
  assert.equal(await field('amount').inputValue(),'46.58');
  await field('amount').fill('88');
  await click('关闭');await closed();
  assert.deepEqual(await read(),saved);
  if(width===390)await click('返回');
  await p.locator('[data-nav=add]:visible').first().click();
  await field('itemName').fill('沙发');
  await photo('sofa');
  await field('price').fill('3699');
  await click('保存物品');await closed();
  await click('切换到列表');
  await p.reload();
  await p.waitForSelector('.shelf.compact');
  await click('给汽车测试添加费用');
  await p.click('[data-repeat]');
  await field('amount').fill('88');
  await click('保存费用');await closed();
  const latest=await read();
  assert.equal(latest.data.items.find(i=>i.name==='沙发').expenses.length,0);
  assert.equal(latest.data.items.find(i=>i.id===item.id).expenses.at(-1).amount,8800);
  await click('家居');
  assert.equal(await p.locator('.piece').count(),1);
  await p.click('.piece');
  assert.equal(await p.locator('.caption h2').innerText(),'沙发');
  assert.equal(await p.locator('[data-cmd=next]').count(),0);
  if(width===390)await click('返回');
  await click('全部');
  await click('切换到陈列柜');
  await p.locator('.piece').first().click();
  await click('下一件');
  assert.equal(await p.locator('.caption h2').innerText(),'汽车测试');
  if(width===390){
    const target=await p.locator('.hero-art').boundingBox();
    const cdp=await context.newCDPSession(p);
    const touch=(type,x)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints:x?[{x,y:target.y+target.height/2}]:[]});
    await touch('touchStart',115);
    await touch('touchMove',205);
    await touch('touchEnd');
    await p.locator('.caption h2').filter({hasText:'沙发'}).waitFor();
  }else await click('上一件');
  assert.equal(await p.locator('.caption h2').innerText(),'沙发');
  assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  if(width===390)await click('返回');
  await click('我的');
  await p.click('[data-cmd=updates]');
  await p.getByText('回本了么 · V1.2.0').waitFor();
  await click('知道了');
  await closed();
  await context.close();
  console.log(width,'registration, 59 icons, edit, fees, list, navigation and release notes OK');
}
async function run(){
  await new Promise((resolve,reject)=>{
    server.on('error',reject);
    server.on('exit',()=>reject(Error('Isolated server failed')));
    server.stderr.on('data',data=>{if(data.toString().includes('Uvicorn running'))resolve()});
  });
  browser=await chromium.launch({channel:'chrome',headless:true});
  for(const width of [390,1280])await check(width);
}
run().catch(e=>{console.error(e);process.exitCode=1}).finally(async()=>{
  if(browser)await browser.close();
  const clean=()=>fs.rmSync(dir,{recursive:true,force:true});
  if(server.exitCode!==null||!server.pid)clean();
  else{server.once('exit',clean);server.kill()}
});
