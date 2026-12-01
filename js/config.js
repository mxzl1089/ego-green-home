/* 静态数据与常量：改内容只动这一个文件 */

export const DEFAULT_GROUPS = [
  { title: "AI 助手", links: [
    { name: "DeepSeek", url: "https://chat.deepseek.com/" },
    { name: "ChatGPT", url: "https://chatgpt.com/" },
    { name: "千问", url: "https://www.qianwen.com/" }
  ] },
  { title: "科研学习", links: [
    { name: "谷歌学术", url: "https://scholar.google.com/" },
    { name: "PubMed", url: "https://pubmed.ncbi.nlm.nih.gov/" },
    { name: "arXiv", url: "https://arxiv.org/list/cs.CV/recent" },
    { name: "Web of Science", url: "https://webofscience.clarivate.cn/" },
    { name: "Semantic Scholar", url: "https://www.semanticscholar.org/" },
    { name: "知网", url: "https://www.cnki.net/" },
    { name: "DBLP", url: "https://dblp.org/" },
    { name: "IEEE Xplore", url: "https://ieeexplore.ieee.org/" },
    { name: "SpringerLink", url: "https://link.springer.com/" },
    { name: "CVPR", url: "https://cvpr.thecvf.com/" },
    { name: "MICCAI 2026", url: "https://conferences.miccai.org/2026/en/" },
    { name: "MedIA", url: "https://www.sciencedirect.com/journal/medical-image-analysis" }
  ] },
  { title: "工具资料", links: [
    { name: "Outlook 邮箱", url: "https://outlook.live.com/mail/0/" },
    { name: "GitHub", url: "https://github.com/" },
    { name: "搜狗翻译", url: "https://fanyi.sogou.com/text" },
    { name: "夸克网盘", url: "https://pan.quark.cn/" },
    { name: "Greasy Fork", url: "https://greasyfork.org/zh-CN/" },
    { name: "兰州大学", url: "https://my.lzu.edu.cn/" },
    { name: "研创赛", url: "https://cpipc.acge.org.cn/cw/hp/4" },
    { name: "具身面试", url: "https://winstonjq.github.io/embodied-interview-qa/interviews/01_basics.html" }
  ] },
  { title: "放松一下", links: [
    { name: "B站", url: "https://www.bilibili.com/" },
    { name: "必应", url: "https://cn.bing.com/" },
    { name: "Google", url: "https://www.google.com/" }
  ] }
];

export const ENGINES = {
  bing: "https://cn.bing.com/search?q=",
  baidu: "https://www.baidu.com/s?wd=",
  google: "https://www.google.com/search?q="
};

export const QUOTES = [
  "慢慢来，比较快。",
  "把重要的事，放在精力最好的时候。",
  "今天做一点，明天就轻松一点。",
  "先完成，再完美。",
  "专注一件事，就已经赢过很多分心。",
  "每一点积累，都会在某天连成线。",
  "别急，你走的每一步都算数。",
  "把复杂留给自己，把简单留给结果。",
  "开始，就是最难的那一步。",
  "安静地做，时间会替你说话。",
  "进度比速度重要。",
  "休息也是工作的一部分。",
  "少一点切换，多一点沉浸。",
  "问题写清楚，就解决了一半。",
  "今天的坚持，是明天的底气。",
  "不必耀眼，但要持续发光。",
  "做难而正确的事。",
  "先照顾好身体，再照顾好目标。",
  "把注意力放在能控制的事情上。",
  "每一次复盘，都是一次升级。",
  "方向对了，慢一点也无妨。",
  "学一点，忘一点，剩下的才是自己的。",
  "保持好奇，保持耐心。",
  "写下来，就不容易忘。",
  "做完比做好更需要勇气。",
  "给自己留一块不被打扰的时间。",
  "今天的灵感，来自昨天的积累。",
  "稳住节奏，答案会自己出现。",
  "把每一天当成一张新的草稿。",
  "慢慢生长，也会长成大树。"
];

export const STORAGE_KEYS = {
  settings: "greenHomeSettings",
  motion: "greenHomeMotion",
  theme: "greenHomeTheme",
  /* 只给首屏防闪用（同步读 localStorage），真值以 theme 为准 */
  themePaint: "greenHomeThemePaint",
  clearPrefs: "greenHomeClearPrefs"
};

/* 主题「跟随时间」的规则：白天用 light，夜里用 dark。
   想改切换点只动这两个数字；想换搭配就改成别的主题 id。
   注意 light/dark 必须是 js/theme.js 里 THEMES 存在的 id。 */
export const THEME_AUTO = {
  light: "sprout",
  dark: "dusk",
  dayStart: 7,    // 7:00 起切到 light
  nightStart: 19  // 19:00 起切到 dark
};

/* 清除数据：全部可选项都在这里登记，HTML 由这张表渲染。
   加一种清理类型 = 加一行；不用再改 index.html / clear.js。
     id       存储与勾选框的标识
     apiKeys  对应的 chrome.browsingData 字段（缓存一个选项对应两个字段）
     count    清理前数条数用；目前只认 "history" / "downloads"，其余情况一律写 null
              （想让新类型也能报条数，先在 js/clear.js 的 counters 里加同名函数） */
export const CLEAR_RANGES = [
  { hours: 0.25, label: "15 分钟" },
  { hours: 1, label: "1 小时" },
  { hours: 24, label: "24 小时" },
  { hours: 168, label: "7 天" }
];
export const CLEAR_DEFAULT_HOURS = 24;
export const CLEAR_TYPES = [
  { id: "history", label: "浏览记录", note: "地址栏和历史页里的记录", apiKeys: ["history"], count: "history", defaultOn: true },
  { id: "cookies", label: "Cookie 及其他网站数据", note: "勾了会全站退出登录", apiKeys: ["cookies"], count: null, defaultOn: false },
  { id: "cache", label: "缓存的图片和文件", note: "网页会重新下载，慢一点", apiKeys: ["cache", "cacheStorage"], count: null, defaultOn: false },
  { id: "downloads", label: "下载记录", note: "只清列表，文件还在", apiKeys: ["downloads"], count: "downloads", defaultOn: true },
  { id: "formData", label: "自动填充表单数据", note: "搜索框里以前的输入", apiKeys: ["formData"], count: null, defaultOn: true }
];

/* 天体走的航段。位置按**屏幕**给，原因有两个：
   1) 背景是 slice 裁切铺满的，viewBox 坐标在宽屏会落到屏幕外；
   2) 顶栏的空白带是按内容宽度排的 —— 用窗口比例算，换窗口就会压到「动效」开关或时钟。
   所以横向以内容区右边缘为基准往回量，竖向用距窗口顶部的像素。
     fromRight / toRight  起点、终点分别距内容区右边缘多少像素
     lowY / highY         贴地平线 / 最高点距窗口顶部的像素
   想调太阳走多宽、多高，只改这四个数，不用碰 clock.js。 */
export const SUN_ARC = {
  fromRight: 300,
  toRight: 110,
  lowY: 104,
  highY: 64,
  baseX: 1240,  // SVG 里日轮的原始圆心，用来把屏幕坐标换算成位移量
  baseY: 150
};

export const MEDIA_EXT = /\.(jpe?g|png|gif|webp|bmp|avif|mp4|webm|mov|m4v)$/i;
export const VIDEO_EXT = /\.(mp4|webm|mov|m4v)$/i;

/* 相册尺寸与交互参数，集中放这里，调手感不用翻逻辑代码 */
export const ALBUM = {
  hoverDelay: 320,     // 悬停多久铺开
  maxScale: 4,         // 滚轮最大放大倍率
  wheelSensitivity: 0.0016
};

export const cloneDefaults = () => JSON.parse(JSON.stringify(DEFAULT_GROUPS));
