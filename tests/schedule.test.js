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
