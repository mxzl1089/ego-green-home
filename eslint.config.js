/* ESLint flat config：只开抓真实 bug 的规则，不开风格规则。
   不额外引入 globals 依赖，只声明本扩展实际用到的浏览器 / Chrome / Node 全局变量。 */

const BROWSER_GLOBALS = {
  window: "readonly",
  document: "readonly",
  location: "readonly",
  navigator: "readonly",
  localStorage: "readonly",
  indexedDB: "readonly",
  console: "readonly",
  fetch: "readonly",
  setTimeout: "readonly",
  clearTimeout: "readonly",
  setInterval: "readonly",
  clearInterval: "readonly",
  requestAnimationFrame: "readonly",
  cancelAnimationFrame: "readonly",
  atob: "readonly",
  btoa: "readonly",
  URL: "readonly",
  URLSearchParams: "readonly",
  Blob: "readonly",
  Image: "readonly",
  Event: "readonly",
  CustomEvent: "readonly",
  Node: "readonly",
  Element: "readonly",
  HTMLElement: "readonly",
  DOMPoint: "readonly",
  CSSStyleSheet: "readonly",
  OffscreenCanvas: "readonly",
  createImageBitmap: "readonly",
  innerWidth: "readonly",
  innerHeight: "readonly",
};

const CHROME_GLOBALS = {
  chrome: "readonly",
};

const NODE_GLOBALS = {
  console: "readonly",
  process: "readonly",
  URL: "readonly",
  URLSearchParams: "readonly",
  setTimeout: "readonly",
  clearTimeout: "readonly",
};

const BUG_RULES = {
  "getter-return": "error",
  "no-class-assign": "error",
  "no-cond-assign": "error",
  "no-const-assign": "error",
  "no-constant-condition": ["error", { checkLoops: false }],
  "no-dupe-args": "error",
  "no-dupe-keys": "error",
  "no-duplicate-case": "error",
  "no-ex-assign": "error",
  "no-func-assign": "error",
  "no-import-assign": "error",
  "no-loss-of-precision": "error",
  "no-obj-calls": "error",
  "no-redeclare": "error",
  "no-self-assign": "error",
  "no-setter-return": "error",
  "no-shadow-restricted-names": "error",
  "no-sparse-arrays": "error",
  "no-undef": "error",
  "no-unexpected-multiline": "error",
  "no-unreachable": "error",
  "no-unsafe-finally": "error",
  "no-unsafe-negation": "error",
  "no-unused-vars": ["error", { argsIgnorePattern: "^_", caughtErrors: "none" }],
  "use-isnan": "error",
  "valid-typeof": "error",
};

export default [
  {
    ignores: ["tools/**", "docs/**", "node_modules/**"],
  },
  {
    files: ["**/*.js", "**/*.mjs"],
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: "module",
      globals: { ...BROWSER_GLOBALS, ...CHROME_GLOBALS },
    },
    rules: BUG_RULES,
  },
  {
    /* 经典脚本（非 ESM）：service worker、content script 与首屏防闪脚本 */
    files: [
      "background.js",
      "content.js",
      "settings.js",
      "js/theme-init.js",
      "plugins/bili-subs/formats.js",
      "plugins/bili-subs/core.js",
      "plugins/bili-subs/content.js",
    ],
    languageOptions: {
      sourceType: "script",
    },
  },
  {
    files: ["tests/**/*.mjs", "eslint.config.js"],
    languageOptions: {
      sourceType: "module",
      globals: NODE_GLOBALS,
    },
  },
];
