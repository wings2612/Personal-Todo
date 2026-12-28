// Android deliberately has no GIF catalog. Flatten every selected image to
// a static, metadata-free JPEG before it crosses the persistence bridge.
async function staticAvatar(file) {
  if (file.size > 20 * 1024 * 1024) return notify("头像不能超过 20 MB");
  const url=URL.createObjectURL(file);
  try {
    const img=new Image();
    img.src=url;
    await img.decode();
    const c=document.createElement('canvas');
    const scale=Math.min(1, 1600/Math.max(img.naturalWidth,img.naturalHeight));
    c.width=Math.max(1,Math.round(img.naturalWidth*scale));
    c.height=Math.max(1,Math.round(img.naturalHeight*scale));
    const ctx=c.getContext("2d");
    ctx.fillStyle="#eef3ff";
    ctx.fillRect(0,0,c.width,c.height);
    ctx.drawImage(img,0,0,c.width,c.height);
    const blob=await new Promise(resolve=>c.toBlob(resolve,"image/jpeg",0.9));
    if(!blob) throw Error();
    await editAvatar(new File([blob],"avatar.jpg",{type:"image/jpeg"}));
  } catch {notify("无法读取这张图片，请换一张试试")}
  finally {URL.revokeObjectURL(url)}
}

function showAvatar(){
  for(const img of document.querySelectorAll(".portrait img")){
    img.hidden=!state.customAvatar || !avatarData;
    if(img.hidden)img.removeAttribute("src");
    else {
      if(img.getAttribute("src")!==avatarData)img.src=avatarData;
      Object.assign(img.style,avatarStyle(state.avatarCrop));
    }
  }
}
function avatarSettings(){
  return '<h3>头像</h3><div class="avatar-settings"><button class="portrait" data-upload aria-label="选择头像"><img alt=""></button><div><button data-upload>选择图片</button>'+
    (state.customAvatar?'<button data-crop>裁切</button><button data-gradient>恢复渐变</button>':'')+
    '</div></div><input hidden type="file" id="upload-avatar" accept="image/jpeg,image/png,image/webp"><p>请选 20 MB 以内的图片。仅保存静态头像。</p>';
}
function avatarClick(btn){
  if(btn.hasAttribute("data-upload")) $("#upload-avatar").click();
  if(btn.hasAttribute("data-crop")) editAvatar();
  if(btn.hasAttribute("data-gradient")) save(n=>{delete n.avatarCrop; n.customAvatar=false},undefined,false,null);
}
window.wsBack=()=>{
  if(dialog.open && $("#preview"))return true;
  if(document.body.classList.contains("toggle") && matchMedia("(max-width:760px)").matches){document.body.classList.remove("toggle");return true}
  if(dialog.open){dialog.close();return true}
  if(fixedOpen){fixedOpen=false;render();return true}
  if(page!==0){document.querySelector('[data-page="0"]').click();return true}
  return false;
};
function alertField(day,start){
  const checked=state.alerts?.includes(day+"/"+start);
  return '<label>开始时提醒（可能延迟）<input type="checkbox" name="alert" id="ws-alert" '+(checked?'checked':'')+'></label>';
}
document.addEventListener("change",event=>{
  if(event.target.id==="ws-alert"&&event.target.checked) window.WsAlerts?.requestPermission();
});
function updateAlert(next,d,a,start,f){
  next.alerts=(next.alerts||[]).filter(k=>k!==d+"/"+a);
  if(!f.alert||!f.title.trim())return;
  const time=new Date(d+"T00:00:00");
  time.setMinutes(start);
  if(time<=new Date())throw Error("提醒时间已过，请选择未来时间");
  next.alerts.push(d+"/"+start);
}
// System theme changes are forwarded by the native host even when WebView uses
// a fixed light Activity theme.
function systemMode(){
  return window.WsAlerts?.isDark?.() ? "dark" : "light";
}
window.wsInsets=(left,top,right,bottom)=>{
  const css=document.documentElement.style;
  for(const [key,value] of Object.entries({left,top,right,bottom}))
    css.setProperty("--safe-"+key,value+"px");
};

function configureDay() {
  popup("每天的规划时间", `
    <p>从起床到睡觉。睡觉时间早于起床时间时，按次日计算。</p>
    <label>起床<input required type="time" name="wake" value="08:00"></label>
    <label>睡觉<input required type="time" name="sleep" value="00:30"></label>
    <strong id="preview"></strong>`, async ({wake,sleep}) => {
    const interval = planningHours(wake,sleep);
    if (await save(n => Object.assign(n, interval))) {
      androidWorkspace(state);
      focusDay = current().day;
      render();
    }
  });
  dialog.querySelector("[data-close]").remove();
  dialog.oncancel = e => {
    if (dialog.querySelector("#preview")) e.preventDefault();
  };
  const form = dialog.querySelector("form");
  form.oninput = () => {
    const {wake,sleep} = form.elements;
    $("#preview").textContent = wake.value && sleep.value
      ? wake.value + " – " + (sleep.value <= wake.value ? "次日 " : "") + sleep.value : "";
  };
  form.oninput();
}
