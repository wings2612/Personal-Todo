"""Build an Android UI without the personal desktop schedule or default habits."""
import re


def section(text, start, end, replacement):
    a = text.index(start)
    b = text.index(end, a)
    return text[:a] + replacement + '\n' + text[b:]


def blank_android(schedule, js, local):
    # Do not package private templates, even as unreachable JS.
    schedule = section(schedule, 'const START', 'const pad', 'let START = 0, END = 1440;')
    schedule = schedule.replace('return m < 30 ?', 'return m < START ?')
    schedule = section(schedule, 'const routine =', 'function replace(', '''
function template() { return [{a:START,b:END,title:""}]; }
function androidWorkspace(data) {
  // V1.2 counted 00:00–00:29 toward yesterday. Keep that boundary for
  // existing records and reminders; new installations use calendar days.
  const old = data.dayStart === 30 || (data.dayStart == null && !!data.plans);
  START = old ? 30 : 0;
  END = START + 1440;
  data.dayStart = START;
  if (!old) return;
  function expand(day, slots) {
    if (!slots?.length) return;
    if (slots[0].a > START) slots.unshift({a: START, b: slots[0].a, title:""});
    for (const s of slots) {
      if (!s.title || s.custom || s.task || s.fixedId) continue;
      s.title = fixedName(data.fixedNames,s.title,day);
      s.custom = true;
    }
  }
  for (const [day,slots] of Object.entries(data.plans || {})) expand(day,slots);
  if (data.undo) expand(data.undo.day,data.undo.slots);
}
''')
    schedule = section(schedule, '// The built-in title', 'function fixedName(', '''
const fixedTasks = new Map();
function isFixed(slot) { return !!slot.fixedId && !slot.custom && !slot.task; }
''')
    schedule = schedule.replace('请在 09:00 至次日 00:30 内选择有效时间', '请选择有效时间，结束时间应晚于开始时间')
    js = js.replace('    revision = data.revision;', '''    androidWorkspace(data.state);
    focusDay = current().day;
    periods[0].start = START;
    revision = data.revision;''')
    js = re.sub(r'    habits: \[.*?\],', '    habits: [],', js)
    js = js.replace('start: 540', 'start: 0').replace('start: 780', 'start: 720').replace('start: 1140', 'start: 1080')
    js = js.replace('const next = future[0];', 'const next = future.find(s => s.title);')
    js = js.replace('"睡眠"', '"自由时间"').replace('"00:30 – 09:00"', '""').replace('"次日 00:30　睡眠"', '"暂无安排"')
    js = js.replace('{ length: 16 }','{ length: 24 }').replace('>00:30</time>', """>' + clock(END) + '</time>""")
    js = js.replace('s.title === "跟课" || s.custom', 's.title && (s.fixedId || s.custom || s.task)')
    js = section(js, '        const color =', '        return (', '        const color = !s.title ? "blank" : s.custom ? "custom" : "study";')
    js = js.replace('<button data-preset>特殊日安排</button>', '').replace('  if ("preset" in a) dailyPreset();','')
    js = section(js, 'function dailyPreset()', 'function scheduled(', '')
    js = section(js, 'function minutes(', 'function edit(', '''
function minutes(v, end=false) {
  const [h,m] = v.split(":").map(Number);
  const t = h*60+m;
  return t < START || (end && t === START) ? t+1440 : t;
}
''')
    js = js.replace('minutes(f.end)', 'minutes(f.end,true)')
    js = js.replace('00:00 至 00:30 指次日。','结束选 00:00 表示午夜。')
    js = js.replace('value="11:15"', 'value="09:00"').replace('value="12:00"', 'value="10:00"')
    js = js.replace('今天 14 点到 17 点外出，晚训保留','今天 14 点到 17 点外出')
    js = js.replace('    if (start < 780 && end > 720) throw Error("请保留午饭和休息时间");','')
    js = js.replace('s.custom || s.task || /跟课|课前|课后/.test(s.title)', 's.custom || s.task')
    js = section(js, '    if (training) {', '    if (\n      await save((n) => {\n        n.plans[day]', '')
    js = js.replace('tomorrow, training', 'tomorrow')
    js = js.replace('next.find((s) => s.a === start).custom = true;', 'if (title) next.find((s) => s.a === start).custom = true;')
    local = local.replace('(?:[，,]?(晚训保留|保留晚训|晚上正常训练))?', '').replace('，晚训保留','')
    local = local.replace('m2,title,training]', 'm2,title]').replace(',training:!!training','')
    local = local.replace('start<540||end>1470', 'start<START||end>END')
    local = local.replace('  const gallery=state.gallery;', """  const light=document.documentElement.dataset.mode!=="dark";
  window.WsAlerts?.setBarIcons?.(light && state.theme!=="A",light && state.theme!=="A");
  const gallery=state.gallery;""")
    # A fresh calendar has one uninterrupted blank interval. Offer an hour at
    # the tapped time, without committing a default activity or a full day.
    js = js.replace('function edit(d, a, id)', 'function edit(d, a, id, tapped)')
    js = js.replace('    edit(d, +t);', """    const tapped = btn.classList.contains("block") && e.detail
      ? +t + Math.floor((e.clientY-btn.getBoundingClientRect().top)/1.8)
      : undefined;
    edit(d, +t, undefined, tapped);""")
    js = js.replace('  const task = id || slot.task;', """  const task = id || slot.task;
  const now = current();
  const picked = tapped ?? (d === now.day && a <= now.m && now.m < slot.b ? now.m : a);
  const suggested = slot.title ? a : Math.max(a, Math.min(slot.b-1, Math.floor(picked/15)*15));""")
    js = js.replace('      clock(a) +', '      clock(suggested) +')
    js = js.replace('      clock(slot.b) +', '      clock(slot.title ? slot.b : Math.min(suggested+60,slot.b)) +')
    js = js.replace('    "</button>" +\n    (past.length', """    (active && !active.title ? '<span class="arrange">＋ 添加日程</span>' : "") +
    "</button>" +
    (past.length""")
    if "habits: []" not in js or "androidWorkspace(data.state)" not in js:
        raise ValueError("Android must start with an empty workspace")
    return schedule, js, local
