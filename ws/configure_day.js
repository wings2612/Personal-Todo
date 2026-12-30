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
