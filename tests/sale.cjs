// Run with playwright-core and Chrome installed. Only uses a temporary loopback database.
const {chromium}=require('playwright-core');
const {spawn}=require('child_process');
const fs=require('fs'), assert=require('assert/strict');
const dir=fs.mkdtempSync(require('path').join(require('os').tmpdir(),'sale-'));
const url='http://127.0.0.1:5211';
const server=spawn('python3',['-B','server.py'],{cwd:__dirname+'/../huiben',
  env:{...process.env,HUIBEN_ORIGIN:'',HUIBEN_PORT:'5211',HUIBEN_DATA_DIR:dir}});
let browser;
async function run(){
  await new Promise((resolve,reject)=>{
    server.on('exit',()=>reject(Error('Isolated server failed')));
    server.stderr.on('data',data=>{if(data.toString().includes('Uvicorn running'))resolve()});
  });
  browser=await chromium.launch({channel:'chrome',headless:true});
  for(const width of [390,1280]){
    const context=await browser.newContext({viewport:{width,height:844},isMobile:width===390,hasTouch:width===390});
    const p=await context.newPage();
    p.setDefaultTimeout(4000);
    p.on('pageerror',console.error);
    const item={id:'qa',name:'测试表',status:'active',date:'2025-12-01',price:100000,icon:'watch',
      category:'数码电子',sub:'智能手表',method:'自己购买',expenses:[{id:'fee',type:'维修',date:'2025-12-15',amount:10000}]};
    const data={username:'qa'+width,password:require('crypto').randomBytes(16).toString('hex')};
    const headers={Origin:url};
    const api=await require('playwright-core').request.newContext({baseURL:url,extraHTTPHeaders:headers});
    assert.ok((await api.post('/api/register',{data})).ok());
    assert.ok((await api.put('/api/vault',{data:{version:0,data:{items:[item]}}})).ok());
    const read=async()=> (await (await api.get('/api/vault')).json()).data.items[0];
    await p.goto(url);
    const click=name=>p.getByRole('button',{name,exact:true}).click();
    await p.fill('[name=username]',data.username);
    await p.fill('[name=password]',data.password);
    await click('登录');
    await p.locator('.piece').waitFor();
    item.name='同步后的表';
    assert.ok((await api.put('/api/vault',{data:{version:1,data:{items:[item]}}})).ok());
    await p.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));
    await p.locator('.piece').filter({hasText:item.name}).click();
    await click('卖掉了');
    const date=p.locator('[name=date]');
    await click('获取日');
    assert.equal(await date.inputValue(),item.date);
    await click('今天');
    assert.equal(await date.inputValue(),await date.getAttribute('max'));
    await p.fill('[name=sale]','500');
    await date.fill('2025-12-10');
    await click('确认结算');
    await p.getByText(/之后还有 1 笔费用/).first().waitFor();
    assert.deepEqual(await read(),item);
    await date.fill('2025-12-20');
    assert.match(await p.innerText('.hf-settlement'),/30\.00/);
    await click('确认结算');
    await p.locator('dialog').waitFor({state:'detached'});
    await p.reload();
    await p.click('.piece');
    await click('修改结算');
    assert.equal(await date.inputValue(),'2025-12-20');
    assert.match(await p.innerText('.hf-settlement'),/30\.00/);
    assert.deepEqual((await read()).expenses,item.expenses);
    console.log(width,'sale and conflict OK');
    await api.dispose(); await context.close();
  }
}
run().catch(e=>{console.error(e);process.exitCode=1}).finally(async()=>{
  if(browser)await browser.close();
  server.once('exit',()=>fs.rmSync(dir,{recursive:true,force:true}));
  server.kill();
});
