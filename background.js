/* 新标签页转发：不再用 chrome_url_overrides 接管 NTP，
   改成监听"新建/更新到默认新标签页"的事件，把那个标签页导航到青芽。
   少一个接管标记，浏览器就不会在页面底部叠加归属提示条。

   为什么要重试：刚建出来的标签页有时候还没完成 NTP 的提交，
   第一次 tabs.update 会被忽略，必须过一会儿再看一眼。 */

const HOME = chrome.runtime.getURL("index.html");

/* 两种写法都认：chrome://newtab/ 与 chrome://new-tab-page/ */
const NEW_TAB = [/^chrome:\/\/newtab\/?([?#]|$)/i, /^chrome:\/\/new-tab-page\/?([?#]|$)/i];
const MAX_TRIES = 4;
const RETRY_DELAY = 450;

const isNewTab = (url) => Boolean(url) && NEW_TAB.some((pattern) => pattern.test(url));
const isNewTabTab = (tab) => isNewTab(tab?.pendingUrl || tab?.url || "");

const tries = new Map();

function goHome(tabId, url) {
  if (!tabId || !isNewTab(url)) return;
  const count = tries.get(tabId) || 0;
  if (count >= MAX_TRIES) return;
  tries.set(tabId, count + 1);

  chrome.tabs.update(tabId, { url: HOME }).catch(() => {
    /* 标签页已关闭或不允许导航时忽略 */
  });

  setTimeout(() => {
    chrome.tabs.get(tabId)
      .then((tab) => {
        if (isNewTabTab(tab)) goHome(tabId, "chrome://newtab/");
        else tries.delete(tabId);
      })
      .catch(() => tries.delete(tabId));
  }, RETRY_DELAY);
}

chrome.tabs.onCreated.addListener((tab) => {
  goHome(tab.id, tab.pendingUrl || tab.url);
});

chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
  goHome(tabId, changeInfo.url || tab.pendingUrl || tab.url);
});

chrome.tabs.onRemoved.addListener((tabId) => tries.delete(tabId));
