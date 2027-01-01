# 王之宝库

个人 Android 工具箱，内置账本、数独、扫雷、古诗文、考公答题和综测记录。也可以导入可信的单文件 HTML。应用使用 Expo SDK 57、React Native 0.86 和 WebView。

## 开始开发

建议使用 Node.js 24。仓库已包含六个内置模块的发布文件。

```sh
npm ci
npm test
npm start
```

连接 Android 设备后可用 `npm run android` 构建开发版。原生构建需要 JDK 17、Android SDK 和对应的 NDK、CMake。Windows 下进入 `android` 目录执行 `.\gradlew.bat :app:assembleRelease` 可生成本地测试包。保留仓库内的原生配置，避免用 prebuild 覆盖手工修改。

当前 Android 工程沿用仓库公开的调试签名，不能作为可信的正式发行签名。不要在仓库提交私有签名材料。更换签名会影响已安装应用的覆盖升级。

## 代码导航

| 文件或目录 | 作用 |
| --- | --- |
| `index.js`、`App.js` | 注册应用，初始化内置模块，切换列表与运行页 |
| `src/screens/AppListScreen.js` | 导入、排序、打开、删除外部模块，检查更新及回退 |
| `src/screens/ModuleViewerScreen.js` | WebView，文件读写与相机权限桥接 |
| `src/storage/moduleStore.js` | 管理模块索引、代码、备份和使用统计 |
| `src/storage/updates.js` | 通过 jsDelivr 获取版本清单，校验更新包 |
| `modules/catalog.json` | 内置模块唯一登记表 |
| `modules/<key>/` | 页面 index.html、样式 style.css、逻辑 main.js |
| `src/data/examBank.js` | 考公题库，由 tools/parse-exam.js 生成 |
| `release/`、`src/data/builtinModules.js` | 离线安装和在线更新共用的生成文件 |

## 修改并发布内置模块

1. 修改对应模块源码。新增功能时在登记表中添加唯一的英文 `key`、显示名 `name`、原始名称 `legacyName` 和正整数版本 `version`。改名只改显示名。
2. 对改动的模块递增版本号。运行 `npm run build:modules`，再运行 `npm test`。构建时会把题库写入考公页面，检查脚本语法，并计算最终 HTML 的 SHA-256。
3. 把源码和生成文件一起提交到 main。手机上打开设置检查更新。CDN 缓存可能延迟发布，若清单与内容版本不同，应用会拒绝安装，请稍后重试。
4. 长按内置模块查看版本或回退上一次在线更新。回退仅更换代码，数据结构变化需在模块内自行兼容。

从旧版升级需要先覆盖安装新版容器。旧版按名称匹配的内置模块会沿用本机 ID 和打开次数，改用已校验的内置代码。WebView 按 ID 分配独立域名，业务数据保存在本机。卸载或清除应用数据前请自行导出重要记录。

在线更新仅覆盖已登记的模块内容。增加模块、修改原生能力或容器逻辑需要重新构建应用。清单和内容来自同一 CDN，摘要校验能发现传输损坏或版本错配，不能代替独立的发布签名。

外部模块的格式、示例及调试方法见[模块开发指南](模块开发指南.md)。
