---
name: beautify
description: 给 CodeBuddy CLI 打上 4 套预设配色（Obsidian 曜石紫 / 青瓷 Qingci / Warm 暖炭暖纸 / Night Blue 夜蓝）与 1~3 行 OMP 风格 HUD / Powerline 状态栏；也用于切换预设、切换布局、开关状态栏模块、安装 Nerd Font 字体、体检和卸载。当用户说“美化 codebuddy”“换配色”“切换青瓷主题”“切换状态栏布局”“状态栏不显示”“还原主题”时使用。
---

# CodeBuddy CLI 美化（v2.0.1）

插件自带 `SessionStart` 钩子：**已安装即自动生效**。每次会话启动时，`scripts/ensure.mjs` 会按 `~/.codebuddy/beautify.json` 中的预设检测 `dist/codebuddy.js` 里的 6 个主题补丁是否齐全，并在插件升级换 cache 目录时自动校正 `statusLine` 路径。

## 常用脚本命令（`${CODEBUDDY_PLUGIN_ROOT}` 为插件目录）

```bash
# 1. 一键安装（默认 obsidian + hud + unicode，支持指定参数）
node "${CODEBUDDY_PLUGIN_ROOT}/scripts/install.mjs" --preset qingci --layout hud --style nerd

# 2. 切换配色预设 / 布局 / 符号风格 / 模块开关（自动同步 dist/codebuddy.js 补丁）
node "${CODEBUDDY_PLUGIN_ROOT}/scripts/configure.mjs" --list
node "${CODEBUDDY_PLUGIN_ROOT}/scripts/configure.mjs" --preset warm
node "${CODEBUDDY_PLUGIN_ROOT}/scripts/configure.mjs" --layout powerline
node "${CODEBUDDY_PLUGIN_ROOT}/scripts/configure.mjs" --style nerd
node "${CODEBUDDY_PLUGIN_ROOT}/scripts/configure.mjs" --toggle todos=off --toggle speed=on

# 3. 体检与多行预览（版本 / 补丁状态 / beautify.json / settings / 渲染预览）
node "${CODEBUDDY_PLUGIN_ROOT}/scripts/status.mjs"

# 4. 可选：安装 Maple Mono NF CN 终端字体（配合 --style nerd）
node "${CODEBUDDY_PLUGIN_ROOT}/scripts/setup-font.mjs" --check
node "${CODEBUDDY_PLUGIN_ROOT}/scripts/setup-font.mjs"

# 5. 还原 bundle 与 settings（加 --purge 同时删除 beautify.json）
node "${CODEBUDDY_PLUGIN_ROOT}/scripts/uninstall.mjs"
node "${CODEBUDDY_PLUGIN_ROOT}/scripts/uninstall.mjs" --purge
```

## 4 套内置配色预设（移植自 oh-my-claude）

| 预设名 | 风格 | 说明 |
|---|---|---|
| `obsidian` | 曜石紫（默认） | OMP Obsidian 深紫，兼容 v1.x |
| `qingci` | 青瓷 Qingci | 清冷青绿 + 朱砂点缀，亮色/深色均适配 |
| `warm` | 暖炭 / 暖纸 | 陶土橙 + 暖棕，深色暖炭 / 亮色暖纸 |
| `night-blue` | 夜蓝 Night Blue | Tokyo Night 深蓝青，高对比代码高亮 |

## 3 种状态栏布局（对齐 CodeBuddy 原生 `maxLines=3`）

- **`hud`（默认）**：1~3 行 OMP 逐字段真彩 HUD
  - 第 1 行：模型 + 思考深度 `[effort]` + 权限徽标 + `{output_style}` 风格 + 上下文进度条（超过 200k 显示 `>200k` 告警）+ 项目目录 + Git（分支/脏文件/ahead/behind）+ Diff（`+add/-del`）+ Token 输入输出 + 单轮缓存命中率 + 速率（`tok/s`）+ 费用 + 耗时
  - 第 2 行：活跃子代理 / 运行中工具（含目标文件名）+ 已完成工具计数（自动按终端宽度裁剪）
  - 第 3 行：TODO 进度（支持 `TodoWrite` 与 `TaskCreate`/`TaskUpdate`）
- **`powerline`**：经典单行多色 Powerline 色块（兼容 v1.x，同样支持 `diff`、`cost`、`output_style` 与 `>200k` 告警）
- **`compact`**：单行 OMP 逐字段真彩（不显示活动行与 TODO 行）

## 配置文件与环境变量

配置保存在 `~/.codebuddy/beautify.json`（可通过 `CODEBUDDY_CONFIG_DIR` 覆盖）。环境变量优先级高于配置文件：

| 变量 | 可选值 | 作用 |
|---|---|---|
| `CODEBUDDY_BEAUTIFY_PRESET` | `obsidian` / `qingci` / `warm` / `night-blue` | 覆盖预设配色 |
| `CODEBUDDY_BEAUTIFY_LAYOUT` | `hud` / `powerline` / `compact` | 覆盖布局模式 |
| `CODEBUDDY_BEAUTIFY_STYLE` | `nerd` / `unicode` / `ascii` | 覆盖符号风格 |
| `CODEBUDDY_BEAUTIFY_POWERLINE` | `1` / `0` | 兼容 v1.x 快捷开关 |
| `CODEBUDDY_BEAUTIFY_COLOR` | `1` / `0` | 设为 `0` 关闭全部 ANSI 上色 |
| `CODEBUDDY_BEAUTIFY_TRUECOLOR` | 自动检测 | `Apple_Terminal` 自动降级 256 色；`1` 强制真彩、`0` 强制 256 色 |
| `CODEBUDDY_BEAUTIFY_THEME` | `dark` / `light` | 强制状态栏明暗模式（默认跟随 `settings.json`） |
| `CODEBUDDY_BEAUTIFY_CTX` | 数字 | 上下文窗口大小覆盖 |
| `CODEBUDDY_BEAUTIFY_WIDTH` | 数字 | 状态栏最大渲染列宽覆盖 |

## 排查顺序

1. 跑 `status.mjs` 看「主题配色」是否为 `6/6` 且与预设一致；升级 codebuddy 会覆盖 `dist/codebuddy.js`，重跑 `install.mjs` 或重启会话触发 `ensure.mjs` 即可恢复。
2. 确认终端支持真彩，且环境里没有设置 `NO_COLOR`。
3. 如使用 `--style nerd` 出现方框乱码，先运行 `setup-font.mjs` 安装 Maple Mono NF CN 并在终端启用该字体，或切回 `--style unicode`。
