/* 网页右上角的相册。
   数据在扩展的 IndexedDB 里，网页拿不到，所以经 background 转发 ArrayBuffer。
   用 Shadow DOM 隔离样式，避免和站点 CSS 打架；图片只在当前一张，切图即 revoke。 */

(() => {
  const HOST_ID = "qingya-album-root";
  if (document.getElementById(HOST_ID)) return;

  /* 与主页共用同一份设置；content script 不能 import，键名和默认值在这里复述一遍 */
  const ALBUM_KEY = "greenHomeAlbum";
  /* 数据版本号：清空 / 重新导入后主页会写一个时间戳，这里据此判断"我手里的清单过期了" */
  const REV_KEY = "greenHomeAlbumRev";
  /* 当前第几张：主页手动翻页时写，这里跟着跳 */
  const INDEX_KEY = "greenHomeAlbumIndex";
  const DEFAULTS = {
    enabled: true, autoplay: true, interval: 2000, cycleZoomed: false, scale: 1, opacity: 1,
    opacityKeys: { down: "Alt+[", up: "Alt+]" }   // 和 ALBUM_DEFAULT 一致，改一处要改两处
  };
  /* 视频不进注入层：一整段视频要 base64 传给每个标签页，
     几 MB 就能让页面卡一下，几十 MB 直接把标签页拖死。网页里只看图。 */
  const VIDEO = /\.(mp4|webm|mov|m4v)$/i;

  /* 交互时序：悬停多久展开、离开多久收起、位移多大才算拖。
     和主页 js/album.js 同一套手感，这里只是不能 import，值复述一遍。 */
  const HOVER_DELAY = 160;
  const OPEN_GRACE = 500;
  const EXIT_DELAY = 120;   // 移开就收：短一点才方便随手关掉，想看回来再悬停一下就有
  const DRAG_SLOP = 4;
  /* 收起时小卡片会回到鼠标底下，那次 mouseenter 是元素挪过来的，不算想再看一次 */
  const REPRESS_SLOP = 8;
  /* 和主页同一档：每按一下 10%，最低 10% */
  const OPACITY_STEP = 0.1;
  const OPACITY_MIN = 0.1;

  /* 和 js/keys.js 同一份实现：注入层不能 import，只能复述。
     把 keydown 压成 "Alt+]" 这种串，跟存的键位整串比 */
  const MODIFIERS = new Set(["Control", "Alt", "Shift", "Meta"]);

  function keyName(event) {
    if (MODIFIERS.has(event.key)) return "";
    const parts = [];
    if (event.ctrlKey) parts.push("Ctrl");
    if (event.altKey) parts.push("Alt");
    if (event.shiftKey) parts.push("Shift");
    if (event.metaKey) parts.push("Meta");
    parts.push(event.key);
    return parts.join("+");
  }

  let names = [];
  let index = 0;
  let prefs = { ...DEFAULTS };
  let cycleTimer = 0;
  let hoverTimer = 0;
  let closeTimer = 0;
  let expanded = false;
  let outside = false;
  let graceUntil = 0;
  let objectUrl = "";
  let scale = 1;
  let tx = 0;
  let ty = 0;
  /* 拖拽状态：和主页同一套规则 —— 位移过 4px 才算拖，否则当单击收起 */
  let drag = null;
  let justDragged = false;
  /* 最近一次鼠标位置 + 收起瞬间的位置：用来识别「元素挪回鼠标底下」的假重入 */
  let lastPos = { x: 0, y: 0 };
  let repressAt = null;

  const host = document.createElement("div");
  host.id = HOST_ID;
  host.style.cssText = "position:fixed;inset:0;z-index:2147483647;pointer-events:none;";

  const root = host.attachShadow({ mode: "open" });
  root.innerHTML = `
    <style>
      :host { all: initial; }
      .mini {
        position: fixed; top: 58px; right: 18px;
        width: calc(136px * var(--album-scale, 1));
        height: calc(92px * var(--album-scale, 1));
        opacity: var(--album-opacity, 1);
        border-radius: 14px; overflow: hidden; cursor: pointer;
        background: #eef4ee; box-shadow: 0 6px 22px rgba(40, 60, 45, .22);
        pointer-events: auto; transition: opacity .15s ease;
        font: 12px/1.4 system-ui, -apple-system, "Segoe UI", sans-serif;
      }
      .mini.hide { opacity: 0; pointer-events: none; }
      .mini img { width: 100%; height: 100%; object-fit: cover; display: block; }
      .badge {
        position: absolute;
        right: calc(6px * var(--album-scale, 1));
        bottom: calc(6px * var(--album-scale, 1));
        padding: calc(1px * var(--album-scale, 1)) calc(5px * var(--album-scale, 1));
        border-radius: calc(7px * var(--album-scale, 1));
        background: rgba(255, 255, 255, .86); color: #3d4a3f;
        font-size: max(7px, calc(10px * var(--album-scale, 1)));
        letter-spacing: .3px; pointer-events: none;
        white-space: nowrap;
        opacity: 0; transition: opacity .12s ease;
      }
      .mini:hover .badge { opacity: 1; }
      .stage {
        position: fixed; inset: 0; display: none;
        align-items: center; justify-content: center;
        background: rgba(24, 32, 26, .42);
        pointer-events: auto;
      }
      .stage.on { display: flex; }
      .stage img {
        max-width: 92vw; max-height: 88vh; object-fit: contain;
        border-radius: 10px; cursor: zoom-in;
        box-shadow: 0 12px 44px rgba(0, 0, 0, .38);
        transition: transform .12s ease, opacity .15s ease;
        /* 跟小卡片同一档透明度：主页展开态就是整块吃 --album-opacity，
           这里只给图不给遮罩，暗底还在，字和图都不会糊在页面上 */
        opacity: var(--album-opacity, 1);
      }
    </style>
    <div class="mini"><img alt=""><span class="badge"></span></div>
    <div class="stage"><img alt=""></div>
  `;

  const mini = root.querySelector(".mini");
  const miniImg = mini.querySelector("img");
  const badge = mini.querySelector(".badge");
  const stage = root.querySelector(".stage");
  const bigImg = stage.querySelector("img");

  document.documentElement.appendChild(host);

  const send = (msg) => {
    try {
      return chrome.runtime.sendMessage(msg);
    } catch {
      return Promise.resolve(null);   // 扩展被重载后旧脚本会失效
    }
  };

  /* 消息只能传 JSON，图片按 base64 来；最近几张留着，轮播回来不用重传。
     条数和字节双限：循环一圈不重传，也不会越攒越多。 */
  const CACHE_MAX = 24;
  const CACHE_BYTES = 6 * 1024 * 1024;
  const cache = new Map();
  let cacheBytes = 0;

  function fromBase64(data, type) {
    const binary = atob(data);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return new Blob([bytes], { type: type || "image/jpeg" });
  }

  /* 缓存键带档次：同一张图的缩略图和高清图是两条记录 */
  function urlFor(key, data, type) {
    const hit = cache.get(key);
    if (hit) return hit.url;
    const url = URL.createObjectURL(fromBase64(data, type));
    const size = data.length;      // base64 长度足够当预算用
    cache.set(key, { url, size });
    cacheBytes += size;
    /* 超预算从头淘汰，跳过刚加的这条和正在显示的 */
    for (const [oldKey, entry] of cache) {
      if (cache.size <= CACHE_MAX && cacheBytes <= CACHE_BYTES) break;
      if (oldKey === key || entry.url === objectUrl) continue;
      cache.delete(oldKey);
      cacheBytes -= entry.size;
      URL.revokeObjectURL(entry.url);
    }
    return url;
  }

  async function fetchImage(name, kind) {
    const res = await send({ type: "album:image", name, kind });
    if (!res?.data) return "";
    return urlFor(`${kind}:${name}`, res.data, res.type);
  }

  async function paint() {
    if (!names.length) return;
    /* 换视频时播放器容器会被整体换掉，我们作为它的子节点会被一起摘下来。
       发现掉了就重新挂 —— syncFullscreen 会判断该挂回全屏元素还是 <html>。 */
    if (!host.isConnected) syncFullscreen();

    /* 取不到图就往后跳一张（文件被清掉、或超过注入上限）。
       最多试一轮，整批都坏时不会无限打转。 */
    let next = "";
    let tries = 0;
    while (!next && tries < names.length) {
      next = await fetchImage(names[index], "thumb");
      if (!next) {
        index = (index + 1) % names.length;
        tries += 1;
      }
    }
    if (!next) return;
    miniImg.src = next;
    bigImg.src = next;          // 展开前先拿缩略图垫着，高清档随后覆盖
    if (objectUrl && objectUrl !== next && ![...cache.values()].some((entry) => entry.url === objectUrl)) {
      URL.revokeObjectURL(objectUrl);
    }
    objectUrl = next;
    badge.textContent = `${index + 1} / ${names.length}`;
    if (expanded) loadView();   // 展开状态下翻页：先出缩略图，高清随后盖上
    schedule();
  }

  /* 展开时才要高清档：单张 250KB 左右，比缩略图重 7 倍，不该在轮播里反复传 */
  let hdSeq = 0;
  async function loadView() {
    const seq = ++hdSeq;
    const name = names[index];
    if (!name) return;
    const url = await fetchImage(name, "view");
    if (!url || seq !== hdSeq || !expanded) return;
    const probe = new Image();
    probe.src = url;
    try {
      await probe.decode();
    } catch {
      /* 解不出来就继续用缩略图 */
    }
    if (seq !== hdSeq || !expanded) return;
    bigImg.src = url;
  }

  function schedule() {
    clearTimeout(cycleTimer);
    if (!prefs.autoplay || document.hidden || names.length < 2) return;
    /* 展开态默认停轮播，除非勾了「大图也轮播」 */
    if (expanded && !prefs.cycleZoomed) return;
    cycleTimer = setTimeout(() => {
      index = (index + 1) % names.length;
      paint();
    }, prefs.interval);
  }

  /* 显不显示只看两件事：开关开着、而且真有照片。
     没照片时不留空框（和主页一致），但 host 不能从 DOM 里摘掉 ——
     摘了以后重新导入就再也长不回来。 */
  function syncHost() {
    host.style.display = prefs.enabled && names.length ? "" : "none";
  }

  function applyPrefs(next) {
    prefs = { ...prefs, ...next };
    host.style.setProperty("--album-scale", String(prefs.scale));
    host.style.setProperty("--album-opacity", String(prefs.opacity));
    syncHost();
    mini.style.pointerEvents = prefs.opacity > 0 ? "" : "none";
    /* 关着的时候不拉清单：每个网页都传一遍文件名太浪费，开的时候再补 */
    if (prefs.enabled && !names.length && !loading) load();
    schedule();
  }

  /* 调透明度和主页共用同一份设置：本页先变，再写盘让别的标签页跟上。
     读-改-写，别把别处刚改过的开关/大小盖回去 */
  function setOpacity(delta) {
    const opacity = Math.min(1, Math.max(OPACITY_MIN, Math.round((prefs.opacity + delta) * 100) / 100));
    applyPrefs({ opacity });
    chrome.storage?.local?.get?.(ALBUM_KEY, (data) => {
      chrome.storage?.local?.set?.({ [ALBUM_KEY]: { ...DEFAULTS, ...data?.[ALBUM_KEY], opacity } });
    });
  }

  /* 相册被清空或重新导入：内存里的清单和 objectURL 全作废，重新拉一遍。
     IndexedDB 的变化不会跨标签页通知，不主动重拉的话，这个标签页会一直
     显示已经删掉的照片，只能靠用户手动刷新。 */
  function refresh() {
    if (expanded) close();
    clearTimeout(cycleTimer);
    clearTimeout(hoverTimer);
    resetZoom();
    for (const entry of cache.values()) URL.revokeObjectURL(entry.url);
    cache.clear();
    cacheBytes = 0;
    objectUrl = "";
    miniImg.removeAttribute("src");
    bigImg.removeAttribute("src");
    badge.textContent = "";
    names = [];
    index = 0;
    loading = false;
    syncHost();
    if (prefs.enabled) load();
  }

  function resetZoom() {
    scale = 1; tx = 0; ty = 0;
    bigImg.style.transform = "";
  }

  /* 鼠标是不是落在大图上。缩放后 getBoundingClientRect 给的就是视觉矩形，
     拖动平移也会算进去，和实际看到的位置一致。 */
  function overBig(x, y) {
    const r = bigImg.getBoundingClientRect();
    return x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
  }

  function open() {
    expanded = true;
    outside = false;
    /* 展开时鼠标还停在缩略图原位，不在图上。给一点宽限，别刚展开就判定“已移开” */
    graceUntil = Date.now() + OPEN_GRACE;
    clearTimeout(cycleTimer);
    mini.classList.add("hide");
    stage.classList.add("on");
    loadView();
    schedule();          // 勾了「大图也轮播」才会真的排上计时
  }

  function close() {
    if (!expanded) return;
    expanded = false;
    outside = false;
    clearTimeout(closeTimer);
    closeTimer = 0;
    /* 记住收起瞬间鼠标在哪：小卡片随后会挪回它底下，那一次进入要挡掉，
       否则会「展开 → 收起 → 又展开」来回闪 */
    repressAt = { ...lastPos };
    stage.classList.remove("on");
    mini.classList.remove("hide");
    drag = null;
    justDragged = false;
    resetZoom();
    schedule();
  }

  mini.addEventListener("mouseenter", (event) => {
    lastPos = { x: event.clientX, y: event.clientY };
    if (repressAt && Math.hypot(lastPos.x - repressAt.x, lastPos.y - repressAt.y) < REPRESS_SLOP) return;
    repressAt = null;
    clearTimeout(cycleTimer);
    clearTimeout(hoverTimer);
    hoverTimer = setTimeout(open, HOVER_DELAY);
  });

  mini.addEventListener("mouseleave", () => {
    clearTimeout(hoverTimer);
    repressAt = null;        // 真的离开了，下次悬停照常展开
  });

  /* 只在“从图内移到图外”那一刻起计时；鼠标持续在外部移动不重复计时 */
  stage.addEventListener("mousemove", (event) => {
    lastPos = { x: event.clientX, y: event.clientY };
    if (repressAt && Math.hypot(lastPos.x - repressAt.x, lastPos.y - repressAt.y) >= REPRESS_SLOP) {
      repressAt = null;
    }
    if (!expanded || drag || Date.now() < graceUntil) return;
    if (overBig(event.clientX, event.clientY)) {
      if (outside) {
        outside = false;
        clearTimeout(closeTimer);
        closeTimer = 0;
      }
      return;
    }
    if (!outside) {
      outside = true;
      closeTimer = setTimeout(() => {
        closeTimer = 0;
        close();
      }, EXIT_DELAY);
    }
  });

  stage.addEventListener("click", (event) => {
    /* 拖过就不算单击：否则松手那一刻会被当成「点图收起」 */
    if (justDragged) { justDragged = false; return; }
    /* 点空白或点图本身都收起：和主页保持一致 */
    if (event.target === stage || event.target === bigImg) close();
  });

  /* 大图可以按住拖动平移。和滚轮缩放共用 tx/ty —— 两者都是「图相对窗口的偏移」，
     混用同一个变量不会打架，resetZoom 也能一次清干净。 */
  bigImg.draggable = false;

  bigImg.addEventListener("pointerdown", (event) => {
    if (event.button !== 0) return;
    justDragged = false;
    drag = { x: event.clientX, y: event.clientY, tx, ty, moved: false };
    bigImg.setPointerCapture(event.pointerId);
  });

  bigImg.addEventListener("pointermove", (event) => {
    if (!drag) return;
    const dx = event.clientX - drag.x;
    const dy = event.clientY - drag.y;
    if (!drag.moved && Math.hypot(dx, dy) < DRAG_SLOP) return;
    drag.moved = true;
    tx = drag.tx + dx;
    ty = drag.ty + dy;
    bigImg.style.transform = `translate(${tx}px, ${ty}px) scale(${scale})`;
  });

  bigImg.addEventListener("pointerup", (event) => {
    if (!drag) return;
    justDragged = drag.moved;
    drag = null;
    /* 松手时鼠标已经在大图外（被拖到边缘夹住）：立刻收，不用等下一次移动 */
    if (!overBig(event.clientX, event.clientY)) close();
  });

  bigImg.addEventListener("pointercancel", () => { drag = null; });

  bigImg.addEventListener("wheel", (event) => {
    event.preventDefault();
    const r = bigImg.getBoundingClientRect();
    const dx = event.clientX - (r.left + r.width / 2);
    const dy = event.clientY - (r.top + r.height / 2);
    const next = Math.min(4, Math.max(1, scale * Math.exp(-event.deltaY * 0.0016)));
    if (next === scale) return;
    const ratio = next / scale;
    tx += dx * (1 - ratio);
    ty += dy * (1 - ratio);
    scale = next;
    if (scale === 1) { tx = 0; ty = 0; }
    bigImg.style.transform = `translate(${tx}px, ${ty}px) scale(${scale})`;
  }, { passive: false });

  bigImg.addEventListener("mouseleave", () => {
    if (!expanded || drag || Date.now() < graceUntil) return;
    outside = true;
    clearTimeout(closeTimer);
    closeTimer = setTimeout(() => {
      closeTimer = 0;
      close();
    }, EXIT_DELAY);
  });

  /* 在这个页面里翻页也同步出去，和主页保持同一张 */
  let indexTimer = 0;
  function publishIndex() {
    clearTimeout(indexTimer);
    indexTimer = setTimeout(() => {
      chrome.storage?.local?.set({ [INDEX_KEY]: { index, at: Date.now() } });
    }, 150);
  }

  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && expanded) {
      close();
      return;
    }
    if (!expanded) return;
    /* 键位跟主页共用一份设置，所以整串比而不是认死方括号。
       默认带 Alt —— 裸 [ ] 会被站点和播放器吃掉 */
    const keys = prefs.opacityKeys || DEFAULTS.opacityKeys;
    const name = keyName(event);
    if (name && (name === keys.up || name === keys.down)) {
      event.preventDefault();
      setOpacity(name === keys.up ? OPACITY_STEP : -OPACITY_STEP);
      return;
    }
    /* 翻页键不接修饰键：站点和浏览器的组合键各有含义，别抢 */
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    if (event.key === "ArrowRight" || event.key === "ArrowDown") {
      event.preventDefault();
      index = (index + 1) % names.length;
      paint();
      publishIndex();
    } else if (event.key === "ArrowLeft" || event.key === "ArrowUp") {
      event.preventDefault();
      index = (index - 1 + names.length) % names.length;
      paint();
      publishIndex();
    }
  }, true);

  document.addEventListener("visibilitychange", () => {
    if (document.hidden) clearTimeout(cycleTimer);
    else schedule();
  });

  /* 全屏播放时，浏览器只渲染"全屏元素"这一棵子树，挂在 <html> 下的浮层会被整块裁掉
     —— 这就是 B 站一进全屏相册就消失的原因。
     把 host 挪进全屏元素里，它就能跟着播放器一起显示；退出全屏再挪回来。
     全屏元素如果是 video/canvas 这类替换元素，装不了子节点，只能留在原处（那种情况下谁都盖不上去）。 */
  const MEDIA_TAGS = new Set(["VIDEO", "AUDIO", "IMG", "CANVAS", "IFRAME", "OBJECT", "EMBED"]);

  function syncFullscreen() {
    const fs = document.fullscreenElement;
    const target = fs && !MEDIA_TAGS.has(fs.tagName) ? fs : document.documentElement;
    if (host.parentNode !== target) target.appendChild(host);
  }

  document.addEventListener("fullscreenchange", syncFullscreen);
  document.addEventListener("webkitfullscreenchange", syncFullscreen);

  window.addEventListener("pagehide", () => {
    clearTimeout(cycleTimer);
    if (objectUrl) URL.revokeObjectURL(objectUrl);
  });

  let loading = false;

  async function load() {
    if (loading) return;
    loading = true;
    const res = await send({ type: "album:manifest" });
    names = (res?.names || []).filter((name) => !VIDEO.test(name));
    loading = false;
    syncHost();
    if (!names.length) return;
    index = Math.min(index, names.length - 1);
    paint();
  }

  (async () => {
    try {
      const saved = await chrome.storage.local.get(ALBUM_KEY);
      applyPrefs(saved?.[ALBUM_KEY]);     // 开着的话这里就会去拉清单
    } catch {
      applyPrefs(null);
    }
  })();

  chrome.storage?.onChanged?.addListener((changes, area) => {
    if (area !== "local") return;
    if (changes[ALBUM_KEY]) applyPrefs(changes[ALBUM_KEY].newValue);
    /* 清空或重新导入：不等用户刷新，立刻换掉过期清单 */
    if (changes[REV_KEY]) refresh();
    /* 别处手动翻页了：跟着跳。收到后不再往回写，否则两边来回打架 */
    if (changes[INDEX_KEY]) {
      const next = changes[INDEX_KEY].newValue?.index;
      if (Number.isInteger(next) && next !== index && next >= 0 && next < names.length) {
        index = next;
        paint();
      }
    }
  });
})();
