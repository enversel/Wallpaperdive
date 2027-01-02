<p align="center">
  <img src="docs/wallpaperdive-logo.svg" alt="Wallpaperdive logo" width="120" height="120" />
</p>
<h1 align="center">Wallpaperdive</h1>
<p align="center">
  <strong>Bring your illustrations to life.</strong><br/>
  An AI-powered interactive wallpaper studio, starting with a single illustration
</p>

<p align="center">
  <a href="README.md">한국어</a> ·
  <strong>English</strong> ·
  <a href="README.zh-CN.md">简体中文</a> ·
  <a href="README.ja.md">日本語</a>
</p>

<p align="center">
  <a href="https://github.com/enversel/Wallpaperdive/releases/latest/download/Wallpaperdive-Setup.exe"><img alt="Download Windows setup" src="https://img.shields.io/badge/Download-Windows%20Setup-087CD1?style=for-the-badge&logo=windows&logoColor=white"/></a>
  <a href="docs/how-to.en.md"><img alt="User guide" src="https://img.shields.io/badge/User%20Guide-How%20to-43C6AC?style=for-the-badge"/></a>
</p>
<p align="center">
  <a href="https://github.com/enversel/Wallpaperdive/releases"><img alt="GitHub releases" src="https://img.shields.io/github/v/release/enversel/Wallpaperdive?label=Release&color=43C6AC"/></a>
  <img alt="Windows 10/11 x64" src="https://img.shields.io/badge/Windows-10%20%2F%2011%20x64-0078D4"/>
  <a href="LICENSE"><img alt="MIT License" src="https://img.shields.io/badge/License-MIT-7ECF88"/></a>
  <img alt="UI languages: 10 (source preview)" src="https://img.shields.io/badge/UI-10%20languages-5B6270"/>
</p>

<p align="center">
  <a href="docs/how-to.en.md">📖 User guide</a> ·
  <a href="https://github.com/enversel/Wallpaperdive/releases">📦 Releases and installers</a> ·
  <a href="https://github.com/enversel/Wallpaperdive/issues">💬 Bug reports and feature requests</a>
</p>

<p align="center">
  <img src="https://github.com/user-attachments/assets/cc57beda-1bfc-4b87-9312-c3875864c3b1" alt="Example of an interactive character wallpaper created with Wallpaperdive" width="900"/>
</p>

## What is Wallpaperdive?

Wallpaperdive is a free, open-source creation tool for Windows that lets you edit illustrations, rig characters, add animations and interactions, and create **web wallpapers for Wallpaper Engine**.

Connect your choice of AI provider to the local editor, or work manually. You can refine artwork and animations and review the results before applying them. Finished wallpapers are exported as standalone HTML-based projects, so playback requires no Node.js installation, AI account, or internet connection.

> **Multilingual UI (source preview):** the current source supports ten UI language options, detects the Windows display language, and lets you switch using the globe menu. The launcher and editor share the preference. The published v0.1.0 installer and guide screenshots can still represent the earlier Korean build. Some advanced diagnostics and dynamic help retain their English or Korean original.

## Features

|  | Feature | Description |
| :---: | :--- | :--- |
| 🧩 | **Automatic STR segmentation and restoration** | Separate character parts with See-through V3 and reconstruct occluded areas; edit in original canvas coordinates, reorder layers, adjust lassos and occlusion masks, and save WPDL or PSD files. |
| 🦴 | **Automatic OpenBone rigging** | 2D skeletons, meshes, inverse kinematics (IK), idle animations, and click and hover reactions. Natural-language proposals are applied after approval. |
| 💬 | **DIVE chat** | Request movement, facial expressions, and assets in natural language using your selected AI provider. Review generated results before applying them. |
| 🔍 | **Texture upscaling** | Real-CUGAN 2× and Real-ESRGAN Anime 6B, with before-and-after previews and preservation of original coordinates. |
| ✨ | **Interactive wallpapers** | Pointer reactions, custom images that float like hearts, rain, snow, stars, clocks, and parallax effects. |
| 📦 | **Save and export** | Project backups, OpenBone asset packs, and standalone web projects for Wallpaper Engine. |

Manual image editing, keyframes, effects, and export do not require an AI account.

<details>
<summary>Editor screenshot</summary>

![Editing the sunset coast sample in Wallpaperdive](docs/studio.png)

</details>

## Getting started

### 1. Installation

[**Download Wallpaperdive-Setup.exe**](https://github.com/enversel/Wallpaperdive/releases/latest/download/Wallpaperdive-Setup.exe)

- Windows 10/11 x64; a current version of Edge or Chrome is recommended.
- The installer includes a Node.js/npm runtime. You do not need to install Node.js or Git separately to run the editor.
- An internet connection is required on the first launch to install packages and build the editor.
- Models for automatic segmentation and upscaling are downloaded separately through the launcher, to the storage location of your choice.

The installer creates the folder `%LOCALAPPDATA%\Programs\Wallpaperdive` by default. You can choose a different new folder. After installation, run **WallpaperdiveLauncher.exe**. Download future versions of the standard installer from the [Releases page](https://github.com/enversel/Wallpaperdive/releases).

### Try it without AI

You can try the built-in sample without an AI account, CLI installation, or model downloads. An internet connection is needed on the first launch to install packages and build the editor.

1. Click **Run (실행)** in the launcher. On the first launch with no saved projects, the **Sunset Coast (노을빛 해안선)** sample opens automatically. If you already have a project, click the project name at the top and select **Create sample (샘플 생성)**.
2. Open **Preview (미리보기)**, watch the moving clouds, sun, and star effects, then left-click the railway and utility poles in the foreground to see a burst of light particles.
3. Press `Esc` to close the preview. Select **Export (내보내기) → Export to dedicated folder (전용 폴더에 내보내기)** and open the generated folder.
4. Drag the dedicated folder's `index.html` into Wallpaper Engine's **Wallpaper Editor → Create Wallpaper**. Review the file list, click **OK**, then use **File → Save** and **File → Apply Wallpaper**. Keep all exported files together in that folder.

### 2. AI and model setup (optional)

- Automatic character segmentation requires either the NF4 or BF16 version of the See-through V3 model. Choose the version that suits your hardware and available disk space.
- Under **CLI Connection (CLI 연결) → Detect CLI (CLI 탐지)**, locate and select the AI provider you signed in to. Follow the [user guide](docs/how-to.en.md) if you need to install a CLI separately. Installing a CLI through npm requires Node.js/npm to be available in the regular Windows Command Prompt.
- Codex CLI has been verified in actual use. Account integration with other providers, including Claude Code and Antigravity, still requires further testing. External AI usage and charges are subject to each provider's account terms and policies.
- On an RTX 3060 with 12 GB of VRAM, we recommend starting with BF16 + group offload at 1024px. Processing time and VRAM/RAM requirements depend on the image and your system.

### 3. Make your first wallpaper

```text
Import an illustration
  → See-through segmentation and restoration
  → Edit layers in original canvas coordinates
  → Review parts and restore selected areas
  → Upscale (optional)
  → OpenBone rigging and animation
  → Add a background, effects, and interactions
  → Export to Wallpaper Engine
```

See the **[user guide](docs/how-to.en.md)** for screenshots and a detailed walkthrough.

## Documentation

| Document | Contents |
| :--- | :--- |
| [User guide](docs/how-to.en.md) | Illustrated walkthrough from installation to a finished export |
| [STR creation guide (Korean)](docs/STR.md) | Segmentation, restoration, masks, WPDL/PSD |
| [AI provider setup (Korean)](docs/PROVIDERS.md) | CLI authentication, image generation, transmission, and costs |
| [Export guide (Korean)](docs/EXPORT.md) | Wallpaper Engine web projects and OpenBone |
| [Testing records (Korean)](docs/TESTING.md) | Verification coverage and known limitations |
| [Localization roadmap (Korean)](docs/LOCALIZATION.md) | 10-language UI, AI intent and export localization scope |

<details>
<summary>For developers: run from source</summary>

If you want to clone and build the source code yourself, install Git for Windows and Node.js 22.17 or later with npm separately.

```cmd
git clone https://github.com/enversel/Wallpaperdive.git
cd Wallpaperdive
npm ci
npm run build
npm start
```

Open [http://127.0.0.1:4731](http://127.0.0.1:4731) in your browser.

</details>

## First release

**v0.1.0 is an early public release.** AI rigging and restoration quality depends on the source illustration and the selected model. Compatibility across Windows environments and external services is still undergoing testing. Back up important projects separately, and review AI requests and approval prompts before proceeding.

## License and acknowledgements

Wallpaperdive's source code is released under the [MIT License](LICENSE).

- [OpenBone license](docs/OPENBONE-LICENSE.txt)
- [See-through engine and model information](docs/SEE-THROUGH.md)
- Third-party models, AI services, source images, and assets are subject to the respective rights holders' licenses and terms of service. Model weights are not included in this repository.

Wallpaperdive is an independent project and is not officially affiliated with Wallpaper Engine or any of the AI providers.

<p align="center">
  Made for people who love bringing art to life.<br/>
  <a href="https://github.com/enversel/Wallpaperdive/issues">We'd love your feedback!</a>
</p>
