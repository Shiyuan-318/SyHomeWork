<p align="center">
  <img src="assets/logo.png" width="96" alt="SyHomeWork Logo">
</p>

<h1 align="center">SyHomeWork</h1>

<p align="center">按科目记录作业的桌面应用，支持 Markdown、文件链接与倒计时</p>

<p align="center">
  <img src="https://img.shields.io/badge/Version-1.1.0-f78f1e" alt="Version 1.1.0">
  <img src="https://img.shields.io/badge/Platform-Windows%2010%2B-3d7eff" alt="Platform: Windows 10 and later">
  <img src="https://img.shields.io/badge/License-CC%20BY--NC--SA%204.0-2fb26b" alt="License: CC BY-NC-SA 4.0">
</p>

SyHomeWork 把每天的作业按数学、语文、英语、物理、化学、地理六个科目整理在一页里。
左侧是按时间排列的作业列表，右侧是六个科目的卡片，内容支持 Markdown，
可以把作业文件拖进对应的科目，也可以给某个科目设置倒计时。

## 截图

深色模式（跟随系统，也可以手动切换）：

![SyHomeWork 深色模式](docs/screenshots/dark.png)

浅色模式：

![SyHomeWork 浅色模式](docs/screenshots/light.png)

在科目上点击右键，可以设置倒计时：

![右键菜单中的倒计时](docs/screenshots/countdown-menu.png)

## 功能

**作业列表**

- 左侧的作业列表按创建时间从新到旧排列，顶部有搜索框，可以按标题或任意科目的内容查找作业。
- 点击列表项切换作业，双击可以修改标题，右键可以重命名或删除。
- 所有修改都会自动保存。

**科目卡片**

- 数学、语文、英语、物理、化学、地理各占一张卡片，高度由内容决定。
- 卡片自动排列，不固定成几行几列：每张卡片依次补到目前最矮的一列下方，
  某个科目内容很多时，其他卡片不会被它一起顶出画面。列数随窗口宽度变化。
- 内容不多时，卡片会适当拉伸，让各列的底部对齐、填满窗口。

**Markdown**

- 每个科目的内容都支持 Markdown，可以在「编辑」和「预览」之间切换，顶部开关可以一次切换全部科目。
- 顶部有一条所有科目共用的工具栏，点进某个科目的输入框后，工具栏就作用于这个科目，
  可以直接插入粗体、斜体、删除线、标题、引用、无序列表、有序列表、行内代码、代码块和链接。

**文件链接与倒计时**

- 把文件从资源管理器拖到某个科目里，会自动生成指向该文件的链接；在预览中点击链接即可打开文件。
- 在科目上点击右键，可以在菜单里设置倒计时。倒计时开始后，这个科目的边框会变成一圈随时间缩短的描边，
  剩余时间显示在上边框上；时间不足时变为黄色、红色，结束时提示「时间到」并发出通知。

**深色模式**

- 界面默认跟随系统的浅色或深色设置。
- 点击右上角的主题按钮，可以选择「跟随系统」「浅色」或「深色」，选择会被记住。

**作业字号**

- 作业内容的默认字号是 24px，科目名称会随字号一起放大，方便投影到教室的大屏幕上让全班看清。
- 点击右上角的「A−」「A+」可以减小或增大字号（16px 到 48px），按住 `Ctrl` 滚动鼠标滚轮也可以调整，
  点击中间的数字可以恢复默认。调整结果会被记住。
- 字号变大时卡片会自动变宽，保证每一行都能放下足够的文字。

## 下载与安装

1. 打开 [Releases 页面](https://github.com/Shiyuan-318/SyHomeWork/releases/latest)，下载 `SyHomeWork-Setup-1.1.0.exe`。
2. 双击运行安装包，按安装向导选择安装范围（仅当前用户或所有用户）和安装目录。
3. 安装完成后，可以从桌面或开始菜单的快捷方式打开 SyHomeWork。

说明：

- 支持 Windows 10 及以上版本的 64 位系统。
- 安装包没有数字签名。Windows 可能提示「已保护你的电脑」，此时点击「更多信息」，再点击「仍要运行」即可。

## 快捷键

| 快捷键 | 作用 |
| --- | --- |
| `Ctrl + N` | 新建作业 |
| `Ctrl + F` | 聚焦搜索框 |
| `Ctrl + E` | 全部科目切换编辑 / 预览 |
| `Ctrl + S` | 立即保存 |
| `Ctrl + B` / `Ctrl + I` | 加粗 / 倾斜选中的文字 |
| `Ctrl` 和 `+` / `-` / `0` | 放大 / 缩小 / 恢复整个界面 |
| `Ctrl` + 鼠标滚轮 | 调整作业字体的大小 |
| `Esc` | 清空搜索框，或退出当前输入框 |

## 数据保存位置

作业数据保存在系统提供的用户数据目录下的 `homework.json` 文件中，主题和作业字号保存在同一目录下的 `settings.json` 中：

- Windows：`C:\Users\<用户名>\AppData\Roaming\SyHomeWork\`

`homework.json` 是普通的 JSON 文本，可以直接备份，或复制到另一台电脑上使用。卸载软件时不会删除这些数据。

## 从源码运行

需要 Node.js 18 或更高版本。

```bash
git clone https://github.com/Shiyuan-318/SyHomeWork.git
cd SyHomeWork
npm install
npm start
```

如果下载 Electron 很慢或失败，可以使用镜像：

```bash
npm config set electron_mirror https://npmmirror.com/mirrors/electron/
```

## 打包安装包

```bash
npm run dist
```

生成的文件在 `dist` 目录中，安装包是 `SyHomeWork-Setup-<版本号>.exe`。打包相关的配置写在 `package.json` 的 `build` 字段中。

## 目录结构

```
SyHomeWork/
├── Logo.jpg              软件 Logo（原图）
├── assets/               由 Logo 生成的图标文件（窗口图标、界面上的 Logo）
├── docs/screenshots/     README 中使用的截图
├── src/
│   ├── main/
│   │   ├── main.js       主进程：窗口、主题、自定义 app:// 协议、数据读写、系统交互
│   │   └── preload.js    向页面暴露受控接口（window.syhw）
│   └── renderer/
│       ├── index.html    页面结构
│       ├── styles.css    样式（浅色 / 深色两套颜色）
│       ├── app.js        页面逻辑：列表、卡片、搜索、拖入文件、主题、事件绑定
│       ├── layout.js     卡片的自动排列
│       ├── subjects.js   六个科目的定义
│       ├── markdown.js   Markdown 渲染与工具栏的插入逻辑
│       ├── countdown.js  倒计时与边框倒计时
│       ├── context-menu.js 右键菜单
│       └── icons.js      图标
├── package.json
├── LICENSE
├── THIRD_PARTY_NOTICES.md
└── README.md
```

页面通过自定义的 `app://` 协议加载，渲染进程没有 Node 权限，页面设置了内容安全策略（CSP）。

## 许可证

本项目基于 [CC BY-NC-SA 4.0](LICENSE)（署名—非商业性使用—相同方式共享 4.0 国际许可协议）发布。
在遵守以下条件的前提下，你可以自由地使用、复制、修改和分享本项目，包括修改后的版本：

- **署名**：必须注明原作者（Shiyuan），保留版权声明和许可协议说明，并注明你是否修改过原作品。
- **非商业性使用**：不得将本项目用于主要目的或主要方向为获取商业利益、金钱报酬的用途。
- **相同方式共享**：如果修改了本项目并对外分享修改后的版本，必须以 CC BY-NC-SA 4.0 或与之兼容的许可协议授权分享，
  也就是二次开发后的作品需要以同样的条件公开。

完整条款以 [LICENSE](LICENSE) 中的协议原文为准，协议的中文说明见
[Creative Commons 官网](https://creativecommons.org/licenses/by-nc-sa/4.0/deed.zh-hans)。

本项目使用的第三方组件（Electron、marked、Lucide）遵循各自的许可协议，详见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。
