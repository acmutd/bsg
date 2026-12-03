const {chromium}=require('C:/Users/ronak/AppData/Local/npm-cache/_npx/e41f203b7505f1fb/node_modules/playwright');
const fs=require('node:fs');
(async()=>{
 const browser=await chromium.launch({headless:true,args:['--enable-webgl','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
 const page=await browser.newPage({viewport:{width:1440,height:900},deviceScaleFactor:1});
 const errors=[]; page.on('pageerror',e=>errors.push(e.message));
 await page.goto('http://localhost:3010',{waitUntil:'networkidle'}); await page.waitForTimeout(2500);
 const report={};
 for(const [w,h] of [[1440,900],[1366,768],[1920,1080],[1024,768]]){
  await page.setViewportSize({width:w,height:h}); await page.mouse.move(0,0); await page.waitForTimeout(900); await page.screenshot({path:`artifacts/landing/reviewer-bsg-${w}x${h}.png`});
  report[`${w}x${h}`]=await page.evaluate(()=>({overflow:document.documentElement.scrollHeight>innerHeight||document.documentElement.scrollWidth>innerWidth,nav:[...document.querySelectorAll('.landing-nav>*')].map(n=>({text:n.textContent,rect:n.getBoundingClientRect().toJSON(),color:getComputedStyle(n).color})),h1:document.querySelector('h1').getBoundingClientRect().toJSON(),object:document.querySelector('.hero-object').getBoundingClientRect().toJSON(),canvas:document.querySelector('canvas')?.getBoundingClientRect().toJSON()}));
 }
 await page.setViewportSize({width:1440,height:900}); await page.reload({waitUntil:'networkidle'}); await page.keyboard.press('Tab'); report.tab1=await page.evaluate(()=>({text:document.activeElement.textContent,outline:getComputedStyle(document.activeElement).outline}));await page.keyboard.press('Tab');report.tab2=await page.evaluate(()=>({text:document.activeElement.textContent,href:document.activeElement.getAttribute('href'),outline:getComputedStyle(document.activeElement).outline}));await page.keyboard.press('Enter');await page.waitForTimeout(1500);report.play={url:page.url(),body:(await page.locator('body').innerText()).slice(0,500)};report.errors=errors;
 const ref=await browser.newPage({viewport:{width:1440,height:900}});const refErrors=[];ref.on('pageerror',e=>refErrors.push(e.message));try{await ref.goto('https://buttermax.net/',{waitUntil:'domcontentloaded',timeout:30000})}catch(e){report.refNavigation=e.message}await ref.waitForTimeout(10000);await ref.screenshot({path:'artifacts/landing/reviewer-buttermax-1440x900.png'});report.ref={url:ref.url(),title:await ref.title(),text:(await ref.locator('body').innerText()).slice(0,5000),errors:refErrors};
 fs.writeFileSync('artifacts/landing/reviewer-evidence.json',JSON.stringify(report,null,2));console.log(JSON.stringify(report,null,2));await browser.close();
})().catch(e=>{console.error(e);process.exit(1)});
