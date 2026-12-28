# 页间 · Yejian

一个可以离线使用的中文个人书架。先记下谁推荐了这本书、为什么想读，准备好了再把它加入书架，给它留出一段时间。

**[下载 Windows 桌面版](https://github.com/zhangge11/yejian-bookshelf/releases/latest/download/yejian-windows-x64.zip)** · [下载单文件网页版](https://github.com/zhangge11/yejian-bookshelf/releases/latest/download/yejian.html) · [版本记录](https://github.com/zhangge11/yejian-bookshelf/releases) · [报告问题](https://github.com/zhangge11/yejian-bookshelf/issues)

![冬夜，读者和白猫在木屋前看书，远处是雪山和湖面的灯火](assets/scenery/winter-night.webp)

## 从第一本书开始

两个版本都内置书目、脚本和插图，无需注册，断网也能使用。

- **Windows 桌面版**　把 ZIP 完整解压到一个固定文件夹，双击 `页间.exe`，保留旁边的 `runtime` 文件夹。适用于配有 .NET Framework 4.8 和 Microsoft Edge WebView2 运行时的 Windows 10 或 11 x64。程序未做代码签名，请从本仓库下载或按下方步骤自行构建。
- **单文件网页版**　用浏览器打开 `yejian.html`。换版本、移动文件或换浏览器前，请先到「书单管理」保存一份完整备份。
- **从旧版迁入**　在原版导出完整 JSON 备份。在新版选择「书单管理 → 从备份恢复」并核对数量。确认后会替换当前书单。两版数据独立保存，互相迁移时也可以用这个方法。

1. 在 **好书推荐** 中按分类浏览 48 本书，或点「添加推荐」记下朋友的书单。想读哪一本，就点「加入书架」。
2. 在 **我的书架** 中标为「想读」「在读」或「已读」。打开书籍详情可以换封面、输入新分类、记录读到哪一页。也可以直接添加自己的书。
3. 在 **阅读计划** 中可以自定日期和目标，或使用「慢读计划」每本安排两周。点书名旁的「加入书架」可直接收藏一本，勾选多本后点「仅加入书架」可以批量收藏，无需填写日期。保存计划也会自动将书放进书架。点计划卡片上的「已在书架」可直接找到这本书。
4. 在 **阅读足迹** 中翻阅日历，点某一天补记阅读，按年份查看读完的书、时长和分类。年度目标可以留空。打开「摘录本」可以搜索书评和金句、随机回顾或复制带出处的文字。

例如，想在周末读《时间简史》，可以把目标写成「读完关于黑洞的章节，记下一个还没想明白的问题」。以后搜「黑洞」也能找回这项计划。

## 读到哪儿，记到哪儿

点封面或书名打开详情，也可以在书籍的「⋯」菜单里选「阅读记录」。

- **记进度**　填页码或百分比，也可以只填时长和随手记。输入总页数、页码并安排阅读计划后，可以看到按剩余天数估算的每日页数。
- **计时**　开始阅读后可以暂停、继续、收起计时器。未暂停时，关掉页面或窗口仍会累计时间。点「结束并记录」，核对时长再保存。
- **读完和重读**　手填读完日期，时分可选。保存后会加入书架并标为「已读」。点「开始重读」会保留之前的时间和手记，开启新一轮进度。年度已读数量按有读完日期的书籍去重。
- **写书评**　每本书有一篇可以反复编辑的书评，和原有的阅读笔记分开保存。
- **摘录金句**　一本书可以放多条摘录，按需注明页码或章节。点摘录旁的「编辑」可修改或删除这一条。

在搜索框里输入书评或金句中的几个字、页码或章节，就能找到对应的书。选「最近读完」可以按记录的读完时间倒序浏览。金句和年度回顾可生成三种风格的 PNG 卡片，保存前可预览。

## 整理书架

- 每本书都能收藏，添加标签和个人星级。推荐书目的星级表示阅读难度，个人评分单独保存。用「更多筛选」缩小范围，或者点「抽本书」挑一本读。
- 在「书单管理 → 批量添加」里粘贴多行书名。用竖线分隔书名、作者和分类，也可以从表格粘贴三列。先预览再确认。
- 彻底移出书单的书可以在「回收站」恢复。若同一本仍在推荐里，直接从推荐重新加入即可。
- 点击书架横幅上的统计数字可筛选书籍。风景旁的箭头可精简横幅。悬停在封面上可直接记进度、计时、查看详情。有多本在读时可以在「继续阅读」右侧切换。
- 右上角齿轮可设置外观和管理备份。横幅和风景偏好保存在当前设备，桌面版的原生标题栏会在系统支持时随风景变色。
- 按 `Ctrl + K` 或 `/` 聚焦搜索，按 `Esc` 清空并退出。编辑书评时按 `Ctrl + Enter` 保存。桌面版还支持 `Ctrl + 1` 至 `Ctrl + 4` 切换栏目、`Ctrl + N` 添加和 `Ctrl + S` 保存当前编辑。

## 四季风景

春樱、夏荷、秋枫、冬雪各有清晨、白天和夜晚三幅插画。默认跟随设备的本地时间，每年 3、6、9、12 月的第一天换季，每天 05:00、11:00、18:00 换景。夜晚还会切换成深色界面。

| 春樱 · 清晨 | 夏荷 · 白天 | 秋枫 · 夜晚 |
| --- | --- | --- |
| ![春日湖畔](assets/scenery/spring-morning.webp) | ![夏日荷塘](assets/scenery/summer-day.webp) | ![秋夜枫树](assets/scenery/autumn-night.webp) |

点横幅左上角的季节名称，就能固定一幅风景，或选回最初的「树下读书」。想恢复自动换景，点「跟随时间」。取消勾选「页边装饰」可以隐藏枝叶、星点和远山。外观偏好单独保存在当前浏览器，不随书单备份迁移。

## 保存与换设备

页间没有云同步。全新下载的安装包只含程序和内置书目。完整备份中有个人文字和封面，请妥善保管。

- **桌面版**　从「书单管理 → 打开数据目录」进入 `%LOCALAPPDATA%\Yejian\Library`。书单保存在 `library.json`。已有书单每天首次更改前和导入前会自动备份，`Backups` 目录保留最近 30 份。可在「自动备份」里选择历史版本恢复。旧备份中可能仍有已删除的记录。升级时先退出程序，再完整解压新版。
- **网页版**　数据保存在当前浏览器的 `localStorage`。清理浏览器数据、使用隐私模式、移动或重命名本地文件都可能影响记录。浏览器空间有限，大量封面可能使保存失败。若浏览器限制本地文件存储，可使用下方的本地服务器。
- **完整备份 JSON**　包含书目、封面、书评、金句、笔记、各轮阅读记录、计划、年度目标和回收站。可读入 v1 至 v4 备份，新导出的 v4 文件需要 2.0 或更新版本。建议定期另存到其他磁盘。书评和金句草稿只在原设备暂存，最近 30 天内最多 24 份。草稿、未保存的计时和外观偏好不会导出。
- **其他导出**　CSV 书目表格、Markdown 阅读手记和 ICS 阅读计划可导入相应应用。恢复整套数据请使用完整备份。

## 从源码运行

下载并解压源码，保留文件夹结构，双击根目录的 `index.html` 即可。也可以用本地静态服务器预览，在项目根目录运行以下命令。

```sh
python -m http.server 8000 --bind 127.0.0.1
```

然后访问 [本地书架](http://127.0.0.1:8000/)。自行部署到静态站点时，保留 `index.html`、`src/` 和 `assets/` 的相对位置即可。

## 开发与测试

应用使用原生 HTML、CSS 和 JavaScript。测试与单文件打包需要 Node.js 18 或更高版本，均仅使用 Node.js 内置模块，无需运行 `npm install`。

```sh
git clone https://github.com/zhangge11/yejian-bookshelf.git
cd yejian-bookshelf
node --test
node scripts/build.mjs
```

构建结果位于 `dist/yejian.html`。修改源码后重新构建即可。

在 Windows x64 的 PowerShell 中运行下列命令，可构建桌面版。首次构建需联网下载指定版本的 WebView2 SDK。脚本校验压缩包哈希及 Microsoft DLL 签名，使用系统 .NET Framework 编译器，默认缓存目录为 `$HOME\Downloads\yejian-build`，可用 `-Cache` 指定其他位置。

```powershell
.\desktop\Build.ps1
.\desktop\Build.ps1 -TestRun
& '.\dist\windows-tests\页间.exe' | Out-Null
& '.\dist\windows-tests\页间.exe' | Out-Null
Get-Content '.\dist\windows-tests\TestData\verified.txt'
```

正式版位于 `dist\windows-x64`。上面的测试程序单独存放在 `dist\windows-tests`，连续运行两次分别验证保存和重启后的读取。它只使用自己的 `TestData` 文件夹。测试还覆盖 13 种风景和标题栏联动、横幅偏好、图片和备份导出、自动备份数量限制、恢复及撤销。系统不支持自定义标题栏配色时，窗口保留原生配色。

| 文件 | 用途 |
| --- | --- |
| [src/catalog.js](src/catalog.js) | 内置书目、分类、推荐理由和封面编号 |
| [src/library.js](src/library.js) | 数据校验、旧备份迁移、筛选排序和日期计算 |
| [src/app.js](src/app.js) | 页面交互、表单、本地保存和备份 |
| [src/reading.js](src/reading.js) · [src/files.js](src/files.js) | 阅读进度、计划估算、统计、备份检查和导出格式 |
| [src/reader-ui.js](src/reader-ui.js) · [src/sessions.js](src/sessions.js) · [src/organizer.js](src/organizer.js) | 书架、计时、重读、整理和恢复 |
| [src/trail.js](src/trail.js) · [src/posters.js](src/posters.js) | 阅读日历、年度回顾、摘录本和图片 |
| [src/bookshelf.js](src/bookshelf.js) | 书架筛选、横幅偏好、在读切换与封面操作 |
| [assets/tokens.css](assets/tokens.css) | 季节配色、材质、字体、圆角与动效 |
| [desktop/](desktop/) | Windows 窗口、文件存储、图标、构建和启动测试 |
| [src/landscape.js](src/landscape.js) | 季节和时段计算、风景选择与外观偏好 |
| [assets/](assets/) | 响应式样式、四季插画、页边装饰和书封 |
| [scripts/build.mjs](scripts/build.mjs) | 把样式、脚本、图片和许可证写入一个 HTML 文件 |
| [test/](test/) | 自动化测试 |

## 参与改进

欢迎通过 [Issues](https://github.com/zhangge11/yejian-bookshelf/issues) 推荐新书、反馈问题，也欢迎提交 Pull Request。请使用示例数据复现问题，避免上传真实备份和私人笔记。提交前请阅读 [贡献指南](CONTRIBUTING.md)。

本项目采用 [MIT 许可证](LICENSE)。桌面版随附的 Microsoft WebView2 组件适用各自的许可条款，见发行包中的 `runtime` 文件夹。横幅和示意书封由 AI 生成，封面仅用于识别书目。项目不提供书籍正文或电子书下载。
