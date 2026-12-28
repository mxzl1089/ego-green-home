/* 静态数据与常量：改内容只动这一个文件 */

export const DEFAULT_GROUPS = [
  { title: "AI 助手", links: [
    { name: "DeepSeek", url: "https://chat.deepseek.com/" },
    { name: "ChatGPT", url: "https://chatgpt.com/" },
    { name: "千问", url: "https://www.qianwen.com/" },
    { name: "Gemini", url: "https://gemini.google.com/app" }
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
  clearPrefs: "greenHomeClearPrefs",
  album: "greenHomeAlbum",
  /* 相册数据版本号：清空 / 重新导入后写一个时间戳。
     它本身没有内容，纯粹当广播用 —— 已打开的标签页靠 storage.onChanged 收到，
     立刻重拉清单，不用等用户手动刷新。 */
  albumRev: "greenHomeAlbumRev",
  /* 当前看到第几张：主页按方向键/拖进度条时写这里，
     其它标签页跟着跳 —— 手动翻页要同步，自动轮播不用（各页各转各的，
     否则 N 个标签页每秒互相覆盖写一次）。 */
  albumIndex: "greenHomeAlbumIndex"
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
  { id: "formData", label: "自动填充表单数据", note: "搜索框里以前的输入", apiKeys: ["formData"], count: null, defaultOn: true },
  /* 不走 browsingData：这是扩展自己的 IndexedDB，由 clear.js 调 clearAlbum() 处理。
     不受上面的时间范围影响 —— 相册没有"时间"概念，勾了就是全清。 */
  { id: "album", label: "相册照片", note: "缩略图和大图，清后要重新导入", apiKeys: [], count: null, defaultOn: false, local: "album" },
  { id: "wallpaper", label: "动态壁纸", note: "导入的背景视频，清空后恢复青芽花园", apiKeys: [], count: null, defaultOn: false, local: "wallpaper" }
];

/* 天体走的航段。位置按**屏幕**给，原因有两个：
   1) 背景是 slice 裁切铺满的，viewBox 坐标在宽屏会落到屏幕外；
   2) 顶栏的空白带是按内容宽度排的 —— 用窗口比例算，换窗口就会压到「动效」开关或时钟。
   所以横向以内容区右边缘为基准往回量，竖向用距窗口顶部的像素。
     fromRight / toRight  起点、终点分别距内容区右边缘多少像素
     lowY / highY         贴地平线 / 最高点距窗口顶部的像素
   想调太阳走多宽、多高，只改这四个数，不用碰 clock.js。 */
export const SUN_ARC = {
  fromRight: 310,
  toRight: 96,
  lowY: 92,
  highY: 54,
  baseX: 1240,  // SVG 里日轮的原始圆心，用来把屏幕坐标换算成位移量
  baseY: 150
};

export const MEDIA_EXT = /\.(jpe?g|png|gif|webp|bmp|avif|mp4|webm|mov|m4v)$/i;
export const VIDEO_EXT = /\.(mp4|webm|mov|m4v)$/i;

/* 相册的手感参数，纯代码常量，用户改不了 */
export const ALBUM = {
  hoverDelay: 160,     // 悬停多久铺开（太短会被划过误触，太长会觉得迟钝）
  maxScale: 4,         // 滚轮最大放大倍率
  wheelSensitivity: 0.0016,
  /* 存两档就够：窗口最宽 1344、展开最大 1324px，2560 的图放大约 1.9 倍仍清晰。
     原图平均 1.7MB，转成这两档合计约 240KB，差 7 倍。 */
  thumbEdge: 512,
  thumbQuality: 0.8,
  viewEdge: 2560,
  viewQuality: 0.88,

  /* ---- 资源闸门：宁可少导一张，也不能把标签页拖死 ---- */
  /* 单张上限。图片按字节限，是因为解码后的像素量事前拿不到 ——
     一张 30MB 的 JPEG 已经可能上亿像素，再大就是几 GB 的位图。 */
  maxImageBytes: 30 * 1024 * 1024,
  maxVideoBytes: 200 * 1024 * 1024,
  /* 超过这个体积的图独占解码：一张 8K 位图就占 130MB，四张并发能吃掉半 G */
  heavyBytes: 8 * 1024 * 1024,
  /* 网页注入层的图片缓存：条数和字节双限，循环一圈不用重传，也不会越攒越多 */
  cacheMax: 24,
  cacheBytes: 6 * 1024 * 1024
};

/* 相册的用户设置，存 chrome.storage，设置面板里可调 */
export const ALBUM_DEFAULT = {
  enabled: true,       // 相册总开关：关掉后缩略图和大图都不出现
  autoplay: true,
  interval: 2000,      // 毫秒
  cycleZoomed: false,  // 展开看大图时也轮播；autoplay 为 false 时它不生效
  scale: 1,            // 0.2 - 3，1 就是 136×92 的原始大小，3 是三倍（408×276）
  opacity: 1,          // 0 - 1，0 = 完全隐藏（等于关闭相册）
  /* 调透明度用哪两个键，存的是归一后的键名（见 js/keys.js）。
     默认带 Alt：裸的 [ ] 在 B 站、各家播放器里都被站点自己占着，抢不过。
     设置面板里点一下按钮再按键就能改。 */
  opacityKeys: { down: "Alt+[", up: "Alt+]" },
  /* 大图位置：null = 按图片比例自动贴右下（或贴顶）。
     { x, y } 是 0–1 的比例，按住大图拖出来的 —— 存比例而不是像素，
     换窗口 / 换屏幕时位置仍然合理，不会跑到视野外。 */
  pos: null
};

export const cloneDefaults = () => JSON.parse(JSON.stringify(DEFAULT_GROUPS));
