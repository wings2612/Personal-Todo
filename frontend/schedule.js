// Minutes after local midnight. 24:30 belongs to the preceding planning day.
const START = 540,
  END = 1470;
const pad = (n) => String(n).padStart(2, "0");
const clock = (m) => pad(Math.floor(m / 60) % 24) + ":" + pad(m % 60);
const key = (d) =>
  [d.getFullYear(), pad(d.getMonth() + 1), pad(d.getDate())].join("-");
const dateOf = (k) => new Date(k + "T12:00:00");
function shift(k, n) {
  const d = dateOf(k);
  d.setDate(d.getDate() + n);
  return key(d);
}
const monday = (k) => shift(k, -((dateOf(k).getDay() + 6) % 7));
const week = (k) => Array.from({ length: 7 }, (_, i) => shift(monday(k), i));
function current(d = new Date()) {
  const m = d.getHours() * 60 + d.getMinutes();
  return m < 30 ? { day: shift(key(d), -1), m: m + 1440 } : { day: key(d), m };
}
const routine = [
  [540, "起床、洗漱、早餐"],
  [570, "英语单词"],
  [590, "单句听写"],
  [600, "数学（论文）"],
  [660, "休息"],
  [675, ""],
  [720, "午饭、休息"],
  [780, "数学（论文）"],
  [840, "休息"],
  [855, "数学（论文）"],
  [900, "游戏时段"],
  [930, ""],
  [960, "计算机、摄影或训练"],
  [1080, "晚饭、休息"],
  [1140, "专项阅读"],
  [1170, ""],
  [1290, "自由娱乐"],
  [1350, "信息浏览"],
  [1380, "英文播客或视频"],
  [1405, "收尾总结"],
  [1425, "睡前放松"],
];
function template(day) {
  return baseSlots(dateOf(day).getDay() === 0);
}
function baseSlots(sunday) {
  const slots = routine.map(([a, title], i) => ({
    a,
    b: routine[i + 1]?.[0] ?? END,
    title,
  }));
  if (sunday) {
    return replace(slots, 1125, 1290, "").flatMap((s) =>
      s.a === 1125
        ? [
            { a: 1125, b: 1140, title: "课前准备" },
            { a: 1140, b: 1260, title: "跟课" },
            { a: 1260, b: 1290, title: "课后事务" },
          ]
        : [s],
    );
  }
  return slots;
}
function replace(slots, a, b, title, task) {
  if (
    !Number.isInteger(a) ||
    !Number.isInteger(b) ||
    a < START ||
    b > END ||
    a >= b
  )
    throw Error("请在 09:00 至次日 00:30 内选择有效时间");
  const out = [{ a, b, title, task }];
  for (const s of slots) {
    if (s.b <= a || s.a >= b) out.push(s);
    else {
      if (s.a < a) out.push({ ...s, b: a });
      if (s.b > b) out.push({ ...s, a: b, task: s.a < a ? undefined : s.task });
    }
  }
  return out
    .sort((x, y) => x.a - y.a)
    .reduce((list, s) => {
      const last = list[list.length - 1];
      if (last && !last.title && !s.title) last.b = s.b;
      else list.push(s);
      return list;
    }, []);
}
// The built-in title identifies a task across all of its recurring time slots.
// User-facing names never replace it in plans, so scheduling rules stay stable.
const fixedTasks = new Map();
for (const sunday of [false, true]) {
  for (const { a, b, title } of baseSlots(sunday)) {
    if (!title) continue;
    if (!fixedTasks.has(title)) fixedTasks.set(title, []);
    const times = fixedTasks.get(title);
    const existing = times.find((t) => t.a === a && t.b === b);
    if (existing) existing.days = "每天";
    else times.push({ a, b, days: sunday ? "周日" : "周一至周六" });
  }
}

function isFixed(slot, day) {
  if (slot.custom || slot.task || !slot.title) return false;
  const sunday = dateOf(day).getDay() === 0;
  return (
    fixedTasks
      .get(slot.title)
      ?.some(
        (t) =>
          (t.days === "每天" || (t.days === "周日") === sunday) &&
          slot.a >= t.a &&
          slot.b <= t.b,
      ) ?? false
  );
}

function fixedName(names, original, day) {
  const changes = names?.[original] || [];
  for (let i = changes.length - 1; i >= 0; i--) {
    if (changes[i].from <= day) return changes[i].name;
  }
  return original;
}

function slotName(names, slot, day) {
  return isFixed(slot, day) ? fixedName(names, slot.title, day) : slot.title;
}

function renameFixed(names, original, value, from) {
  const name = value.trim();
  if (!fixedTasks.has(original) || !name || name.length > 100)
    throw Error("请输入 1 到 100 个字符的任务名称");
  const changes = (names[original] || []).filter(
    (change) => change.from < from,
  );
  const last = changes[changes.length - 1]?.name ?? original;
  if (name !== last) changes.push({ from, name });
  if (changes.length) names[original] = changes;
  else delete names[original];
}

if (typeof module !== "undefined")
  module.exports = {
    template,
    replace,
    current,
    week,
    clock,
    fixedTasks,
    fixedName,
    isFixed,
    slotName,
    renameFixed,
  };
