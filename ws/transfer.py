"""Install local transfer in packaged clients only."""
from pathlib import Path

def with_transfer(schedule, js, css, local, platform):
    root = Path(__file__).parent
    def source(path):
        return (root/path).read_text(encoding='utf-8')

    schedule = schedule.replace('function template(', 'function originalTemplate(')
    schedule += '\n' + source('transfer_schedule.js')
    if platform == 'macos':
        schedule = schedule.replace('const START =', 'let START =').replace('m < 30 ?', 'm < END - 1440 ?')
        schedule = schedule.replace('请在 09:00 至次日 00:30 内选择有效时间', '请在规划范围内选择有效时间')
        js = js.replace('function minutes(v) {', 'function minutes(v, end=false) {').replace(
            'return (h === 0 ? 1440 : h * 60) + m;',
            'const t = h*60+m; return t < START || (end && t === START) ? t+1440 : t;')
        js = js.replace('minutes(f.end)', 'minutes(f.end,true)')
        js = js.replace('00:00 至 00:30 指次日。', '规划范围：" + range({a:START,b:END}) + "')
        js = js.replace('start: 540', 'start: 0')
        js = js.replace('return periods\n    .map', 'return periods.filter(p=>p.start>=START && p.start<END)\n    .map')
        js = js.replace('length: 16', 'length: Math.ceil((END-START)/60)').replace('>00:30</time>', """>' + clock(END) + '</time>""")
        js = js.replace('d === day && m >= START','d === day && m >= START && m < END')
        js = js.replace('function render(keep = false) {', '''function render(keep = false) {
  document.body.style.setProperty("--day-height", (END-START)*1.8+"px");''')
        css += '\n.column,.axis{height:var(--day-height)}'
        js = js.replace('"00:30 – 09:00"', 'clock(END)+" – "+clock(START)').replace('"次日 00:30　睡眠"', 'clock(END)+"　睡眠"')
        js = js.replace('if (start < 780', 'if (!importedDays && start < 780')
        js = js.replace('"<button data-preset>特殊日安排</button><button data-reset>',
                        '(importedDays ? "" : "<button data-preset>特殊日安排</button>") + "<button data-reset>')
        js = js.replace('    if (training) {', '    if (training && !importedDays) {')
        js = js.replace('day = shift(key(new Date()), tomorrow ? 1 : 0)', 'day = shift(now.day, tomorrow ? 1 : 0)')
        local = local.replace('const start=minute(h1,m1),end=minute(h2,m2);', """
  let start=minute(h1,m1),end=minute(h2,m2);
  if(start>=1440 || end>1440) throw Error("请检查小时");
  if(start<START) start+=1440;
  if(end<=START) end+=1440;""")
        js = js.replace('value="11:15"', """value="' + clock(importedDays ? START : 675) + '" """)
        js = js.replace('value="12:00"', """value="' + clock(importedDays ? Math.min(END,START+60) : 720) + '" """)
        local = local.replace('start<540||end>1470','start<START||end>END')
    else:
        # Use the same fixed-slot recognition after loading a desktop template.
        shared = source('../frontend/schedule.js')
        fixed = shared[shared.index('function isFixed('):shared.index('function fixedName(')]
        schedule = schedule[:schedule.index('function isFixed(')] + fixed + schedule[schedule.index('function fixedName('):]
    js = js.replace('    ...data.state,\n    };', '''    ...data.state,
    };
    applyPlanning(state);
    focusDay = current().day;''')
    js = js.replace('    avatarSettings() +', '    hoursSettings() + transferSettings() + avatarSettings() +')
    js = js.replace('  avatarClick(btn);', """  avatarClick(btn);
  if ("hours" in a) return configureDay();
  if (!hasHours(state) && (a.page==="1" || a.slot || "addFixed" in a))
    return requireHours("addFixed" in a ? "fixed" : "calendar");""")
    js = js.replace('  const text = input.value.trim();', """  if (picker.selectedIndex && !hasHours(state)) return requireHours("calendar");
  const text = input.value.trim();""")
    js = js.replace('    state = next;', '''    state = next;
    if (next.scheduleBackup?.revision === revision || (next.dayEnd && (START !== next.dayStart || END !== next.dayEnd))) {
      applyPlanning(state);
      focusDay = current().day;
    }''')
    js += '\n' + source('transfer.js') + '\n' + source('schedule_file.js') + '\n' + source('configure_day.js')
    return schedule, js, css, local
