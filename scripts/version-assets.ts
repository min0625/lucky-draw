/**
 * 在 index.html 引用的檔案網址加上內容雜湊，例如 script.js?v=1a2b3c4d5e
 *
 * GitHub Pages 會讓瀏覽器快取檔案 10 分鐘，而重新整理通常只更新 index.html。
 * 若網址不變，更新後可能出現新的 HTML 搭配舊的 script.js，導致功能失效。
 */

import { CryptoHasher, file, write } from "bun";

const HTML_FILE = "index.html";
const ASSETS = ["styles.css", "script.js"];
const HASH_LENGTH = 10;

let html = await file(HTML_FILE).text();

for (const asset of ASSETS) {
  const content = await file(asset).bytes();
  const hash = new CryptoHasher("sha256")
    .update(content)
    .digest("hex")
    .slice(0, HASH_LENGTH);

  const pattern = new RegExp(
    `((?:src|href)=")${asset.replaceAll(".", "\\.")}(?:\\?v=[0-9a-f]+)?"`,
    "g"
  );
  const matches = html.match(pattern)?.length ?? 0;
  if (matches !== 1) {
    throw new Error(`${HTML_FILE} 應引用 ${asset} 一次，實際為 ${matches} 次`);
  }
  html = html.replace(pattern, `$1${asset}?v=${hash}"`);
}

await write(HTML_FILE, html);
