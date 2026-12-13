# 页间 · Yejian

一个可以离线使用的中文个人书架。先记下谁推荐了这本书、为什么想读，准备好了再把它加入书架，给它留出一段时间。

**[下载单文件版](https://github.com/zhangge11/yejian-bookshelf/releases/latest/download/yejian.html)** · [查看版本记录](https://github.com/zhangge11/yejian-bookshelf/releases) · [报告问题](https://github.com/zhangge11/yejian-bookshelf/issues)

![冬夜，读者和白猫在木屋前看书，远处是雪山和湖面的灯火](assets/scenery/winter-night.webp)

## 从第一本书开始

用浏览器打开下载的 `yejian.html`。所有脚本、样式和插图都在这一个文件里，无需注册、安装或联网。

1. 在 **好书推荐** 中按分类浏览 48 本书，或点「添加推荐」记下朋友的书单。推荐会留在这里，点「加入书架」才会出现在个人书架。
2. 在 **我的书架** 中标为「想读」「在读」或「已读」。打开书籍详情可以换封面、输入新分类、记录读到哪一页。也可以直接添加自己的书。
3. 在 **阅读计划** 中可以自定日期和目标，或使用「慢读计划」每本安排两周。点书名旁的「加入书架」可直接收藏一本，勾选多本后点「仅加入书架」可以批量收藏，无需填写日期。保存计划也会自动将书放进书架。点计划卡片上的「已在书架」可直接找到这本书。

例如，想在周末读《时间简史》，可以把目标写成「读完关于黑洞的章节，记下一个还没想明白的问题」。以后搜「黑洞」也能找回这项计划。

## 四季风景

春樱、夏荷、秋枫、冬雪各有清晨、白天和夜晚三幅插画。默认跟随设备的本地时间，每年 3、6、9、12 月的第一天换季，每天 05:00、11:00、18:00 换景。夜晚还会切换成深色界面。

| 春樱 · 清晨 | 夏荷 · 白天 | 秋枫 · 夜晚 |
| --- | --- | --- |
| ![春日湖畔](assets/scenery/spring-morning.webp) | ![夏日荷塘](assets/scenery/summer-day.webp) | ![秋夜枫树](assets/scenery/autumn-night.webp) |

点横幅左上角的季节名称，就能固定一幅风景，或选回最初的「树下读书」。想恢复自动换景，点「跟随时间」。取消勾选「页边装饰」可以隐藏枝叶、星点和远山。外观偏好单独保存在当前浏览器，不随书单备份迁移。

## 保存与换设备

页间使用当前浏览器的 `localStorage`。应用没有后台服务、数据分析脚本或云同步功能。把 HTML 发给朋友，只会分享程序和内置书目。

- **备份**　在「书单管理」里选择「导出完整备份」。JSON 文件包含个人笔记、推荐来源、计划和上传的封面，请妥善保存。
- **恢复**　在新设备或浏览器上打开页间，选择「从备份恢复书单」。确认后会替换当前书单，建议先备份。支持 v1 和 v2 两种数据格式。
- **注意**　清理浏览器数据、使用隐私模式、移动或重命名本地文件都可能影响记录。不同浏览器对本地文件存储的处理有差异。若浏览器限制本地存储，可使用下方的本地服务器。上传大量封面也可能用完存储空间。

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

| 文件 | 用途 |
| --- | --- |
| [src/catalog.js](src/catalog.js) | 内置书目、分类、推荐理由和封面编号 |
| [src/library.js](src/library.js) | 数据校验、旧备份迁移、筛选排序和日期计算 |
| [src/app.js](src/app.js) | 页面交互、表单、本地保存和备份 |
| [src/landscape.js](src/landscape.js) | 季节和时段计算、风景选择与外观偏好 |
| [assets/](assets/) | 响应式样式、四季插画、页边装饰和书封 |
| [scripts/build.mjs](scripts/build.mjs) | 把样式、脚本、图片和许可证写入一个 HTML 文件 |
| [test/](test/) | 自动化测试 |

## 参与改进

欢迎通过 [Issues](https://github.com/zhangge11/yejian-bookshelf/issues) 推荐新书、反馈问题，也欢迎提交 Pull Request。请使用示例数据复现问题，避免上传真实备份和私人笔记。提交前请阅读 [贡献指南](CONTRIBUTING.md)。

本项目采用 [MIT 许可证](LICENSE)。横幅和示意书封由 AI 生成，封面仅用于识别书目。项目不提供书籍正文或电子书下载。
