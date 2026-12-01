/* 工具栏弹出页：只有一个动作，点开新标签页。
   原来写成内联 <script>，被 MV3 的 CSP 拦掉（按钮点了没反应），移到这里。 */

document.querySelector("#open-home")?.addEventListener("click", () => {
  chrome.tabs.create({ url: "chrome://newtab/" });
});
