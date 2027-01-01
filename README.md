# tradebook
## 速度与缓存

- 再次打开时先显示本机副本（`local.js`，存在浏览器 IndexedDB，退出账户即删除），再到云端核对版本。核对前的修改会排队，核对后才写入云端；云端有新内容时按记录合并。
- `sw.js` 把网站文件留在本机，后台检查更新，新版本文件全部下载完才切换，并提示「新版本已就绪」。
- 修改任何脚本、样式、字体或图标后，运行 `node tools/stamp.mjs` 更新文件版本号，否则用户仍会看到旧文件。`node --test tests/*.cjs` 会检查是否漏做。

## 字体

苹果设备直接使用系统字体。其他设备用 `inter.woff2`（Inter）和 `heiti.woff2`（Noto Sans SC，只保留标题用字），两者均为 SIL Open Font License 1.1。
新增标题里出现新汉字时，需要把这些字补进 `heiti.woff2`，否则会回退到系统黑体。
