const {chromium}=require('C:/Users/ronak/AppData/Local/npm-cache/_npx/e41f203b7505f1fb/node_modules/playwright');
const fs=require('node:fs');
(async()=>{
 const browser=await chromium.launch({headless:true,args:['--enable-webgl','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
 const page=await browser.newPage({viewport:{width:1440,height:900},deviceScaleFactor:1}); const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.goto('http://localhost:3010',{waitUntil:'networkidle'});await page.waitForTimeout(2500);
 const checks=[];
 for(const [width,height] of [[1440,900],[1366,768],[1920,1080],[1280,720],[1024,768],[1440,600]]){
  await page.setViewportSize({width,height});await page.waitForTimeout(400);await page.screenshot({path:`artifacts/landing/audit-${width}x${height}.png`});
  checks.push(await page.evaluate(()=>({width:innerWidth,height:innerHeight,title:document.title,scrollWidth:document.documentElement.scrollWidth,scrollHeight:document.documentElement.scrollHeight,canvas:document.querySelectorAll('.paper-metal canvas').length,elements:[...document.querySelectorAll('.landing-nav,.how-link,.play-button,.hero-type,.hero-object')].map(n=>({class:n.className,rect:n.getBoundingClientRect().toJSON()}))})));
 }
 await page.setViewportSize({width:1440,height:900}); await page.mouse.move(1400,450);await page.waitForTimeout(900);const right=await page.locator('.liquid-trophy').getAttribute('style');await page.mouse.move(20,450);await page.waitForTimeout(900);const left=await page.locator('.liquid-trophy').getAttribute('style');
 await page.reload({waitUntil:'networkidle'}); const focus=[];for(let i=0;i<3;i++){await page.keyboard.press('Tab');focus.push(await page.evaluate(()=>({tag:document.activeElement.tagName,text:document.activeElement.textContent,href:document.activeElement.getAttribute('href'),outline:getComputedStyle(document.activeElement).outline})));}
 await page.locator('.play-button').click();await page.waitForTimeout(1500); const play={url:page.url(),text:(await page.locator('body').innerText()).slice(0,1500)}; await page.screenshot({path:'artifacts/landing/audit-play-destination.png'});
 await page.emulateMedia({reducedMotion:'reduce'});await page.goto('http://localhost:3010',{waitUntil:'networkidle'});await page.waitForTimeout(500);await page.mouse.move(50,50);await page.waitForTimeout(300);const reduced=await page.locator('.liquid-trophy').getAttribute('style');
 const data={checks,tilt:{right,left},focus,play,reduced,errors};fs.writeFileSync('artifacts/landing/audit-results.json',JSON.stringify(data,null,2));console.log(JSON.stringify(data,null,2));await browser.close();
})().catch(e=>{console.error(e);process.exit(1)});
