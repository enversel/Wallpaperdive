<p align="center">
  <a href="../How%20to.md">한국어</a> ·
  <strong>English</strong> ·
  <a href="how-to.zh-CN.md">简体中文</a> ·
  <a href="how-to.ja.md">日本語</a>
</p>

# How to use Wallpaperdive

[← Back to the README](../README.en.md)

The screenshots are from the earlier Korean interface. In the latest source, the launcher and the editor’s globe menu let you select a language; the Windows display language is used by default. The released v0.1.0 installer remains the earlier build.

> **v0.1.0 standard installer:** Install [Wallpaperdive-Setup.exe](https://github.com/enversel/Wallpaperdive/releases/latest/download/Wallpaperdive-Setup.exe) and open the launcher. An internet connection is required on first launch. The screenshot below shows an earlier development launcher; the standard installer's Check for updates button opens the official Releases page. CLIs require separate installation and authentication. To install a CLI with npm, Node.js/npm must be available in Windows Command Prompt. See the [provider setup guide (Korean)](PROVIDERS.md) for dedicated authentication profiles for Gemini and Antigravity.

## 0. Try it without AI

You can try the built-in sample without an AI account, CLI installation, or model downloads. An internet connection is needed on the first launch to install packages and build the editor.

1. Click **Run (실행)** in the launcher. On the first launch with no saved projects, the **Sunset Coast (노을빛 해안선)** sample opens automatically. If you already have a project, click the project name at the top and select **Create sample (샘플 생성)**.
2. Open **Preview (미리보기)**, watch the moving clouds, sun, and star effects, then left-click the railway and utility poles in the foreground to see a burst of light particles.
3. Press `Esc` to close the preview. Select **Export (내보내기) → Export to dedicated folder (전용 폴더에 내보내기)** and open the generated folder.
4. Drag the dedicated folder's `index.html` into Wallpaper Engine's **Wallpaper Editor → Create Wallpaper**. Review the file list, click **OK**, then use **File → Save** and **File → Apply Wallpaper**. Keep all exported files together in that folder.

Continue with the numbered steps below if you want AI-assisted automatic character segmentation and rigging.

## 1. Launcher

Download the segmentation engine and upscaler models. See-through V3 is required for automatic character segmentation: select one of its two versions based on your hardware. The other models are optional.

<img width="1321" height="579" alt="Launcher and model downloads" src="https://github.com/user-attachments/assets/cb17c916-892c-4ff4-86c3-0d9667986865" />

Then check for updates (`업데이트 확인`) and launch the editor (`실행`).

---

## 2. CLI connection screen

1. Codex CLI

   ```
   npm install -g @openai/codex@latest
   codex login
   codex login status
   ```

2. Google Antigravity CLI (individual users)

   ```
   curl -fsSL https://antigravity.google/cli/install.cmd -o install.cmd && install.cmd && del install.cmd
   ```

   Open a new Command Prompt, then run:

   ```
   agy --version
   agy
   ```

3. Anthropic Claude Code

   ```
   npm install -g @anthropic-ai/claude-code@latest
   claude auth login
   claude auth status
   ```

Codex CLI has been verified in actual use. Connections with other services, including Claude Code and Antigravity, still need to be tested with real user accounts.

---

## 3. Add a character and start automatic segmentation

<img width="671" height="922" alt="Add a character asset" src="https://github.com/user-attachments/assets/66bc8dd5-9aa4-447d-8d55-e58e25bde7f0" />

<img width="1081" height="726" alt="Character editing screen" src="https://github.com/user-attachments/assets/cd1ef492-afb9-4b10-a8f9-80aa57e0946f" />

<img width="1115" height="787" alt="Automatic rigging screen" src="https://github.com/user-attachments/assets/3b76ed8d-785c-4dc7-967d-8716ca7e237e" />

1. Click `Open (열기)` to resume a previous editing session or import a PSD file.

2. Click `Create (만들기)` to open the automatic segmentation screen.

<img width="1119" height="788" alt="See-through model and options" src="https://github.com/user-attachments/assets/780806c6-12a0-4301-b2a5-b72f0cbbb34a" />

Select the segmentation engine, then choose the options and resolution that suit your graphics card.

If you need to give any specific instructions, enter them in the text field. These instructions are sent to the AI reasoning model, not to the segmentation engine.

Start See-through.

In the tested environment (16 GB RAM / RTX 3060 with 12 GB VRAM), processing took roughly 12 minutes at a resolution of 1024px. This may vary with image size and complexity.

---

## 4. Layer editor

<img width="1499" height="906" alt="Layer and mask editing controls" src="https://github.com/user-attachments/assets/2a10a044-2954-4191-b5d8-19e9e738db2f" />

1. Layer list: reorder or create layers.
2. Lasso editing:
   - Left-click: create a new node.
   - Drag: move a node.
   - Drag a line: insert a new node between existing nodes.
   - Right-click a node: delete that node.
3. Mark regions that are occluded by layers in front of them, such as areas inside joints or behind a skirt or hair. Most of these occluded regions are generated automatically based on the overlying layers.
4. To separate arms, eyes, legs, or other parts into independent layers, click to select the appropriate region.
5. Save the current editor state.
6. Proceed to the restoration screen.

<img width="923" height="838" alt="Editing nodes on a split leg layer" src="https://github.com/user-attachments/assets/fce87cee-f3b4-4f25-b7af-1f89b4f5e9dc" />

*Creating an independent leg layer by moving nodes after splitting the layer.*

---

## 5. Review restoration

<img width="1106" height="782" alt="Original illustration, restored parts, and part list" src="https://github.com/user-attachments/assets/81bb3cf9-23d2-44c6-acfb-678b340f5fa8" />

The original illustration is on the left. The restored parts or their composite are shown on the right, and you can inspect each individual part in the list below.

If you are unhappy with the result, you can request additional restoration for that part alone. This requires a connected image-generation CLI.

---

## 6. Continue with animation and export

Review and confirm upscaling.

<img width="1098" height="744" alt="Upscaling comparison preview" src="https://github.com/user-attachments/assets/827ac5c1-ae06-4d9e-b540-50247f81c065" />

You can then make requests in DIVE chat, such as:

- "Create a closed-eye expression and connect it to the rig."
- "Create an idle animation like this."
- "Create a `head_react` animation that closes the eyes when the face is clicked."

These requests require a connected AI reasoning model.

<img width="1611" height="931" alt="DIVE chat for animation editing" src="https://github.com/user-attachments/assets/a8d06225-f69a-40e4-bc36-bf2d78737d70" />

https://github.com/user-attachments/assets/e4a14a6d-be0c-4e8b-8123-cfcac7684321

Ask DIVE chat or the AI assistant to create your desired background, then review and approve the result.

<img width="1603" height="912" alt="Character with the generated background" src="https://github.com/user-attachments/assets/a092f3ee-76b9-4249-8264-59f47918abdc" />

Preview the completed wallpaper, then export it.

<img width="1603" height="936" alt="Completed Wallpaperdive wallpaper preview" src="https://github.com/user-attachments/assets/cc57beda-1bfc-4b87-9312-c3875864c3b1" />
