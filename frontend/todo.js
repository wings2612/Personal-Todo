const MASCOT_INTERVAL_MS = 10 * 60 * 1000;
const MASCOT_GIFS = [
  "/assets/mascot.gif",
  ...[
    "1394782",
    "1400351",
    "1402523",
    "1405503",
    "1411506",
    "1413885",
    "1418445",
    "1426654",
    "1429354",
    "1431515",
    "1434120",
  ].map((suffix) => `/assets/mascots/IMG_179612${suffix}.gif`),
];

const $ = (s) => document.querySelector(s);
const content = $("article"),
  dialog = $("dialog"),
  quick = $("#quick");
const esc = (s) =>
  String(s)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
const dateLabel = (k) =>
  dateOf(k).toLocaleDateString("zh-CN", {
    month: "long",
    day: "numeric",
    weekday: "long",
  });
const range = (s) =>
  clock(s.a) + " – " + (s.b >= 1440 ? "次日 " : "") + clock(s.b);
const days = "一二三四五六日";
let state,
  revision,
  bg,
  page = 0,
  focusDay = current().day,
  mode = 1,
  busy = false,
  noticeTimer,
  stamp;
const displayName = (slot, day) => slotName(state.fixedNames, slot, day);
const plan = (d) => state.plans[d] ?? fixedTemplate(state, d);
function notify(text) {
  const box = $("body > output");
  box.textContent = text;
  box.hidden = false;
  clearTimeout(noticeTimer);
  noticeTimer = setTimeout(() => (box.hidden = true), 4500);
}
async function request(url, body) {
  const res = await fetch(
    url,
    body
      ? {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        }
      : { cache: "no-store" },
  );
  const data = await res.json();
  if (!res.ok) throw Error(data.error || "保存失败");
  return data;
}
async function save(change, background, prune = false, avatar) {
  if (busy) return false;
  busy = true;
  try {
    const next = JSON.parse(JSON.stringify(state));
    change(next);
    const result = await request("/api/todo", {
      state: next,
      revision,
      background,
      prune_wallpapers: prune,
      avatar,
    });
    revision = result.revision;
    state = next;
    if (background) {
      Object.assign(bg, background);
      if ("background_image" in background)
        bg.has_background = !!background.background_image;
      delete bg.background_image;
    }
    dialog.close();
    render(true);
    return true;
  } catch (e) {
    if (dialog.open) $("dialog output").textContent = e.message;
    else notify(e.message);
    return false;
  } finally {
    busy = false;
  }
}
function theme() {
  document.body.classList.toggle("scenic", state.theme === "A");
  const main = $("main");
  main.style.setProperty(
    "--image",
    bg.has_background
      ? "url(/api/background?v=" + revision + ")"
      : "url(/assets/mountains.svg)",
  );
  main.style.setProperty(
    "--opacity",
    bg.has_background ? bg.background_opacity / 100 : 1,
  );
  main.style.setProperty(
    "--fit",
    { contain: "contain", fill: "100% 100%", repeat: "auto" }[
      bg.background_fit
    ] || "cover",
  );
  main.style.setProperty(
    "--tile",
    bg.background_fit === "repeat" ? "repeat" : "no-repeat",
  );
  rotate();
}
function rotate() {
  if (state.gallery?.length) {
    const index = Math.floor(Date.now() / 60000 / (state.period || 30));
    const image = state.gallery[index % state.gallery.length];
    $("main").style.setProperty(
      "--image",
      "url(/api/todo/wallpaper/" + image + ")",
    );
    $("main").style.setProperty("--opacity", bg.background_opacity / 100);
  }
  showAvatar();
}
function render(keep = false) {
  const oldGrid = $(".scroll");
  const previousScroll = oldGrid && {
    scrollTop: oldGrid.scrollTop,
    scrollLeft: oldGrid.scrollLeft,
  };
  const top = content.scrollTop,
    left = content.scrollLeft,
    past = $("details")?.open;
  theme();
  if ($("#undo")) $("#undo").remove();
  if (state.undo)
    quick.insertAdjacentHTML(
      "beforebegin",
      '<button id="undo" data-undo>' +
        state.undo.day +
        " · " +
        esc(state.undo.text) +
        "　撤销调整</button>",
    );
  document
    .querySelectorAll(".nav")
    .forEach((el, i) => el.classList.toggle("active", i === page));
  $("h2").textContent = ["今日", "日历", "任务", "统计", "设置"][page];
  quick.hidden = page > 2;
  $("#toolbar").innerHTML =
    page === 0
      ? dateLabel(current().day)
      : page === 1 || page === 3
        ? '<button data-shift="-1" aria-label="上一期">‹</button><button data-now>今天</button><button data-shift="1" aria-label="下一期">›</button>'
        : "";
  content.innerHTML = [today, calendar, tasks, stats, settings][page]();
  if (page === 4) showAvatar();
  if (keep && past && $("details")) $("details").open = true;
  content.scrollTop = keep ? top : 0;
  content.scrollLeft = keep ? left : 0;
  const scroll = $(".scroll");
  if (scroll) {
    if (keep && previousScroll) {
      scroll.scrollTop = previousScroll.scrollTop;
      scroll.scrollLeft = previousScroll.scrollLeft;
    } else if ($(".column i")) {
      scroll.scrollTop =
        scroll.clientHeight >= scroll.scrollHeight - 30
          ? 0
          : Math.max(0, (current().m - START) * 1.8 - 140);
      const column = $(".column i").parentElement;
      if (column.offsetLeft + column.offsetWidth > scroll.clientWidth)
        scroll.scrollLeft = column.offsetLeft - 100;
    }
  }
  stamp = Math.floor(Date.now() / 60000);
}
const periods = [
  { start: 540, label: "上午" },
  { start: 780, label: "下午" },
  { start: 1140, label: "晚上" },
];
function agenda(slots, day) {
  let previous;
  return slots
    .map((slot) => {
      const period = periods.filter((p) => p.start <= slot.a).pop();
      const divider =
        period !== previous
          ? '<div class="period">' + period.label + "</div>"
          : "";
      previous = period;
      return divider + row(slot, day);
    })
    .join("");
}
function periodLines(axis) {
  return periods
    .map(
      ({ start, label }) =>
        '<div class="period-line" style="top:' +
        (start - START) * 1.8 +
        'px">' +
        (axis ? "<span>" + label + "</span>" : "") +
        "</div>",
    )
    .join("");
}
function row(s, d) {
  return (
    '<button class="row" data-slot="' +
    d +
    " " +
    s.a +
    '"><time>' +
    range(s) +
    "</time>" +
    esc(displayName(s, d) || "自由时间") +
    (!s.title ? "<em>＋ 安排</em>" : "") +
    "</button>"
  );
}
function today() {
  const { day, m } = current(),
    list = plan(day);
  const active = list.find((s) => s.a <= m && s.b > m);
  const future = list.filter((s) => s.a > m),
    past = list.filter((s) => s.b <= m);
  const next = future[0];
  return (
    '<button class="hero" ' +
    (active ? 'data-slot="' + day + " " + active.a + '"' : "disabled") +
    "><b>●　" +
    clock(m) +
    "　正在进行</b><div>" +
    esc(active ? displayName(active, day) || "自由时间" : "睡眠") +
    "<time>" +
    (active ? range(active) : "00:30 – 09:00") +
    "</time></div>下一项　" +
    (next
      ? clock(next.a) + "　" + esc(displayName(next, day) || "自由时间")
      : "次日 00:30　睡眠") +
    "</button>" +
    (past.length
      ? "<details><summary>已过去的安排　" +
        past.length +
        "</summary>" +
        agenda(past, day) +
        "</details>"
      : "") +
    agenda(future, day) +
    state.tasks
      .filter((t) => !t.done && !t.week)
      .map(taskRow)
      .join("")
  );
}
function calendar() {
  const dates = week(focusDay);
  const title =
    mode === 1
      ? dates[0].slice(5).replace("-", "/") +
        " – " +
        dates[6].slice(5).replace("-", "/")
      : mode === 0
        ? dateLabel(focusDay)
        : focusDay.slice(0, 7);
  const bar =
    '<div class="bar"><b>' +
    title +
    "</b><span>" +
    ["日", "周", "月"]
      .map(
        (n, i) =>
          '<button data-mode="' +
          i +
          '" class="' +
          (mode === i ? "active" : "") +
          '">' +
          n +
          "</button>",
      )
      .join("") +
    "</span></div>";
  if (!mode)
    return (
      bar +
      "<button data-preset>特殊日安排</button><button data-reset>恢复当天模板</button>" +
      agenda(plan(focusDay), focusDay)
    );
  if (mode === 2) {
    const first = focusDay.slice(0, 8) + "01";
    return (
      bar +
      '<div class="month">' +
      [...days].map((n) => "<b>" + n + "</b>").join("") +
      Array.from({ length: 42 }, (_, i) => {
        const d = shift(monday(first), i);
        return (
          '<button data-day="' +
          d +
          '" class="' +
          (d === current().day
            ? "active"
            : d.slice(0, 7) !== first.slice(0, 7)
              ? "muted"
              : "") +
          '">' +
          Number(d.slice(-2)) +
          "<small>" +
          esc(
            plan(d)
              .filter((s) => s.title === "跟课" || s.custom)
              .map((s) => displayName(s, d))
              .concat(
                state.tasks
                  .filter((t) => t.due === d && !t.done)
                  .map((t) => t.title),
              )
              .join(" · "),
          ) +
          "</small></button>"
        );
      }).join("") +
      "</div>"
    );
  }
  const goals = state.tasks.filter(
    (t) => t.week === dates[0] && !t.done && !scheduled(t.id),
  );
  return (
    bar +
    '<div class="goals"><button data-goal>＋ 周目标</button>' +
    goals
      .map(
        (t) =>
          '<button draggable="true" data-task="' +
          t.id +
          '">' +
          esc(t.title) +
          "</button>",
      )
      .join("") +
    "</div>" +
    '<div class="scroll"><div class="grid"><div class="head">时间</div>' +
    dates
      .map(
        (d, i) =>
          '<button class="head ' +
          (d === current().day ? "active" : "") +
          '" data-day="' +
          d +
          '">周' +
          days[i] +
          "　" +
          Number(d.slice(-2)) +
          "</button>",
      )
      .join("") +
    '<div class="axis">' +
    periodLines(true) +
    Array.from(
      { length: 16 },
      (_, i) =>
        '<time style="top:' +
        i * 108 +
        'px">' +
        clock(START + 60 * i) +
        "</time>",
    ).join("") +
    '<time style="bottom:0">00:30</time></div>' +
    dates.map(column).join("") +
    "</div></div>"
  );
}
function column(d) {
  const { day, m } = current();
  const line =
    d === day && m >= START
      ? '<i style="top:' + (m - START) * 1.8 + 'px"></i>'
      : "";
  return (
    '<div class="column">' +
    plan(d)
      .map((s) => {
        const name = displayName(s, d);
        const label = range(s) + " " + (name || "点击安排");
        const color = !s.title
          ? "blank"
          : s.custom
            ? "custom"
            : /休息|起床|放松/.test(s.title)
              ? "rest"
              : /游戏|娱乐|浏览/.test(s.title)
                ? "fun"
                : /英语|听写|英文|阅读|跟课/.test(s.title)
                  ? "english"
                  : "study";
        return (
          '<button class="block ' +
          color +
          '" title="' +
          esc(label) +
          '" aria-label="' +
          esc(d + " " + label) +
          '" data-slot="' +
          d +
          " " +
          s.a +
          '" style="top:' +
          (s.a - START) * 1.8 +
          "px;height:" +
          (s.b - s.a) * 1.8 +
          'px">' +
          (s.title
            ? esc(name) +
              (s.b - s.a >= 25
                ? "<small>" + clock(s.a) + "–" + clock(s.b) + "</small>"
                : "")
            : "") +
          "</button>"
        );
      })
      .join("") +
    periodLines(false) +
    line +
    "</div>"
  );
}
function dailyPreset() {
  popup(
    dateLabel(focusDay),
    '<select name="type"><option>下午训练</option><option>晚上训练</option><option>生病休息</option><option>领工资日</option></select><small>所选时段内的排程将被替换。任务仍保留，可撤销。</small>',
    (f) =>
      save((n) => {
        const day = focusDay,
          slots = plan(day);
        if (f.type === "晚上训练" && !dateOf(day).getDay())
          throw Error("周日晚上需留给跟课");
        let next = slots;
        if (f.type === "领工资日")
          next = replace(slots, START, END, "领工资、线下事务及休息");
        if (f.type === "生病休息")
          next = slots.map((s) =>
            s.title.includes("训练") ? { a: s.a, b: s.b, title: "休息" } : s,
          );
        if (f.type === "下午训练")
          next = replace(slots, 960, 1080, "训练和洗澡");
        if (f.type === "晚上训练") {
          next = replace(slots, 1170, 1290, "训练和洗澡");
          next = replace(next, 1290, 1350, "游戏时段 Ⅱ");
        }
        n.plans[day] = next;
        n.undo = { day, slots, text: f.type };
      }),
  );
}
function scheduled(id) {
  return Object.values(state.plans).some((slots) =>
    slots.some((s) => s.task === id),
  );
}
function popup(title, fields, submit) {
  dialog.innerHTML =
    "<form><h3>" +
    title +
    "</h3>" +
    fields +
    '<output></output><div class="actions"><button type="button" data-close>取消</button><button class="primary">保存</button></div></form>';
  dialog.showModal();
  $("dialog form").onsubmit = (e) => {
    e.preventDefault();
    submit(Object.fromEntries(new FormData(e.target)));
  };
}
function minutes(v) {
  const [h, m] = v.split(":").map(Number);
  return (h === 0 ? 1440 : h * 60) + m;
}
function edit(d, a, id) {
  const slots = plan(d),
    slot = slots.find((s) => s.a === a);
  const choices = state.tasks.filter(
    (t) =>
      !t.done &&
      (!t.week || t.week === monday(d)) &&
      (!scheduled(t.id) || t.id === slot.task),
  );
  const task = id || slot.task;
  popup(
    dateLabel(d),
    '<input name="title" maxlength="100" autofocus placeholder="填写安排，留空可清除" value="' +
      esc(
        state.tasks.find((t) => t.id === task)?.title || displayName(slot, d),
      ) +
      '">' +
      (choices.length
        ? '<select name="task"><option value="">自定义安排</option>' +
          choices
            .map(
              (t) =>
                '<option value="' +
                t.id +
                '" ' +
                (t.id === task ? "selected" : "") +
                ">" +
                esc(t.title) +
                "</option>",
            )
            .join("") +
          "</select>"
        : "") +
      '<label>开始<input name="start" type="time" required value="' +
      clock(a) +
      '"></label><label>结束<input name="end" type="time" required value="' +
      clock(slot.b) +
      '"></label>' +
      "<small>仅修改当天。00:00 至 00:30 指次日。</small>" +
      (isFixed(slot, d)
        ? '<button type="button" data-fixed="' +
          esc(slot.fixedId || slot.title) +
          '">固定任务设置</button>'
        : "") +
      (slot.title
        ? '<button type="button" data-clear>清空此时段</button>'
        : ""),
    (f) =>
      save((n) => {
        const start = minutes(f.start),
          end = minutes(f.end);
        if (
          slots.some((s) => s !== slot && s.title && s.a < end && s.b > start)
        )
          throw Error("与已有安排重叠，请先调整相邻时段");
        if (
          start === a &&
          end === slot.b &&
          !f.task &&
          isFixed(slot, d) &&
          f.title.trim() === displayName(slot, d)
        )
          return;
        const cleared = f.title.trim()
          ? restoreRange(n, d, slots, a, slot.b)
          : clearSlot(n, d, slots, slot);
        n.plans[d] = f.title.trim()
          ? replace(cleared, start, end, f.title.trim(), f.task || undefined)
          : cleared;
        const changed = n.plans[d].find((s) => s.a === start && s.title);
        if (changed && f.title.trim()) changed.custom = true;
        delete n.undo;
      }),
  );
  const select = $("dialog select"),
    input = $("dialog input");
  if (select) {
    select.onchange = () =>
      (input.value = choices.find((t) => t.id === select.value)?.title || "");
    input.oninput = () => (select.value = "");
  }
  if ($("[data-clear]"))
    $("[data-clear]").onclick = () =>
      save((n) => {
        n.plans[d] = clearSlot(n, d, slots, slot);
        delete n.undo;
      });
}
function taskRow(t) {
  return (
    '<div class="row"><button aria-label="切换完成" class="check" data-check="' +
    t.id +
    '">' +
    (t.done ? "✓" : "") +
    '</button><button class="' +
    (t.done ? "muted" : "") +
    '" data-task="' +
    t.id +
    '">' +
    esc(t.title) +
    "</button><em>" +
    esc(
      [t.category, t.due, t.week ? t.week + " 周" : ""]
        .filter(Boolean)
        .join(" · "),
    ) +
    "</em></div>"
  );
}
function tasks() {
  return (
    '<div class="bar"><b>我的任务</b><button data-goal>＋ 本周目标</button></div>' +
    (state.tasks.map(taskRow).join("") || "<p>在下方输入第一项任务</p>")
  );
}
function taskEdit(t) {
  popup(
    t.week ? "周目标 · " + t.week : "任务",
    '<input name="title" required maxlength="200" placeholder="名称" value="' +
      esc(t.title) +
      '"><input name="category" maxlength="30" value="' +
      esc(t.category || "") +
      '" placeholder="分类（可选）"><label>截止日<input name="due" type="date" value="' +
      esc(t.due || "") +
      '"></label><textarea name="note" placeholder="随记（可选）">' +
      esc(t.note || "") +
      "</textarea>" +
      (t.id ? '<button type="button" data-delete>删除任务</button>' : ""),
    (f) =>
      save((n) => {
        if (!f.title.trim()) throw Error("请输入名称");
        if (t.id) {
          delete n.undo;
          Object.assign(
            n.tasks.find((x) => x.id === t.id),
            f,
          );
          Object.values(n.plans)
            .flat()
            .filter((s) => s.task === t.id)
            .forEach((s) => (s.title = f.title));
        } else n.tasks.push({ ...t, ...f, id: crypto.randomUUID() });
      }),
  );
  if ($("[data-delete]"))
    $("[data-delete]").onclick = () =>
      save((n) => {
        n.tasks = n.tasks.filter((x) => x.id !== t.id);
        for (const [day, slots] of Object.entries(n.plans))
          for (const s of slots)
            if (s.task === t.id)
              n.plans[day] = clearSlot(n, day, n.plans[day], s);
        delete n.undo;
      });
}
function stats() {
  const dates = week(focusDay);
  return (
    '<div class="bar"><b>' +
    dates[0] +
    ' 起</b><button data-habit>＋ 习惯</button></div><div class="table"><div>习惯</div>' +
    dates.map((d) => "<b>" + d.slice(-2) + "</b>").join("") +
    state.habits
      .map(
        (name, i) =>
          "<div>" +
          esc(name) +
          "</div>" +
          dates
            .map((d) => {
              const checked = state.logs[d]?.includes(i);
              return (
                "<button " +
                (d > key(new Date()) ? "disabled" : "") +
                ' data-log="' +
                d +
                " " +
                i +
                '" class="' +
                (checked ? "active" : "") +
                '">' +
                (checked ? "✓" : "·") +
                "</button>"
              );
            })
            .join(""),
      )
      .join("") +
    "</div><p>点选日期记录或补录，同一天每项只计一次。</p>"
  );
}
let fixedOpen = false;

function extraTask(id) {
  return state.extraFixed?.find((t) => t.id === id);
}
function newFixed() {
  popup(
    "新增固定任务",
    '<input name="name" required autofocus maxlength="100" placeholder="任务名称">' +
      '<label>重复<select name="days">' +
      ["每天", "工作日", "周末", ...Array.from(days, (d) => "周" + d)]
        .map((d) => "<option>" + d + "</option>")
        .join("") +
      '</select></label><label>开始<input name="start" type="time" required value="11:15"></label>' +
      '<label>结束<input name="end" type="time" required value="12:00"></label>' +
      "<small>从今天起重复，单日安排优先。00:00 至 00:30 指次日。</small>",
    (f) =>
      save((n) =>
        addFixed(n, {
          id: "fixed-" + crypto.randomUUID(),
          title: f.name.trim(),
          days: f.days,
          a: minutes(f.start),
          b: minutes(f.end),
          from: current().day,
        }),
      ),
  );
}

function fixedTimes(original) {
  const extra = extraTask(original);
  if (extra) return extra.days + "　" + range(extra);
  const times = fixedTasks.get(original);
  const sameDays = times.every((t) => t.days === times[0].days);
  return (
    (sameDays ? times[0].days + "　" : "") +
    times.map((t) => (sameDays ? "" : t.days + "　") + range(t)).join(" · ")
  );
}

function fixedSettings() {
  const day = current().day;
  return (
    '<button class="fixed-back" data-fixed-menu>‹　返回设置</button>' +
    "<h3>固定任务</h3><p>设置重复任务，单日调整保留。</p>" +
    '<button class="primary" data-add-fixed>＋ 新增固定任务</button>' +
    [...fixedTasks.keys(), ...(state.extraFixed || []).map((t) => t.id)]
      .filter((id) => !(state.fixedUntil?.[id] <= day))
      .map((original) => {
        const initial = extraTask(original)?.title ?? original;
        const name = fixedName(state.fixedNames, original, day, initial);
        return (
          '<button class="fixed-row" data-fixed="' +
          esc(original) +
          '"><span><strong>' +
          esc(name) +
          "</strong>" +
          (name === initial
            ? ""
            : "<small>原名 · " + esc(initial) + "</small>") +
          "<small>" +
          fixedTimes(original) +
          "</small></span><em>设置</em></button>"
        );
      })
      .join("")
  );
}

function editFixed(original) {
  const today = current().day;
  const extra = extraTask(original);
  const initial = extra?.title ?? original;
  const name = fixedName(state.fixedNames, original, today, initial);
  popup(
    "固定任务设置",
    "<small>" +
      fixedTimes(original) +
      "</small>" +
      '<input aria-label="固定任务名称" name="name" maxlength="100" required autofocus value="' +
      esc(name) +
      '">' +
      '<select name="from" aria-label="生效范围"><option value="' +
      today +
      '">今天及以后</option>' +
      '<option value="">全部日期（含过去）</option></select>' +
      "<small>所有对应时段将同步改名，单日修改除外。</small>" +
      (state.fixedNames?.[original]
        ? '<button type="button" data-original>恢复原名 · ' +
          esc(initial) +
          "</button>"
        : "") +
      (state.fixedUntil?.[original]
        ? ""
        : '<button type="button" data-remove-fixed>删除固定任务</button>'),
    async (f) => {
      if (
        await save((next) => {
          next.fixedNames ??= {};
          renameFixed(next.fixedNames, original, f.name, f.from, extra);
        })
      )
        notify("固定任务已更新");
    },
  );
  const field = $('dialog input[name="name"]');
  field.select();
  if ($("[data-remove-fixed]"))
    $("[data-remove-fixed]").onclick = () => {
      dialog.close();
      popup(
        "删除固定任务",
        "<p>从今天起删除「" +
          esc(name) +
          "」的所有重复时段？过去的记录和单日替换会保留。</p>",
        () => save((n) => removeFixed(n, original, today)),
      );
      $("dialog .primary").textContent = "确认删除";
    };
  if ($("[data-original]"))
    $("[data-original]").onclick = () => {
      field.value = initial;
      field.focus();
    };
}

function settings() {
  if (fixedOpen) return fixedSettings();
  return (
    '<button class="fixed-row fixed-entry" data-fixed-menu><span><strong>固定任务</strong><small>新增、修改或删除重复任务</small></span><em>›</em></button>' +
    avatarSettings() +
    '<h3>外观</h3><div class="themes">' +
    ["A", "B"]
      .map(
        (t) =>
          '<button data-theme="' +
          t +
          '" aria-pressed="' +
          (state.theme === t) +
          '"><div class="preview ' +
          t +
          '"></div>' +
          t +
          "　" +
          (t === "A" ? "山景沉浸" : "极简时间轴") +
          (state.theme === t ? "　✓" : "") +
          "</button>",
      )
      .join("") +
    "</div>" +
    '<h3>沉浸版背景</h3><label>导入图片<input id="wall" type="file" accept="image/png,image/jpeg,image/webp,image/gif"></label>' +
    '<label>导入轮换文件夹<input id="folder" type="file" webkitdirectory multiple></label>' +
    (state.gallery?.length
      ? "<label>轮换间隔（" +
        state.gallery.length +
        ' 张）<select id="period">' +
        [1, 10, 30, 60, 1440]
          .map(
            (m) =>
              '<option value="' +
              m +
              '" ' +
              (m === (state.period || 30) ? "selected" : "") +
              ">" +
              m +
              " 分钟</option>",
          )
          .join("") +
        "</select></label><button data-shuffle>随机打乱顺序</button><button data-stop>移除轮换图片</button>"
      : "") +
    '<label>不透明度<input type="range" id="opacity" value="' +
    bg.background_opacity +
    '"></label><label>显示方式<select id="fit">' +
    Object.entries({
      cover: "裁切填充",
      contain: "完整显示",
      fill: "拉伸",
      repeat: "平铺",
    })
      .map(
        ([v, n]) =>
          '<option value="' +
          v +
          '" ' +
          (v === bg.background_fit ? "selected" : "") +
          ">" +
          n +
          "</option>",
      )
      .join("") +
    "</select></label>" +
    (bg.has_background ? "<button data-default>恢复山景</button>" : "")
  );
}
document.addEventListener("click", (e) => {
  const btn = e.target.closest("button");
  if (!state || busy) return;
  if (
    matchMedia("(max-width:760px)").matches &&
    document.body.classList.contains("toggle") &&
    !e.target.closest("aside") &&
    !e.target.closest("#menu")
  ) {
    document.body.classList.remove("toggle");
    e.preventDefault();
    return;
  }
  if (!btn) return;
  const a = btn.dataset;
  if (btn.id === "menu") document.body.classList.toggle("toggle");
  avatarClick(btn);
  if ("fixedMenu" in a) {
    fixedOpen = !fixedOpen;
    render();
  }
  if ("addFixed" in a) return newFixed();
  if (a.fixed) {
    dialog.close();
    editFixed(a.fixed);
    return;
  }
  if (a.page) {
    fixedOpen = false;
    page = +a.page;
    focusDay = current().day;
    if (matchMedia("(max-width:760px)").matches)
      document.body.classList.remove("toggle");
    render();
  }
  if (a.theme) save((n) => (n.theme = a.theme));
  if ("default" in a)
    save((n) => (n.gallery = []), { background_image: null }, true);
  if ("stop" in a) save((n) => (n.gallery = []), undefined, true);
  if ("shuffle" in a)
    save((n) => {
      for (let i = n.gallery.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [n.gallery[i], n.gallery[j]] = [n.gallery[j], n.gallery[i]];
      }
    });
  if ("close" in a) dialog.close();
  if (a.mode) {
    mode = +a.mode;
    render();
  }
  if (a.day) {
    focusDay = a.day;
    mode = 0;
    render();
  }
  if ("now" in a) {
    focusDay = current().day;
    render();
  }
  if (a.shift) {
    if (page === 1 && mode === 2) {
      const d = dateOf(focusDay);
      d.setDate(1);
      d.setMonth(d.getMonth() + Number(a.shift));
      focusDay = key(d);
    } else
      focusDay = shift(focusDay, +a.shift * (page === 3 || mode === 1 ? 7 : 1));
    render();
  }
  if (a.slot) {
    const [d, t] = a.slot.split(" ");
    edit(d, +t);
  }
  if ("preset" in a) dailyPreset();
  if ("reset" in a)
    popup(
      "恢复当天模板",
      "仅清除 " + focusDay + " 的排程修改，任务仍保留。",
      () =>
        save((n) => {
          delete n.plans[focusDay];
          delete n.undo;
        }),
    );
  if ("goal" in a)
    taskEdit({
      week: monday(page === 2 ? current().day : focusDay),
      title: "",
    });
  if (a.task) taskEdit(state.tasks.find((t) => t.id === a.task));
  if (a.check)
    save((n) => {
      const t = n.tasks.find((t) => t.id === a.check);
      t.done = !t.done;
    });
  if ("habit" in a)
    popup("新习惯", '<input name="name" required maxlength="25">', (f) =>
      save((n) => {
        if (!f.name.trim() || n.habits.includes(f.name.trim()))
          throw Error("请输入新的习惯名称");
        n.habits.push(f.name.trim());
      }),
    );
  if (a.log)
    save((n) => {
      const [d, i] = a.log.split(" "),
        logs = n.logs[d] || [];
      n.logs[d] = logs.includes(+i)
        ? logs.filter((x) => x !== +i)
        : [...logs, +i];
    });
  if ("undo" in a)
    save((n) => {
      n.plans[n.undo.day] = n.undo.slots;
      delete n.undo;
    });
});
content.ondragstart = (e) => {
  if (e.target.dataset.task)
    e.dataTransfer.setData("text/plain", e.target.dataset.task);
};
content.ondragover = (e) => {
  if (e.target.closest(".blank")) e.preventDefault();
};
content.ondrop = (e) => {
  e.preventDefault();
  const blank = e.target.closest(".blank"),
    id = e.dataTransfer.getData("text/plain");
  if (blank && state.tasks.some((t) => t.id === id && !scheduled(id))) {
    const [d, t] = blank.dataset.slot.split(" ");
    edit(d, +t, id);
  }
};
async function importFolder(el) {
  const files = [...el.files].filter((f) =>
    ["image/png", "image/jpeg", "image/gif", "image/webp"].includes(f.type),
  );
  if (
    !files.length ||
    files.length > 50 ||
    files.some((f) => f.size > 8 * 1024 * 1024)
  )
    return notify("请选 1–50 张图片，每张不超过 8 MB");
  const ids = [];
  el.disabled = true;
  try {
    for (const file of files) {
      const image = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = () => reject(Error("图片读取失败"));
        reader.readAsDataURL(file);
      });
      const { id } = await request("/api/todo/wallpaper", { image });
      ids.push(id);
    }
    await save(
      (n) => {
        n.gallery = ids;
        n.theme = "A";
      },
      undefined,
      true,
    );
  } catch (e) {
    notify(e.message);
  } finally {
    el.disabled = false;
  }
}
content.onchange = (e) => {
  const el = e.target;
  if (el.id === "period") save((n) => (n.period = +el.value));
  if (el.id === "folder") importFolder(el);
  if (el.id === "upload-avatar" && el.files.length) {
    editAvatar(el.files[0]);
    el.value = "";
  }
  if (el.id === "auto") save((n) => (n.auto = el.checked));
  if (el.id === "opacity") save(() => {}, { background_opacity: +el.value });
  if (el.id === "fit") save(() => {}, { background_fit: el.value });
  if (el.id === "wall" && el.files.length) {
    const image = el.files[0];
    if (image.size > 8 * 1024 * 1024) return notify("请选择 8 MB 以内的图片");
    const reader = new FileReader();
    reader.onload = () =>
      save(
        (n) => {
          n.theme = "A";
          n.gallery = [];
        },
        { background_image: reader.result },
        true,
      );
    reader.readAsDataURL(image);
  }
};
const input = $("#quick input"),
  picker = $("#quick select");
picker.onchange = () => {
  input.value = "";
  input.placeholder = picker.selectedIndex
    ? "今天 14 点到 17 点外出，晚训保留"
    : "输入任务名称";
};
quick.onsubmit = async (e) => {
  e.preventDefault();
  const text = input.value.trim();
  if (!text || busy) return;
  if (!picker.selectedIndex) {
    if (
      await save((n) =>
        n.tasks.unshift({ title: text, id: crypto.randomUUID() }),
      )
    ) {
      input.value = "";
      notify("已添加到任务");
    }
    return;
  }
  const rev = revision;
  try {
    picker.disabled = input.disabled = true;
    const { start, end, title, tomorrow, training } = await request(
      "/api/todo/adjust",
      { text },
    );
    const now = current(),
      day = shift(key(new Date()), tomorrow ? 1 : 0);
    if (rev !== revision) throw Error("日程有更新，请重试");
    if (day === now.day && start < now.m) throw Error("不能修改已过去的时间");
    if (start < 780 && end > 720) throw Error("请保留午饭和休息时间");
    const slots = plan(day);
    if (
      slots.some(
        (s) =>
          s.a < end &&
          s.b > start &&
          (s.custom || s.task || /跟课|课前|课后/.test(s.title)),
      )
    )
      throw Error("与已安排事项冲突，请在日历中手动调整");
    let next = replace(slots, start, end, title);
    next.find((s) => s.a === start).custom = true;
    if (training) {
      if (
        !dateOf(day).getDay() ||
        end > 1170 ||
        next.some(
          (s) =>
            s.a < 1290 && s.b > 1170 && s.title && !s.title.includes("训练"),
        )
      )
        throw Error("晚训与其他安排冲突，请手动调整");
      next = replace(next, 1170, 1290, "训练和洗澡");
      if (
        next.some((s) => s.a === 1290 && s.b === 1350 && s.title === "自由娱乐")
      )
        next = replace(next, 1290, 1350, "游戏时段 Ⅱ");
    }
    if (
      await save((n) => {
        n.plans[day] = next;
        n.undo = { day, slots, text };
      })
    )
      input.value = "";
  } catch (err) {
    notify(err.message);
  } finally {
    picker.disabled = input.disabled = false;
  }
};
request("/api/todo")
  .then((data) => {
    revision = data.revision;
    bg = data.background;
    state = {
      theme: "B",
      plans: {},
      tasks: [],
      habits: ["数学", "英语", "摄影", "训练"],
      logs: {},
      auto: true,
      ...data.state,
    };
    render();
    function tick() {
      if (!busy && !dialog.open && Math.floor(Date.now() / 60000) !== stamp) {
        if (page < 2) render(true);
        else {
          rotate();
          stamp = Math.floor(Date.now() / 60000);
        }
      }
    }
    setInterval(tick, 5000);
    document.addEventListener("visibilitychange", tick);
    window.addEventListener("focus", tick);
  })
  .catch((e) => (content.textContent = "加载失败：" + e.message));
