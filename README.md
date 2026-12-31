# codebuddy-cli-beautify

给 **CodeBuddy CLI** 移植 **oh-my-claude** 的观感与 HUD 体验：4 套预设配色（Obsidian / 青瓷 / 暖炭 / 夜蓝）+ 1~3 行 OMP 风格 HUD / Powerline 状态栏 + 一键配置与字体安装。

![screenshot](docs/statusline.png)

## v2.0.1 升级亮点（移植自 oh-my-claude）

- **4 套统一配色预设（全 6 个内置主题适配）**：
  - `obsidian`：OMP Obsidian 曜石紫（默认，兼容 v1.x）
  - `qingci`：青瓷 Qingci（清冷青绿 + 朱砂点缀）
  - `warm`：暖炭 / 暖纸（陶土橙 + 暖棕）
  - `night-blue`：Night Blue 夜蓝（Tokyo Night 深蓝青）
  - 自动同时适配 `dark`、`dark-ansi`、`dark-colorblind`、`light`、`light-ansi`、`light-colorblind` 6 个主题，状态栏明暗自动跟随 `settings.json`。
- **3 种状态栏布局（充分利用 CodeBuddy 原生 `maxLines=3`）**：
  - `hud`（默认）：第 1 行核心指标（模型 / 思考深度 `[effort]` / 权限徽标 / `{output_style}` 风格 / 上下文进度条与 `>200k` 告警 / 目录 / Git 分支·脏文件·ahead·behind / Diff `+add/-del` / Token / 单轮缓存命中率 / 输出速率 `tok/s` / 费用 / 耗时）；第 2 行实时活跃工具与子代理及已完成工具计数；第 3 行 TODO 进度（支持 `TodoWrite` / `TaskCreate` / `TaskUpdate`）。
  - `powerline`：经典单行多色 Powerline 色块（兼容 v1.x，已补齐 `diff`、`cost`、`output_style` 与 `>200k` 告警）。
  - `compact`：单行 OMP 逐字段真彩。
- **精准单轮缓存命中率口径**：优先按 `context_window.current_usage`（`input + cache_read + cache_creation`）或 transcript 单轮用量计算缓存命中率，不再受整场累计 `total_input_tokens` 稀释；Git 探测优先使用 `workspace.project_dir`。
- **持久化配置与热切换**：配置写入 `~/.codebuddy/beautify.json`，支持通过 `configure.mjs` 一键切换预设/布局/符号风格/8 项模块开关，并自动重打主题补丁。
- **CJK 宽字符感知裁剪**：按终端列宽优先级裁剪，避免中文路径或长 TODO 导致状态栏换行错位。
- **可选 Nerd Font 字体安装**：内置 `setup-font.mjs`，支持 macOS / Linux / Windows 一键安装 Maple Mono NF CN。
- **幂等、自愈、可逆**：`SessionStart` 钩子自动检测升级并修复补丁与路径，`uninstall.mjs` 支持一键无损还原（加 `--purge` 可同步清除 `beautify.json`）。

## 安装

### 方式一：作为 CodeBuddy 插件（推荐）

```bash
codebuddy plugin marketplace add https://github.com/wahaha1024/codebuddy-cli-beautify
codebuddy plugin install codebuddy-cli-beautify@codebuddy-beautify
```

或在会话内执行 `/reload-plugins`。插件自带 `SessionStart` 钩子，下一次会话启动时会自动按 `~/.codebuddy/beautify.json` 应用配色并配置状态栏。

### 方式二：直接运行安装脚本

需要 Node ≥ 18，且已安装 `@tencent-ai/codebuddy-code`。

```bash
git clone https://github.com/wahaha1024/codebuddy-cli-beautify.git
node codebuddy-cli-beautify/plugin/scripts/install.mjs --preset obsidian --layout hud --style unicode
```

| 参数 | 作用 |
|---|---|
| `--preset obsidian\|qingci\|warm\|night-blue` | 指定配色预设（写入 `beautify.json`） |
| `--layout hud\|powerline\|compact` | 指定状态栏布局 |
| `--style nerd\|unicode\|ascii` | 指定符号风格 |
| `--dry-run` | 仅预览将要执行的操作，不写入 |
| `--no-theme` | 只装状态栏，不修改 bundle |
| `--no-statusline` | 只装配色，不修改 `settings.json` |
| `--force` | 强制从原始备份重打补丁 |

## 配置切换、字体、体检与卸载

```bash
# 查看当前配置、所有预设与实时预览
node plugin/scripts/configure.mjs --list

# 切换预设（自动同步重打 dist/codebuddy.js，重启 codebuddy 生效）
node plugin/scripts/configure.mjs --preset qingci

# 切换布局与符号风格（下一次状态栏刷新即生效）
node plugin/scripts/configure.mjs --layout powerline --style nerd

# 开关单个 HUD 模块（activity / todos / speed / diff / effort / permission / cost / cache）
node plugin/scripts/configure.mjs --toggle todos=off --toggle speed=on

# 可选：安装 Maple Mono NF CN 字体（配合 --style nerd）
node plugin/scripts/setup-font.mjs --check
node plugin/scripts/setup-font.mjs

# 体检与 3 行 HUD 预览
node plugin/scripts/status.mjs

# 卸载并还原 dist/codebuddy.js 与 settings.json（加 --purge 同时删除 beautify.json）
node plugin/scripts/uninstall.mjs
node plugin/scripts/uninstall.mjs --purge
```

## 环境变量覆盖

优先级：`CODEBUDDY_BEAUTIFY_*` 环境变量 > `~/.codebuddy/beautify.json` > 默认值。

| 环境变量 | 默认 | 说明 |
|---|---|---|
| `CODEBUDDY_BEAUTIFY_PRESET` | `obsidian` | `obsidian` / `qingci` / `warm` / `night-blue` |
| `CODEBUDDY_BEAUTIFY_LAYOUT` | `hud` | `hud` / `powerline` / `compact` |
| `CODEBUDDY_BEAUTIFY_STYLE` | `unicode` | `nerd` / `unicode` / `ascii` |
| `CODEBUDDY_BEAUTIFY_POWERLINE` | 未设置 | 兼容 v1.x：`1` 强制 powerline，`0` 退回 compact |
| `CODEBUDDY_BEAUTIFY_COLOR` | `1` | 设 `0` 关闭全部 ANSI 转义 |
| `CODEBUDDY_BEAUTIFY_TRUECOLOR` | 自动检测 | `Apple_Terminal` 自动降级 256 色；设 `1` 强制真彩、`0` 强制 256 色 |
| `CODEBUDDY_BEAUTIFY_THEME` | 跟随 settings | 强制 `light` 或 `dark` 状态栏配色 |
| `CODEBUDDY_BEAUTIFY_CTX` | 取 payload / session-meta | 上下文窗口大小 |
| `CODEBUDDY_BEAUTIFY_WIDTH` | 终端列宽 / 120 | 状态栏最大渲染宽度 |

## 已知边界

- CodeBuddy CLI 的插件 `hooks` 目前仅支持外部命令（`type: "command"`），不支持像 Claude Code 那样加载 `.tsx` 模块拦截内部 TUI 组件树，因此 `oh-my-claude` 的 `mods/ui-themes`（圆角工具卡片/Markdown 折叠）与 `mods/dividers`（思考框/分隔线）暂无法通过官方插件 API 实现。本插件已将可迁移的全部能力（4 套色板、多行 HUD、活动/TODO 追踪、配置热切、字体安装）完整适配到 CodeBuddy。
- 升级 `@tencent-ai/codebuddy-code` 会覆盖 `dist/codebuddy.js`，重启会话时 `SessionStart` 钩子会自动重新打补丁。
- 终端需支持 24-bit 真彩，且环境里不要设置 `NO_COLOR`。

## 目录结构

```text
.github/workflows/ci.yml             # GitHub Actions 自动化测试 (Node 18/20/22)
.codebuddy-plugin/marketplace.json   # 插件市场清单
plugin/
  .codebuddy-plugin/plugin.json      # 插件元数据
  hooks/hooks.json                   # SessionStart 自动自愈钩子
  lib/
    palettes.cjs                     # 4 套统一色板（主题 + HUD + Powerline）
    config.mjs                       # ~/.codebuddy/beautify.json 读写
    locate.mjs                       # 跨平台定位 codebuddy 包与 settings
    theme.mjs                        # 6 主题补丁 / 预设切换 / 还原
    statusbar.cjs                    # 多行 HUD / Powerline 状态栏渲染引擎
  scripts/
    install.mjs                      # 一键安装
    configure.mjs                    # 预设/布局/模块热切换
    ensure.mjs                       # SessionStart 钩子入口
    status.mjs                       # 体检与预览
    setup-font.mjs                   # Maple Mono NF CN 字体安装
    uninstall.mjs                    # 卸载还原
  skills/beautify/SKILL.md           # CodeBuddy 技能说明
tests/run.mjs                        # 自动化测试套件
```

## License

MIT
