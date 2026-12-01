/* 存储层：统一读写 chrome.storage.local。
   非扩展环境（例如直接双击 index.html）没有 chrome.storage，这里降级成内存 + localStorage，
   调用方不用到处 try/catch。 */

const area = globalThis.chrome?.storage?.local ?? null;

function localGet(key) {
  try {
    const raw = localStorage.getItem(key);
    return raw === null ? undefined : JSON.parse(raw);
  } catch {
    return undefined;
  }
}

function localSet(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* 隐私模式等场景直接忽略，页面仍可用 */
  }
}

export async function read(key, fallback = undefined) {
  if (area) {
    try {
      const result = await area.get(key);
      /* 取到了就直接返回；取不到要继续往 localStorage 看 ——
         写入失败时 write() 会把值落到那里，这里不跟上的话就成了"写进去了但永远读不回"。 */
      if (result[key] !== undefined) return result[key];
    } catch (error) {
      console.info(`[store] 读取 ${key} 失败，使用本地兜底`, error);
    }
  }
  const value = localGet(key);
  return value === undefined ? fallback : value;
}

export async function write(key, value) {
  if (area) {
    try {
      await area.set({ [key]: value });
      return true;
    } catch (error) {
      console.info(`[store] 写入 ${key} 失败，退回本地存储`, error);
    }
  }
  localSet(key, value);
  return true;
}
