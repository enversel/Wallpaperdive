<p align="center">
  <img src="docs/wallpaperdive-logo.svg" alt="Wallpaperdive 标志" width="120" height="120" />
</p>
<h1 align="center">Wallpaperdive</h1>
<p align="center">
  <strong>让你的插画动起来。</strong><br/>
  从一张图片开始的 AI 交互式壁纸制作工作室
</p>

<p align="center">
  <a href="README.md">한국어</a> · <a href="README.en.md">English</a> · <strong>简体中文</strong> · <a href="README.ja.md">日本語</a>
</p>

<p align="center">
  <a href="https://github.com/enversel/Wallpaperdive/releases/latest/download/Wallpaperdive-Setup.exe"><img alt="下载 Windows 安装程序" src="https://img.shields.io/badge/Download-Windows%20Setup-087CD1?style=for-the-badge&logo=windows&logoColor=white"/></a>
  <a href="docs/how-to.zh-CN.md"><img alt="使用指南" src="https://img.shields.io/badge/%E4%BD%BF%E7%94%A8%E6%8C%87%E5%8D%97-Guide-43C6AC?style=for-the-badge"/></a>
</p>
<p align="center">
  <a href="https://github.com/enversel/Wallpaperdive/releases"><img alt="GitHub 发布版本" src="https://img.shields.io/github/v/release/enversel/Wallpaperdive?label=Release&color=43C6AC"/></a>
  <img alt="Windows 10/11 x64" src="https://img.shields.io/badge/Windows-10%20%2F%2011%20x64-0078D4"/>
  <a href="LICENSE"><img alt="MIT 许可证" src="https://img.shields.io/badge/License-MIT-7ECF88"/></a>
  <img alt="界面语言：10 种（源码预览）" src="https://img.shields.io/badge/UI-10%20languages-5B6270"/>
</p>

<p align="center">
  <a href="docs/how-to.zh-CN.md">📖 使用指南</a> ·
  <a href="https://github.com/enversel/Wallpaperdive/releases">📦 发布版本及安装程序</a> ·
  <a href="https://github.com/enversel/Wallpaperdive/issues">💬 问题反馈与功能建议</a>
</p>

<p align="center">
  <img src="https://github.com/user-attachments/assets/cc57beda-1bfc-4b87-9312-c3875864c3b1" alt="使用 Wallpaperdive 制作的交互式动态角色壁纸示例" width="900"/>
</p>

## 什么是 Wallpaperdive？

Wallpaperdive 是一款免费的开源 Windows 制作工具。你可以直接编辑插画，为角色添加骨骼绑定、各种动作和交互效果，从而制作 **Wallpaper Engine 的 Web 壁纸**。

你可以按需将本地编辑器连接到 AI 服务，自定义图片及动作，并检查生成结果。完成的壁纸将导出为独立的 HTML 项目，播放时不需要 Node.js、AI 账号或互联网连接。

> **多语言界面（源码预览）：** 当前源码支持 10 种界面语言，自动识别 Windows 显示语言，也可以在顶部的地球图标菜单中切换。启动器与编辑器共享语言设置。已发布的 v0.1.0 安装包及指南截图可能仍为旧版韩语界面，部分高级诊断和动态提示可能保留英语或韩语原文。

## 主要功能

|  | 功能 | 说明 |
| :---: | :--- | :--- |
| 🧩 | **STR 自动分割与复原** | 使用 See-through V3 分割角色部位，复原被遮挡区域。支持原图坐标编辑、图层顺序调整、套索和遮挡蒙版编辑，以及 WPDL、PSD 格式保存 |
| 🦴 | **OpenBone 自动绑定** | 2D 骨骼、网格、逆向运动学（IK）、待机（Idle）及点击、悬停动画。自然语言生成的方案经用户确认后应用 |
| 💬 | **DIVE 聊天** | 使用自然语言请求制作动作、表情和素材，检查生成结果后应用；连接用户选择的 AI 服务 |
| 🔍 | **纹理超分辨率** | 支持 Real-CUGAN 2× 和 Real-ESRGAN Anime 6B，提供处理前后对比，并保持原始坐标 |
| ✨ | **交互式壁纸** | 指针响应、自定义图片漂浮效果（如爱心），以及雨、雪、星星、时钟、视差效果 |
| 📦 | **保存与导出** | 项目备份、OpenBone 素材包，以及适用于 Wallpaper Engine 的独立 Web 项目导出 |

手动编辑图片、制作关键帧、添加效果和导出不需要 AI 账号。

<details>
<summary>编辑器截图</summary>

![Wallpaperdive 中的夕阳海岸编辑界面](docs/studio.png)

</details>

## 快速开始

### 1. 安装

[**下载 Wallpaperdive-Setup.exe**](https://github.com/enversel/Wallpaperdive/releases/latest/download/Wallpaperdive-Setup.exe)

- 支持 Windows 10/11 x64，推荐使用最新版 Edge 或 Chrome。
- 安装程序包含 Node.js/npm 运行环境，运行编辑器无需单独安装 Node.js 或 Git。
- 首次运行时，需要连接互联网以安装依赖包并构建程序。
- 自动分割、超分辨率所需的模型可通过启动器下载至指定位置。

安装程序默认创建 `%LOCALAPPDATA%\Programs\Wallpaperdive` 文件夹，也可指定新的安装位置。安装完成后，请运行 **WallpaperdiveLauncher.exe**。安装版的新版本可从[发布页面](https://github.com/enversel/Wallpaperdive/releases)获取。

### 无需 AI，立即体验

无需 AI 账号、安装 CLI 或下载模型，即可体验内置示例。首次启动仍需要联网安装依赖包并构建编辑器。

1. 在启动器中点击**运行（실행）**。首次启动且没有已保存项目时，会自动打开**夕阳海岸（노을빛 해안선）**示例。如已有项目，请点击顶部的项目名称，选择**创建示例（샘플 생성）**。
2. 打开**预览（미리보기）**，欣赏移动的云朵、太阳和星光效果；左键单击画面前景的铁轨和电线杆，可看到光粒子迸发效果。
3. 按 `Esc` 关闭预览，选择**导出（내보내기）→ 导出到专用文件夹（전용 폴더에 내보내기）**，打开生成的文件夹。
4. 将该专用文件夹中的 `index.html` 拖入 Wallpaper Engine 的 **Wallpaper Editor → Create Wallpaper**。检查文件列表后点击 **OK**，再依次使用 **File → Save** 和 **File → Apply Wallpaper**。请将所有导出文件保存在同一文件夹中。

### 2. 设置 AI 和模型（可选）

- 自动分割角色需要 See-through V3 的 NF4 或 BF16 模型，请根据电脑配置及可用存储空间选择。
- 通过 **CLI 连接（CLI 연결）→ CLI 检测（CLI 탐지）** 查找已登录的 AI 并选择。若需要安装独立的 CLI，请参阅[使用指南](docs/how-to.zh-CN.md)。在 Windows 命令提示符下通过 npm 安装 CLI，须先安装可在命令行使用的 Node.js/npm。
- Codex CLI 已在实际使用中得到验证；Claude Code 和 Antigravity 等其他服务尚待进行真实账号连接测试。外部 AI 的用量及费用遵循各服务的账号及政策。
- 使用 RTX 3060 12GB 时，建议从 BF16 + group offload、1024px 分辨率开始。实际处理时间以及显存、内存需求取决于图片和运行环境。

### 3. 制作第一张壁纸

```text
导入图片
  → See-through 分割与复原
  → 在原图坐标中编辑图层
  → 检查部位及选择性复原
  → 超分辨率（可选）
  → OpenBone 绑定与动画
  → 背景、特效及交互
  → 导出至 Wallpaper Engine
```

请参阅 **[使用指南（How to）](docs/how-to.zh-CN.md)**，查看截图及详细操作步骤。

## 文档

| 文档 | 内容 |
| :--- | :--- |
| [使用指南](docs/how-to.zh-CN.md) | 从安装到制作、导出的图文指南 |
| [STR 制作指南](docs/STR.md) | 分割、复原、蒙版、WPDL/PSD |
| [AI 服务设置](docs/PROVIDERS.md) | CLI 认证、图像生成、数据传输及费用 |
| [导出指南](docs/EXPORT.md) | Wallpaper Engine Web 项目 / OpenBone |
| [测试记录](docs/TESTING.md) | 验证范围和已知限制 |
| [本地化路线图（韩语）](docs/LOCALIZATION.md) | 10 种语言的界面、AI 指令与导出支持范围 |

详细技术文档目前主要使用韩语。

<details>
<summary>面向开发者：从源代码运行</summary>

如果通过 Git 获取源代码并自行构建，需要单独安装 Git for Windows、Node.js 22.17 或更新版本以及 npm。

```cmd
git clone https://github.com/enversel/Wallpaperdive.git
cd Wallpaperdive
npm ci
npm run build
npm start
```

请在浏览器中打开 [http://127.0.0.1:4731](http://127.0.0.1:4731)。

</details>

## 首次版本发布说明

**v0.1.0 是初期公开版本。** AI 绑定及复原质量因原始图片、模型而异。我们仍在持续验证各种 Windows 实际运行环境以及外部服务的兼容性。请备份重要项目，在执行 AI 请求前确认相关内容及授权信息。

## 许可证及致谢

Wallpaperdive 的源代码遵循 [MIT 许可证](LICENSE)发布。

- [OpenBone 许可证](docs/OPENBONE-LICENSE.txt)
- [See-through 引擎与模型说明](docs/SEE-THROUGH.md)
- 外部模型、AI 服务及原始图像、素材须遵循各权利方的许可证及使用条款。模型权重不会随本仓库分发。

Wallpaperdive 独立于 Wallpaper Engine 与各 AI 服务提供方，并非其官方合作产品。

<p align="center">
  为每一个热爱让艺术动起来的人而作。<br/>
  <a href="https://github.com/enversel/Wallpaperdive/issues">欢迎留下你的反馈！</a>
</p>
