# CodeBuddy CLI Beautify

> 把 CodeBuddy CLI 变成一套有呼吸感、强可读、生产级可靠的终端美学系统  
> **v2.1.1** · 适配 CodeBuddy CLI `2.192.0+` · 4 套预设 × 6 主题同步 · 3 种 HUD 布局 · macOS / Linux / Windows

![HUD 状态栏效果预览](./docs/statusline.png)

---

## 为什么做这个插件？

原生的终端 AI CLI 在长时间多轮协作时，往往存在几个痛点：

- **视觉噪音与明暗割裂**：切到亮色终端或默认主题时，背景与高亮对比度失衡，长会话里很难一眼扫出当前状态。
- **终端兼容性断层**：macOS 自带 `Terminal.app` 等非真彩环境收到 24-bit 序列时容易出现底色错乱；没有 Nerd Font 时图标会变成方块或问号。
- **指标口径失真**：累计输入会把单轮缓存命中率稀释，跨轮或后台任务的 `turn-metrics` 会污染当前耗时与速率。
- **升级与卸载脆弱**：CLI 升级覆盖 `dist` 后容易丢补丁或误回灌旧备份；卸载后若缺乏停用标记，还可能被 `SessionStart` 钩子静默重装。

`codebuddy-cli-beautify` 移植了 `oh-my-claude` 的视觉与 HUD 设计思路，并针对 CodeBuddy CLI 的运行机制做了完整的工程化加固。

---

## 核心亮点

- **4 套预设 × 6 个内置主题同步**：一次补丁覆盖 `dark`、`dark-ansi`、`dark-colorblind`、`light`、`light-ansi`、`light-colorblind`，亮色主题继承终端原生背景，明暗自动跟随 `settings.json` 与 `COLORFGBG`。
- **充分利用原生 `maxLines=3` HUD**：第 1 行看模型、思考深度、权限模式、上下文进度条与 `>200k` 告警、Git 分支/脏状态/偏离、Token、单轮缓存命中率、速率、费用与耗时；第 2 行看实时工具/子代理与完成计数；第 3 行看任务进度。
- **真实口径统计**：支持 `TaskCreate` / `TaskUpdate` 业务 ID 映射与 `deleted` 过滤、Anthropic/OpenAI 缓存分母区分、跨轮与后台 `turn-metrics` 隔离、768KB 回溯防幽灵运行工具。
- **终端兼容与防注入**：`Apple_Terminal` / `xterm-256color` 自动降级 256 色，支持 `CODEBUDDY_BEAUTIFY_TRUECOLOR` 强制覆盖、`/dev/tty` 列宽探测、全行 ANSI 感知截断、`⚡` / `✨` / Emoji 宽字符计算与控制字符清洗。
- **生产级安全闭环**：`settings.json` 支持 JSONC 解析、文件锁与原子替换（损坏绝不清空）；`dist/codebuddy.js` 备份按版本隔离并在写入前执行 `node --check`；卸载写入停用标记，不回弹、不劫持自定义 `statusLine`。

---

## 快速开始

### 1. 通过插件市场安装（推荐）

```bash
codebuddy plugin install codebuddy-cli-beautify@codebuddy-beautify
```

安装后新开一个 `codebuddy` 会话（或在当前会话执行 `/reload-plugins`）即可生效。

### 2. 一键切换预设、布局与符号风格

```bash
CACHE="$HOME/.codebuddy/plugins/cache/codebuddy-beautify/codebuddy-cli-beautify/2.1.1"

node "$CACHE/scripts/configure.mjs" --preset qingci --layout hud --style nerd
```

### 3. 查看体检与预览

```bash
node "$CACHE/scripts/status.mjs"
```

---

## 配色预设

| 预设名 | 风格定位 | 适用场景 |
|---|---|---|
| `obsidian` | 曜石紫（默认，兼容 v1.x） | 常规暗色/高对比开发终端 |
| `qingci` | 青瓷青绿 + 朱砂点缀 | 偏爱清冷层次与克制强调色的工作流 |
| `warm` | 暖炭 / 暖纸 | 长时间阅读、偏好柔和暖调的环境 |
| `night-blue` | 夜蓝深空 | 经典深蓝青终端美学 |

---

## HUD 布局

| 布局 | 行数 | 特点 |
|---|---|---|
| `hud`（默认） | 1–3 行 | 完整展示核心指标 + 活跃工具/子代理 + TODO 进度 |
| `powerline` | 1 行 | 经典多色 Powerline 色块，含 diff、cost、`output_style` 与 `>200k` |
| `compact` | 1 行 | 单行精简 HUD，适合极窄窗口或固定单行偏好 |

模块开关支持按需裁剪：

```bash
node "$CACHE/scripts/configure.mjs" \
  --toggle todos=off \
  --toggle speed=on \
  --toggle cache=on
```

---

## 字体与符号风格

状态栏支持 `nerd`、`unicode`、`ascii` 三种符号风格。如果使用 `nerd` 风格，建议安装 **Maple Mono NF CN**：

```bash
# 检查是否已安装
node "$CACHE/scripts/setup-font.mjs" --check

# 自动安装（支持 macOS / Linux / Windows，也可传 --zip <本地包>）
node "$CACHE/scripts/setup-font.mjs"
```

若暂不更换字体，切到 `--style unicode` 或 `--style ascii` 即可正常显示。

---

## 环境变量

| 变量 | 默认值 | 说明 |
|---|---|---|
| `CODEBUDDY_BEAUTIFY_PRESET` | `obsidian` | 临时覆盖配色预设 |
| `CODEBUDDY_BEAUTIFY_LAYOUT` | `hud` | 临时覆盖布局（`hud` / `powerline` / `compact`） |
| `CODEBUDDY_BEAUTIFY_STYLE` | `unicode` | 临时覆盖符号风格（`nerd` / `unicode` / `ascii`） |
| `CODEBUDDY_BEAUTIFY_THEME` | 自动跟随 | 强制指定明暗模式（`light` / `dark`） |
| `CODEBUDDY_BEAUTIFY_TRUECOLOR` | 自动检测 | `Apple_Terminal` 自动降级 256 色；`1` 强制真彩、`0` 强制 256 色 |
| `CODEBUDDY_BEAUTIFY_COLOR` | `1` | 设为 `0` 关闭全部 ANSI 上色 |
| `CODEBUDDY_BEAUTIFY_WIDTH` | 自动探测 | 分屏或非 TTY 管道下显式指定最大列宽 |
| `CODEBUDDY_BEAUTIFY_CTX` | 自动读取 | 兜底覆盖上下文窗口大小 |
| `CODEBUDDY_HOME` | 自动定位 | 指定 CodeBuddy 包根或其 `node_modules` 上级目录 |

---

## 常见排查

- **macOS 自带 `Terminal.app` 绿屏/色块错乱**：升级到 `v2.1.1` 后会自动降级 256 色；若仍异常，检查是否设置了 `CODEBUDDY_BEAUTIFY_TRUECOLOR=1`，或改用支持真彩的终端（iTerm2 / Ghostty / WezTerm / 编辑器内置终端）。
- **状态栏出现 `[?]` 或方块**：若使用 `--style nerd`，需在终端描述文件字体中选择 `Maple Mono NF CN`；否则切到 `--style unicode` 或 `--style ascii`。
- **升级 CodeBuddy 后主题失效**：重启会话触发 `SessionStart` 钩子自动重打补丁；若曾执行过卸载，先确认未残留停用标记或重新运行 `install.mjs`。

---

## 卸载与还原

```bash
# 还原 dist/codebuddy.js、撤销本插件 statusLine 并写入停用标记（防 SessionStart 自动重装）
node "$CACHE/scripts/uninstall.mjs"

# 如需连同 ~/.codebuddy/beautify.json 一并清理
node "$CACHE/scripts/uninstall.mjs" --purge
```

---

## 安全与架构

- **作用域边界**：主题补丁作用于标准 TUI 入口 `dist/codebuddy.js`（不包含 `codebuddy-headless.js` 或 `codebuddy-lite-wb.mjs`）。
- **升级与备份隔离**：备份存放在 `~/.codebuddy/beautify-backups/<version>-<hash>/codebuddy.js`，CLI 升级后不会误回灌旧版 bundle；`SessionStart` 钩子仅在未停用且保留 `withStatusline` 偏好时自愈，并通过 JSON `systemMessage` 提示用户，不污染模型上下文。
- **非登录 Shell 提示**：若在 `nvm` / `volta` 的 GUI 或非交互环境中运行 `SessionStart` 钩子，请确保 `node` 在默认 `PATH` 中。

---

## 本地测试与 CI

```bash
node tests/run.mjs
```

仓库内包含隔离环境回归测试（覆盖 JSONC 保护、版本隔离备份、卸载不回弹、自定义 `statusLine` 保护、缓存口径、`TaskCreate`/`TaskUpdate`、窄屏截断与 `R1/R4/R5/R6` 边界），并在 `.github/workflows/ci.yml` 中对 Node 18 / 20 / 22 矩阵自动运行。
