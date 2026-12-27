/* 插件清单 —— 主页唯一需要认识的插件列表。
   新增一个插件：
     1. 新建 plugins/<id>/ 放该插件自己的文件；
     2. 在下面 import 并加进 PLUGINS；
     3. 需要注入网页的，到 manifest.json 的 content_scripts 里加一条只匹配该站点的记录。
   主页其它文件（app.js / index.html / content.js / style.css）不需要改动。 */

import biliSubs from "./bili-subs/plugin.js";

export const PLUGINS = [biliSubs];
