const { test } = require("node:test");
const assert = require("node:assert/strict");
const {
  current,
  template,
  replace,
  clock,
  week,
} = require("../frontend/schedule.js");
const wed = "2026-06-10";
test("The week starts on Monday and every waking minute is accounted for", () => {
  const dates = week(wed);
  assert.equal(dates[0], "2026-06-08");
  for (const date of dates) {
    const slots = template(date);
    assert.equal(slots[0].a, 540);
    assert.equal(slots.at(-1).b, 1470);
    slots.slice(1).forEach((s, i) => assert.equal(s.a, slots[i].b));
    assert.deepEqual(
      slots.filter((s) => !s.title).map((s) => s.a),
      date === dates[6] ? [675, 930] : [675, 930, 1170],
    );
  }
  assert.equal(template(dates[6]).find((s) => s.a === 1140).title, "跟课");
});
test("A partial goal booking leaves blank space and can be cleared", () => {
  const slots = template(wed);
  const updated = replace(slots, 680, 700, "阅读", "task");
  assert.deepEqual(
    updated.filter((s) => s.a >= 675 && s.a < 720).map((s) => s.title),
    ["", "阅读", ""],
  );
  assert.equal(updated.filter((s) => s.task === "task").length, 1);
  assert.deepEqual(
    replace(updated, 680, 700, "").map(({ a, b, title }) => ({ a, b, title })),
    slots,
  );
  assert.deepEqual(slots, template(wed));
  assert.throws(() => replace(slots, 1425, 1471, "加班"));
});
test("Activity switches on the boundary and spans midnight", () => {
  for (const [h, m, name] of [
    [10, 23, "数学（论文）"],
    [11, 0, "休息"],
    [23, 45, "睡前放松"],
    [0, 29, "睡前放松"],
    [0, 30, undefined],
  ]) {
    const time = current(new Date(2026, 5, 10, h, m));
    assert.equal(
      template(time.day).find((s) => s.a <= time.m && s.b > time.m)?.title,
      name,
    );
    assert.equal(time.day, h === 0 && m < 30 ? "2026-06-09" : wed);
  }
  assert.equal(clock(1470), "00:30");
});

const {
  fixedTasks,
  slotName,
  renameFixed,
} = require("../frontend/schedule.js");
test("Repeated fixed tasks follow one name across days without rewriting stored slots", () => {
  const names = {};
  const original = "数学（论文）";
  const saved = JSON.parse(JSON.stringify(template(wed)));
  const math = saved.filter((s) => s.title === original);
  assert.equal(math.length, 3);
  renameFixed(names, original, "数学研究", wed);
  for (const slot of math) {
    assert.equal(slotName(names, slot, "2026-06-09"), original);
    assert.equal(slotName(names, slot, wed), "数学研究");
    assert.equal(slotName(names, slot, "2026-06-17"), "数学研究");
  }
  renameFixed(names, original, "复习", "2026-07-01");
  assert.equal(slotName(names, math[0], wed), "数学研究");
  assert.equal(slotName(names, math[0], "2026-07-01"), "复习");
  renameFixed(names, original, "论文", "");
  assert.equal(slotName(names, math[0], "2026-06-09"), "论文");
  renameFixed(names, original, original, "");
  assert.deepEqual(names, {});
  assert.deepEqual(saved, template(wed));
});
test("Fixed names exclude custom, cleared and task slots and keep Sunday distinct", () => {
  const names = {};
  const slot = template(wed).find((s) => s.a === 600);
  renameFixed(names, slot.title, "改名", "");
  for (const props of [
    { custom: true },
    { task: "t" },
    { title: "" },
    { a: 675, b: 690 },
  ]) {
    const changed = { ...slot, ...props };
    assert.equal(slotName(names, changed, wed), changed.title);
  }
  assert.equal(slotName(names, { ...slot, b: 620 }, wed), "改名");
  assert.ok(!fixedTasks.has(""));
  const sunday = "2026-06-14";
  renameFixed(names, "跟课", "周日课程", "");
  assert.equal(
    slotName(
      names,
      template(sunday).find((s) => s.a === 1140),
      sunday,
    ),
    "周日课程",
  );
  assert.equal(
    slotName(
      names,
      template(wed).find((s) => s.a === 1140),
      wed,
    ),
    "专项阅读",
  );
  assert.throws(() => renameFixed(names, "跟课", "  ", ""));
});
