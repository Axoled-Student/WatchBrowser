import { action, bridge, element, isCurrent, section } from "../ui.js";

const hapticLabels = {
  notification: "通知", directionUp: "向上", directionDown: "向下", success: "成功",
  failure: "失敗", retry: "重試", start: "開始", stop: "停止", click: "點按"
};
const batteryStates = { charging: "充電中", full: "已充滿", unplugged: "未充電", unknown: "未知" };
const labels = {
  location: "定位", motion: "動作", device: "電池", keyboard: "鍵盤", haptic: "觸覺回饋"
};

const unit = (value, suffix) => value == null ? "無資料" : `${value}${suffix}`;
const axes = sample => sample ? `Ｘ ${sample.x}　Ｙ ${sample.y}　Ｚ ${sample.z}` : "無資料";

function format(method, value) {
  switch (method) {
    case "location": return [
      `緯度：${value.latitude}`, `經度：${value.longitude}`,
      `精確度：${unit(value.accuracy, " 公尺")}`, `海拔：${unit(value.altitude, " 公尺")}`,
      `方位：${unit(value.heading, " 度")}`, `模擬資料：${value.mock ? "是" : "否"}`
    ];
    case "motion": return [
      `加速度：${axes(value.accelerometer)}`, `陀螺儀：${axes(value.gyroscope)}`,
      `氣壓：${unit(value.pressure, " 千帕")}`, `相對高度：${unit(value.relativeAltitude, " 公尺")}`,
      `模擬資料：${value.mock ? "是" : "否"}`
    ];
    case "device": return [
      `電量：${value.batteryLevel == null ? "無資料" : `${Math.round(value.batteryLevel * 100)}%`}`,
      `狀態：${batteryStates[value.batteryState] ?? "未知"}`, `模擬資料：${value.mock ? "是" : "否"}`
    ];
    case "keyboard": return [value == null ? "已取消" : `輸入內容：${value}`];
    case "haptic": return [value ? "已播放" : "無法播放"];
  }
}

export function openDiagnostics(back) {
  const [stack, screen] = section("感測器診斷", back);
  if (!bridge) {
    stack.append(element("p", "請在 Apple Watch 應用程式中開啟感測器診斷。", "status"));
    return;
  }
  const output = element("pre");
  let request = 0;
  async function check(method, args) {
    const active = ++request;
    output.textContent = `${labels[method]}：處理中…`;
    try {
      const value = await bridge[method](args);
      if (isCurrent(screen) && active === request) output.textContent = [labels[method], ...format(method, value)].join("\n");
    } catch {
      if (isCurrent(screen) && active === request) output.textContent = `${labels[method]}：無法完成測試。`;
    }
  }
  const type = element("select");
  type.setAttribute("aria-label", "觸覺回饋類型");
  bridge.hapticTypes.forEach(name => {
    const option = element("option", hapticLabels[name] ?? "其他");
    option.value = name;
    type.append(option);
  });
  const haptics = element("div", null, "row");
  haptics.append(type, action("播放", () => check("haptic", type.value), "compact"));
  const sensors = element("div", null, "row");
  sensors.append(action("定位", () => check("location"), "compact"),
    action("動作", () => check("motion"), "compact"), action("電池", () => check("device"), "compact"));
  stack.append(sensors, action("測試鍵盤", () => check("keyboard", { prompt: "測試鍵盤" }), "compact"),
    haptics, output);
  check("motion");
}
