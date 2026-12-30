// Packaged clients only. No network or localhost fallback.
let avatarData="", wallpaperKey="", wallpaperSerial=0;
function localId(){
  return Array.from(crypto.getRandomValues(new Uint8Array(16)),n=>n.toString(16).padStart(2,'0')).join("");
}
async function storage(message){
  const json=JSON.stringify(message);
  const result=window.webkit?.messageHandlers?.store
    ? await window.webkit.messageHandlers.store.postMessage(json)
    : window.WsStorage.call(json);
  if(result==null) throw Error("本地存储失败，请检查剩余空间");
  return result;
}
function offlineAdjust(input){
  const text=input.replace(/\s/g,"").replace(/[一二两三四五六七八九]/g,c=>"1223456789"["一二两三四五六七八九".indexOf(c)]);
  const match=/^(今天|明天)?(下午|晚上)?(\d{1,2})(?:点|[:：](\d\d))?(?:到|至|-)(\d{1,2})(?:点|[:：](\d\d))?(外出|出门|开会|休息|留空)(?:[，,]?(晚训保留|保留晚训|晚上正常训练))?[。]?$/.exec(text);
  if(!match)throw Error("离线指令示例：明天 14 点到 17 点外出，晚训保留");
  const [,day,period,h1,m1,h2,m2,title,training]=match;
  function minute(h,m=0){
    if(+m>=60)throw Error("分钟应在 00 到 59 之间");
    return (+h+(period&&+h<12?12:0))*60+Number(m);
  }
  const start=minute(h1,m1),end=minute(h2,m2);
  if(start<540||end>1470||start>=end)throw Error("请检查起止时间");
  return {start,end,title:title==="留空"?"":title,tomorrow:day==="明天",training:!!training};
}
async function request(route,body){
  if(route==="/api/todo/adjust")return offlineAdjust(body.text);
  if(route==="/api/todo/wallpaper"){
    const id=localId();
    await storage({put:{["gallery-"+id]:body.image}});
    return {id};
  }
  if(route!=="/api/todo")throw Error("未知的本地操作");
  if(!body){
    const raw=await storage({get:"workspace"});
    const doc=raw?JSON.parse(raw):{revision:0,state:{},background:{background_opacity:65,background_fit:"cover",has_background:false}};
    if(doc.state.avatarCrop)avatarData=await storage({get:"avatar"});
    return doc;
  }
  const put={}, background={...bg,...body.background};
  if("background_image" in background){
    put.wall=background.background_image||"";
    background.has_background=!!put.wall;
    delete background.background_image;
  }
  if(body.avatar!==undefined)put.avatar=body.avatar||"";
  if(body.state.alerts && body.state.scheduleBackup?.revision !== body.revision+1){
    body.state.alerts=body.state.alerts.filter(k=>{
      const [d,a]=k.split("/");
      return d>=current().day&&(body.state.plans[d]||fixedTemplate(body.state,d)).some(s=>s.a===+a&&s.title);
    });
  }
  // Undo is safe only until the next edit. Keep it across a restart.
  if(body.state.poolUndo?.revision !== body.revision+1) delete body.state.poolUndo;
  const doc={revision:body.revision+1,state:body.state,background};
  put.workspace=JSON.stringify(doc);
  await storage({put,keep:body.prune_wallpapers?(body.state.gallery||[]).map(id=>"gallery-"+id):undefined});
  if("avatar" in put)avatarData=put.avatar;
  if("wall" in put)wallpaperKey="";
  return {revision:doc.revision};
}

async function applyWallpaper(){
  const main=$("main");
  main.style.setProperty("--blur",(state.blur||0)+"px");
  document.documentElement.style.setProperty("--blue",state.accent||"#2861b3");
  document.documentElement.dataset.mode=(!state.mode||state.mode==="system")?(typeof systemMode==="function"?systemMode():(matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light")):state.mode;
  const gallery=state.gallery;
  const index=Math.floor(Date.now()/60000/(state.period||30));
  const name=state.theme!=="A"?"default":gallery?.length?"gallery-"+gallery[index%gallery.length]:bg.has_background?"wall":"default";
  if(name.startsWith("gallery-"))main.style.setProperty("--opacity",bg.background_opacity/100);
  if(wallpaperKey===name)return;
  wallpaperKey=name;
  const serial=++wallpaperSerial;
  let image="assets/mountains.svg";
  try{
    if(name!=="default")image=await storage({get:name})||image;
    if(serial===wallpaperSerial)main.style.setProperty("--image",'url("'+image+'")');
  }catch{wallpaperKey="";notify("读取背景失败")}
}
function appearanceSettings(){
  return '<h3>显示</h3><label>模式<select id="display-mode">'+
    Object.entries({system:"跟随系统",light:"浅色",dark:"深色"}).map(([k,v])=>'<option value="'+k+'" '+(state.mode===k?"selected":"")+'>'+v+'</option>').join("")+
    '</select></label><label>主题颜色<input type="color" id="accent" value="'+esc(state.accent||"#2861b3")+'"></label>'+
    '<label>背景模糊<input id="blur" type="range" min="0" max="20" value="'+(state.blur||0)+'"></label>';
}
document.addEventListener("change",e=>{
  const el=e.target;
  if(el.id==="display-mode")save(n=>n.mode=el.value);
  if(el.id==="accent")save(n=>n.accent=el.value);
  if(el.id==="blur")save(n=>n.blur=+el.value);
});
matchMedia("(prefers-color-scheme: dark)").addEventListener("change",()=>{if(state)applyWallpaper()});
