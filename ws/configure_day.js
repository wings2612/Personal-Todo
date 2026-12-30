function hasHours(s) {
  return s.hoursConfigured ?? (s.dayEnd != null || initialHours[0] !== 0);
}

function hoursSettings() {
  return `<button class="fixed-row fixed-entry" data-hours><span><strong>每日作息</strong>
    <small>${hasHours(state) ? range({a:START,b:END}) : "设置起床和睡觉时间"}</small></span><em>›</em></button>`;
}

function resizePlanning(n, bounds) {
  const {dayStart:a,dayEnd:b}=bounds;
  const check = s=>{
    if ((s.title || s.task) && (s.a<a || s.b>b))
      throw Error("新作息会截断「"+s.title+"」，请先调整该安排或扩大时间范围");
  };
  function fit(slots) {
    const result=[];
    let cursor=a;
    for (const s of slots) {
      check(s);
      if (!s.title && !s.task) continue;
      if (cursor<s.a) result.push({a:cursor,b:s.a,title:""});
      result.push({...s});
      cursor=s.b;
    }
    if (cursor<b) result.push({a:cursor,b,title:""});
    return result;
  }
  if (a!==START || b!==END) {
    (n.extraFixed || []).forEach(check);
    n.baseDays=[template("2024-01-01"),template("2024-01-07")].map(fit);
    for (const [d,slots] of Object.entries(n.plans)) n.plans[d]=fit(slots);
    if (n.undo?.slots) n.undo.slots=fit(n.undo.slots);
  }
  Object.assign(n,bounds,{hoursConfigured:true});
}

function configureDay(destination) {
  const configured = hasHours(state);
  popup("每日作息", `
    <p>${destination ? "使用日历前，请先确认作息时间。" : ""}睡觉时间早于起床时间时，按次日计算。时间相同表示 24 小时。</p>
    <label>起床<input required type="time" name="wake" value="${configured ? clock(START) : "08:00"}"></label>
    <label>睡觉<input required type="time" name="sleep" value="${configured ? clock(END) : "00:30"}"></label>
    <strong id="preview"></strong>`, async ({wake,sleep}) => {
    if (await save(n=>resizePlanning(n,planningHours(wake,sleep)))) {
      if (destination==="fixed") newFixed();
      else if (destination) document.querySelector('.nav[data-page="1"]').click();
    }
  });
  const form = dialog.querySelector("form");
  form.oninput = () => {
    const {wake,sleep} = form.elements;
    $("#preview").textContent = wake.value && sleep.value
      ? wake.value + " – " + (sleep.value <= wake.value ? "次日 " : "") + sleep.value : "";
  };
  form.oninput();
}

function requireHours(destination) {
  document.querySelector('.nav[data-page="4"]').click();
  configureDay(destination);
}
