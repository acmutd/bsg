const { chromium } = require('C:/Users/ronak/AppData/Local/npm-cache/_npx/e41f203b7505f1fb/node_modules/playwright');
const fs = require('fs');
const path = require('path');
const out = __dirname;
const avatar = (letter, color) => 'data:image/svg+xml;base64,' + Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"><rect width="64" height="64" rx="32" fill="${color}"/><text x="32" y="42" text-anchor="middle" fill="white" font-family="Arial" font-size="29">${letter}</text></svg>`).toString('base64');
const people = [{id:'ronak',name:'Ronak',photo:avatar('R','#507d32')},{id:'maya',name:'Maya',photo:avatar('M','#7160a8')},{id:'alex',name:'Alex',photo:avatar('A','#327f97')}];
const now = Date.now();
const problems = [{id:1,name:'Two Sum',slug:'two-sum',difficulty:'Easy'},{id:2,name:'Group Anagrams',slug:'group-anagrams',difficulty:'Medium'},{id:3,name:'Longest Consecutive Sequence',slug:'longest-consecutive-sequence',difficulty:'Medium'}];
const messages = [
 ['system','The round has started. Good luck!'],
 ['maya','okay who picked two mediums this time'],
 ['ronak','character development'],
 ['alex','my character would like an easier problem'],
 ['system','Maya solved Two Sum!'],
 ['maya','one down. the hash map is carrying'],
 ['ronak','rematch after this?'],
 ['maya',"obviously. i'm defending my title"],
];
(async()=>{
 const browser = await chromium.launch({headless:true});
 const context = await browser.newContext({viewport:{width:640,height:850},deviceScaleFactor:2,colorScheme:'dark',reducedMotion:'reduce'});
 const page = await context.newPage();
 page.on('pageerror',e=>console.log('PAGEERROR',e.message));
 await page.route('**/*',async route=>{
  const u=new URL(route.request().url());
  if(u.hostname==='localhost' && u.port==='3107') return route.continue();
  let data={};
  if(u.pathname==='/health') return route.fulfill({status:503,json:{}});
  if(u.pathname==='/rooms/active') data={id:'demo'};
  else if(u.pathname==='/rooms/demo') data={data:{id:'demo',shortCode:'BSG742',adminId:'ronak',rounds:[{status:'started',duration:30,lastUpdatedTime:new Date(now-11*60000-18000).toISOString()}]}};
  else if(u.pathname.endsWith('/participants')) data={data:people.map(p=>({authID:p.id,handle:p.name,photoURL:p.photo}))};
  else if(u.pathname.endsWith('/round-details')) data={roundId:1,status:'started',roundStartTime:new Date(now-678000).toISOString(),problems,solvedProblems:{maya:[{problemId:1,timestamp:new Date(now-20000).toISOString()}],ronak:[{problemId:1,timestamp:new Date(now-10000).toISOString()}]}};
  else if(u.pathname.endsWith('/leaderboard')) data={leaderboard:people.map((p,i)=>({userAuthID:p.id,handle:p.name,photoURL:p.photo,rank:i+1,score:[320,450,180][i]}))};
  else if(u.pathname.includes('/statistics/')) data={data:{score:320}};
  else if(u.pathname.endsWith('/connect/status')) data={connected:true,username:'Eskan0r'};
  await route.fulfill({status:200,json:data,headers:{'access-control-allow-origin':'http://localhost:3107','access-control-allow-credentials':'true'}});
 });
 await page.routeWebSocket(/\/ws$/,ws=>{
  ws.onMessage(raw=>{
   let request;try{request=JSON.parse(raw)}catch{return}
   if(request['request-type']==='join-room') {
    for(const [who,text] of messages){
     const p=people.find(p=>p.id===who);
     ws.send(JSON.stringify({status:'ok',responseType:p?'chat-message':'system-announcement',message:{userHandle:who,userName:p?.name,userPhoto:p?.photo,data:text,roomID:'demo'}}));
    }
   }
  });
 });
 await page.addInitScript(({people,problems,now})=>{
  const noop=()=>{};const event={addListener:noop,removeListener:noop};
  const NativeSocket=window.WebSocket;
  window.WebSocket=class extends NativeSocket { close(...args){this.onclose=null;super.close(...args)} };
  const data={user:people[0],themePreference:'dark',chatNotificationsEnabled:false,problems:problems.map(p=>p.slug),previousProblemArray:[]};
  const get=(keys,cb)=>{const result=typeof keys==='string'?{[keys]:data[keys]}:Object.fromEntries((keys||Object.keys(data)).map(k=>[k,data[k]]));if(cb)cb(result);return Promise.resolve(result)};
  const tabs=[{id:1,active:true,url:'https://leetcode.com/problems/group-anagrams/'}];
  window.chrome={...window.chrome,storage:{local:{get,set:(v,cb)=>{Object.assign(data,v);cb?.();return Promise.resolve()},remove:()=>Promise.resolve()},onChanged:event},runtime:{onMessage:event,sendMessage:async()=>({success:true,user:people[0]}),getURL:p=>p},tabs:{query:(q,cb)=>{cb?.(tabs);return Promise.resolve(tabs)},onUpdated:event,onActivated:event,sendMessage:()=>Promise.resolve(),update:()=>Promise.resolve(),create:()=>Promise.resolve()},action:{setBadgeText:noop}};
 },{people,problems,now});
 await page.goto('http://localhost:3107/room-page',{waitUntil:'domcontentloaded'});
 await page.waitForTimeout(4000);
 await page.getByText("obviously. i'm defending my title",{exact:true}).waitFor({timeout:30000});
 const font=fs.readFileSync(path.resolve(out,'../../bsg-frontend/apps/extension/.next/static/media/a218039a3287bcfd-s.p.17-1enzs_j91b.woff2')).toString('base64');
 const fontCss=`@font-face{font-family:CapturePoppins;src:url(data:font/woff2;base64,${font}) format('woff2');font-weight:400} body{font-family:CapturePoppins,Poppins,sans-serif!important}`;
 await page.addStyleTag({content:fontCss+' nextjs-portal{display:none!important} textarea{caret-color:transparent!important}'});
 await page.evaluate(()=>document.fonts.ready);
 await page.mouse.move(320,4);
 await page.waitForTimeout(600);
 await page.screenshot({path:path.join(out,'bsg-chat.png'),animations:'disabled'});
 console.log('Captured chat at 1280 x 1700.');
 const authSource=fs.readFileSync(path.resolve(out,'../../server/src/routes/auth.js'),'utf8');
 const auth=authSource.slice(authSource.indexOf('    res.send(`<!DOCTYPE html>')+14).split('`);')[0];
 const authPage=await context.newPage();
 await authPage.setViewportSize({width:1280,height:800});
 await authPage.setContent(auth.replace(/<script>[\s\S]*?<\/script>/g,'').replace(/<link[^>]+>/g,''));
 await authPage.addStyleTag({content:fontCss});
 await authPage.evaluate(()=>document.fonts.ready);
 await authPage.screenshot({path:path.join(out,'bsg-auth.png'),animations:'disabled'});
 await browser.close();
})().catch(e=>{console.error(e);process.exit(1)});
