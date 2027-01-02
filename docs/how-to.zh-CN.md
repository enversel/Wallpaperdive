# Wallpaperdive 使用指南

[한국어](../How%20to.md) · [English](how-to.en.md) · **简体中文** · [日本語](how-to.ja.md)

[返回 Wallpaperdive 📖](../README.zh-CN.md)

> 截图来自旧版韩语界面。最新源码会识别 Windows 显示语言，并支持在启动器或编辑器顶部的地球图标菜单中切换语言。已发布的 v0.1.0 安装包仍是旧版本。

> **v0.1.0 正式安装版：** 运行 [Wallpaperdive-Setup.exe](https://github.com/enversel/Wallpaperdive/releases/latest/download/Wallpaperdive-Setup.exe) 安装后打开启动器。首次启动需要联网。下方截图为早期开发版启动器；新安装版的“检查更新”（업데이트 확인）会打开官方发布页面。CLI 需要另行安装并登录；如使用 npm，请确保 Windows 命令提示符可调用 Node.js/npm。Gemini 和 Antigravity 等服务的独立认证配置请参阅[服务设置（韩语）](PROVIDERS.md)。

## 0. 无需 AI，立即体验

无需 AI 账号、安装 CLI 或下载模型，即可体验内置示例。首次启动仍需要联网安装依赖包并构建编辑器。

1. 在启动器中点击**运行（실행）**。首次启动且没有已保存项目时，会自动打开**夕阳海岸（노을빛 해안선）**示例。如已有项目，请点击顶部的项目名称，选择**创建示例（샘플 생성）**。
2. 打开**预览（미리보기）**，欣赏移动的云朵、太阳和星光效果；左键单击画面前景的铁轨和电线杆，可看到光粒子迸发效果。
3. 按 `Esc` 关闭预览，选择**导出（내보내기）→ 导出到专用文件夹（전용 폴더에 내보내기）**，打开生成的文件夹。
4. 将该专用文件夹中的 `index.html` 拖入 Wallpaper Engine 的 **Wallpaper Editor → Create Wallpaper**。检查文件列表后点击 **OK**，再依次使用 **File → Save** 和 **File → Apply Wallpaper**。请将所有导出文件保存在同一文件夹中。

如需使用 AI 自动分割角色并进行骨骼绑定，请继续阅读下方步骤。

## 1. 启动器

下载分割引擎及超分辨率模型。对于自动分割功能，See-through V3 为必需模型，请根据硬件配置在两种版本（NF4 或 BF16）中选择；其余模型为可选项。

<img width="1321" height="579" alt="启动器中的模型下载选项" src="https://github.com/user-attachments/assets/cb17c916-892c-4ff4-86c3-0d9667986865" />

随后检查更新，并点击运行（실행）。

---

## 2. CLI 连接界面

请根据所使用的 AI 服务，选择并执行相应的 Windows 命令行安装和登录命令。

1. Codex CLI

   ```cmd
   npm install -g @openai/codex@latest
   codex login
   codex login status
   ```

2. Google Antigravity CLI（个人用户）

   ```cmd
   curl -fsSL https://antigravity.google/cli/install.cmd -o install.cmd && install.cmd && del install.cmd
   ```

   然后打开新的 CMD：

   ```cmd
   agy --version
   agy
   ```

3. Anthropic Claude Code

   ```cmd
   npm install -g @anthropic-ai/claude-code@latest
   claude auth login
   claude auth status
   ```

目前已验证 Codex CLI 可以正常工作；其他服务仍需进行真实用户账号连接测试。

---

## 3. 添加角色后进行自动分割

<img width="671" height="922" alt="添加角色素材" src="https://github.com/user-attachments/assets/66bc8dd5-9aa4-447d-8d55-e58e25bde7f0" />

<img width="1081" height="726" alt="角色制作界面" src="https://github.com/user-attachments/assets/cd1ef492-afb9-4b10-a8f9-80aa57e0946f" />

<img width="1115" height="787" alt="自动绑定入口" src="https://github.com/user-attachments/assets/3b76ed8d-785c-4dc7-967d-8716ca7e237e" />

1. 点击打开（`열기`），可以载入之前的编辑进度或 PSD 文件，继续制作。
2. 点击创建（`만들기`），进入自动分割界面。

<img width="1119" height="788" alt="分割引擎、参数及分辨率设置" src="https://github.com/user-attachments/assets/780806c6-12a0-4301-b2a5-b72f0cbbb34a" />

选择分割引擎，然后根据显卡性能选择相应的参数及分辨率。

如有特殊要求，可填入文本框（此内容不会发送给分割引擎，而是发送给推理 AI）。

启动 See-through（See-through 시작）。

以 RAM 16GB / RTX 3060 12GB 为例，1024 分辨率运行耗时约 12 分钟。实际耗时取决于原图大小及复杂度。

---

## 4. 编辑器界面

<img width="1499" height="906" alt="图层与套索、遮挡蒙版编辑器" src="https://github.com/user-attachments/assets/2a10a044-2954-4191-b5d8-19e9e738db2f" />

1. 图层列表（可以调整顺序或创建新图层）。
2. 套索编辑：
   - 左键单击：创建新节点。
   - 拖动节点：移动节点。
   - 拖动线段：在两个节点之间插入新节点。
   - 右键单击节点：删除该节点。
3. 遮挡区域：如关节内部，以及被裙子、头发等前方图层遮挡的所有区域（大部分会根据上层图层自动生成）。
4. 如需把双臂、眼睛、腿部等拆分成独立图层，可通过鼠标点击选择区域。
5. 保存当前编辑进度。
6. 进入复原界面。

<img width="923" height="838" alt="拆分图层并编辑节点后得到独立的腿部图层" src="https://github.com/user-attachments/assets/fce87cee-f3b4-4f25-b7af-1f89b4f5e9dc" />

*拆分图层并移动节点，生成独立的腿部图层。*

---

## 5. 检查复原结果

<img width="1106" height="782" alt="原图、部件复原结果及部件列表" src="https://github.com/user-attachments/assets/81bb3cf9-23d2-44c6-acfb-678b340f5fa8" />

左侧为原始图片，右侧为复原后的部件或合成效果；可通过下方的部件列表逐一检查。

如果对某个部件不满意，可以仅针对该部件进行进一步复原（需要连接支持图像生成的 CLI）。

---

## 6. 后续操作

检查并确认超分辨率处理结果。

<img width="1098" height="744" alt="超分辨率处理前后对比" src="https://github.com/user-attachments/assets/827ac5c1-ae06-4d9e-b540-50247f81c065" />

之后，可以向 DIVE 聊天提出以下自然语言请求（需要连接推理模型）：

- “帮我制作闭眼表情并与现有角色绑定。”
- “帮我按照这个要求制作 Idle 待机动画。”
- “制作一个 head_react 动画，让角色在脸部被点击时闭上眼睛。”

<img width="1611" height="931" alt="通过 DIVE 聊天制作角色表情及动画" src="https://github.com/user-attachments/assets/a8d06225-f69a-40e4-bc36-bf2d78737d70" />

https://github.com/user-attachments/assets/e4a14a6d-be0c-4e8b-8123-cfcac7684321

向 DIVE 聊天或 AI 助手提出生成所需背景的请求，检查结果后确认。

<img width="1603" height="912" alt="生成并确认壁纸背景" src="https://github.com/user-attachments/assets/a092f3ee-76b9-4249-8264-59f47918abdc" />

确认预览效果后，导出壁纸。

<img width="1603" height="936" alt="完成的交互式壁纸预览" src="https://github.com/user-attachments/assets/cc57beda-1bfc-4b87-9312-c3875864c3b1" />
