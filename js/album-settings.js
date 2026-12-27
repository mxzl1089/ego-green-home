/* 相册设置：显示开关、轮播开关、切换速度、卡片大小、整体透明度、占用。
   改动立刻写盘并生效，不走「保存设置」那一步 —— 这类手感参数要边调边看。
   导入和清空只放在左下角胶囊，面板里不再重复一份。

   大小用 20–300 的刻度：100 = 原始大小（136×92），往左缩到 20（约 27×18），
   往右放大到 300（408×276，长宽各 3 倍、面积 9 倍）。放大只影响收起态的缩略图。
   透明度拉到 0 等于关掉相册：不可见，也不挡点击。 */

import { $ } from "./dom.js";
import { ALBUM_DEFAULT, STORAGE_KEYS } from "./config.js";
import { keyName } from "./keys.js";
import { read, write } from "./store.js";
import { albumUsage } from "./album-db.js";

export async function loadAlbumPrefs() {
  const saved = await read(STORAGE_KEYS.album, null);
  return { ...ALBUM_DEFAULT, ...saved };
}

/* 读-改-写必须排队：几个滑块连着拖时并发跑，后写的会拿旧快照把前面的改动盖掉 */
let queue = Promise.resolve();

function save(patch) {
  queue = queue.then(async () => {
    await write(STORAGE_KEYS.album, { ...(await loadAlbumPrefs()), ...patch });
  });
  return queue;
}

/* 键盘也能调透明度（`[` / `]`），面板里的滑块得跟着动，否则下次打开显示旧值 */
export function syncAlbumOpacity(opacity) {
  const percent = Math.round(opacity * 100);
  const slider = $("#album-opacity");
  const label = $("#album-opacity-value");
  if (slider) slider.value = String(percent);
  if (label) label.textContent = `${percent}%`;
}

export async function initAlbumSettings() {
  const box = $("#album-settings");
  if (!box) return;

  const prefs = await loadAlbumPrefs();
  const seconds = Math.round(prefs.interval / 1000);
  /* 100 = 原始大小（136×92），往左缩到 20（约 27×18），往右放大到 300（三倍）。存的是倍数，这里只换刻度 */
  const size = Math.min(300, Math.max(20, Math.round(prefs.scale * 100)));
  const alpha = Math.round(prefs.opacity * 100);
  /* 老存档里没有 opacityKeys，缺哪半补哪半 */
  const keys = { ...ALBUM_DEFAULT.opacityKeys, ...prefs.opacityKeys };

  box.innerHTML = `
    <label class="album-row">
      <span>显示相册</span>
      <input id="album-enabled" type="checkbox"${prefs.enabled ? " checked" : ""}>
    </label>
    <label class="album-row">
      <span>自动轮播</span>
      <input id="album-autoplay" type="checkbox"${prefs.autoplay ? " checked" : ""}>
    </label>
    <label class="album-row">
      <span>切换间隔 <b id="album-speed-value">${seconds} 秒</b></span>
      <input id="album-speed" type="range" min="1" max="30" step="1" value="${seconds}">
    </label>
    <label class="album-row">
      <span>大图也轮播</span>
      <input id="album-cycle-zoomed" type="checkbox"${prefs.cycleZoomed ? " checked" : ""}${prefs.autoplay ? "" : " disabled"}>
    </label>
    <label class="album-row">
      <span>卡片大小 <b id="album-scale-value">${size}%</b></span>
      <input id="album-scale" type="range" min="20" max="300" step="2" value="${size}">
    </label>
    <label class="album-row">
      <span>整体透明度 <b id="album-opacity-value">${alpha}%</b></span>
      <input id="album-opacity" type="range" min="0" max="100" step="5" value="${alpha}">
    </label>
    <div class="album-row">
      <span>调透明度按键</span>
      <span class="album-keys">
        <button type="button" class="album-key" data-opacity-key="down" title="按一下改成别的键">${keys.down}</button>
        <button type="button" class="album-key" data-opacity-key="up" title="按一下改成别的键">${keys.up}</button>
      </span>
    </div>
    <div class="album-row">
      <span>占用 <b id="album-size">…</b></span>
      <small class="album-note">导入点右下角「相册」，清空点左下角</small>
    </div>
  `;

  albumUsage().then((use) => {
    const label = $("#album-size");
    if (!label) return;
    const mb = use.total / 1048576;
    label.textContent = use.count ? `${mb < 10 ? mb.toFixed(1) : Math.round(mb)} MB` : "0 MB";
  }).catch(() => {});

  const autoplay = $("#album-autoplay");
  const cycleZoomed = $("#album-cycle-zoomed");
  const speed = $("#album-speed");
  const scale = $("#album-scale");
  const opacity = $("#album-opacity");
  const enabled = $("#album-enabled");

  enabled.addEventListener("change", () => save({ enabled: enabled.checked }));

  /* 自动轮播是总开关：关掉它，「大图也轮播」就没意义了，置灰但保留勾选，
     下次重新打开总开关时还是原来的选择 */
  autoplay.addEventListener("change", () => {
    save({ autoplay: autoplay.checked });
    cycleZoomed.disabled = !autoplay.checked;
  });

  cycleZoomed.addEventListener("change", () => save({ cycleZoomed: cycleZoomed.checked }));

  speed.addEventListener("input", () => {
    $("#album-speed-value").textContent = `${speed.value} 秒`;
    save({ interval: Number(speed.value) * 1000 });
  });

  scale.addEventListener("input", () => {
    $("#album-scale-value").textContent = `${scale.value}%`;
    save({ scale: Number(scale.value) / 100 });
  });

  opacity.addEventListener("input", () => {
    $("#album-opacity-value").textContent = `${opacity.value}%`;
    save({ opacity: Number(opacity.value) / 100 });
  });

  /* 键位录制：点一下按钮，再按任意组合就存下来（Esc 取消）。
     监听挂在捕获阶段并 stopPropagation —— 否则这一次按键会先被相册自己的
     「调透明度」逻辑吃掉，改键的同时还顺手改了一档透明度。
     键名归一在 js/keys.js，和两侧的匹配逻辑同一口径。 */
  let capturing = "";
  const keyButtons = box.querySelectorAll(".album-key");

  function paintKeys() {
    for (const btn of keyButtons) {
      const which = btn.dataset.opacityKey;
      btn.textContent = capturing === which ? "按一个键…" : keys[which];
      btn.classList.toggle("on", capturing === which);
    }
  }

  box.addEventListener("click", (event) => {
    const btn = event.target.closest(".album-key");
    if (!btn) return;
    capturing = btn.dataset.opacityKey;
    paintKeys();
  });

  /* 点到别处就退出录制：否则「录着录着去点了别的地方」之后，
     下一次按键会被当成新键位吃掉，还会顺手 preventDefault 掉 */
  document.addEventListener("click", (event) => {
    if (!capturing || event.target.closest?.(".album-key")) return;
    capturing = "";
    paintKeys();
  });

  document.addEventListener("keydown", (event) => {
    if (!capturing) return;
    /* 这一次按键只用来录键位，不往下传：既不改透明度，也不触发按钮本身 */
    event.preventDefault();
    event.stopPropagation();
    if (event.key === "Escape") {
      capturing = "";
      paintKeys();
      return;
    }
    const name = keyName(event);
    if (!name) return;            // 只按了修饰键，还在等真正的那个键
    keys[capturing] = name;
    save({ opacityKeys: { ...keys } });
    capturing = "";
    paintKeys();
  }, true);
}
