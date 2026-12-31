#!/usr/bin/env node
'use strict';

/*
 * statusbar v2.1 — 移植 oh-my-claude OMP 风格的多行 HUD / Powerline 状态栏
 *
 * 支持 3 种布局（适配 CodeBuddy StatusLine 原生 maxLines=3）：
 *   - hud       : 1~3 行 OMP 逐字段真彩 HUD（第1行会话/上下文/Git/速率/耗时，第2行活跃工具/子代理，第3行 TODO 进度）
 *   - powerline : 经典单行多色 Powerline 色块（兼容 v1.x）
 *   - compact   : 单行 OMP 逐字段真彩（不显示活动行与 TODO 行）
 *
 * 两种输入：
 *   1. statusLine 模式：stdin 收 codebuddy 的 Status payload（含 transcript_path）
 *   2. 调试模式：node statusbar.cjs <transcript.jsonl>
 *
 * 配置优先级：环境变量 CODEBUDDY_BEAUTIFY_* > ~/.codebuddy/beautify.json > 默认值
 */

const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const tty = require('tty');
const { spawnSync } = require('child_process');
const { resolvePreset } = require('./palettes.cjs');

const TAIL_BYTES = 192 * 1024;
const MAX_TAIL_BYTES = 768 * 1024;
const GIT_TTL_MS = 3000;
const RESET = '\x1b[0m';
const BOLD = '\x1b[1m';

const SYMBOLS = {
  nerd: {
    model: '\uF085', dir: '\uF07B', git: '\uE0A0', bar: ['\u2588', '\u2591'],
    in: '\uF062', out: '\uF063', cache: '\uF0E7', tools: '\uF0AD', time: '\uF017',
    run: '\u25D0', done: '\u2713', agent: '\u25C8', todo: '\u25B8', speed: '\u26A1',
    sep: ' \u2502 ',
  },
  unicode: {
    model: '\u25C6', dir: '\u2302', git: '\u2387', bar: ['\u25B0', '\u25B1'],
    in: '\u2191', out: '\u2193', cache: '\u26A1', tools: '\u2699', time: '\u23F1',
    run: '\u25D0', done: '\u2713', agent: '\u25C8', todo: '\u25B8', speed: '\u21AF',
    sep: ' \u00B7 ',
  },
  ascii: {
    model: '>', dir: '~', git: 'git:', bar: ['#', '-'],
    in: '^', out: 'v', cache: '%', tools: 'x', time: 't',
    run: '*', done: '+', agent: '@', todo: '->', speed: 'r:',
    sep: ' | ',
  },
};

const DEFAULT_CFG = {
  enabled: true,
  preset: 'obsidian',
  layout: 'hud',
  style: 'unicode',
  showActivity: true,
  showTodos: true,
  showSpeed: true,
  showDiff: true,
  showEffort: true,
  showPermission: true,
  showCost: true,
  showCache: true,
};

function codebuddyDir() {
  return process.env.CODEBUDDY_CONFIG_DIR || path.join(os.homedir(), '.codebuddy');
}

// 清洗外部文本中的 ANSI/OSC 控制序列与 C0/C1 控制字符，防终端注入
const CTRL_RE = /\x1b(?:\[[0-9;?]*[A-Za-z]|\][^\x07\x1b]*(?:\x07|\x1b\\)|[@-Z\\-_])|[\x00-\x1f\x7f-\x9f]/g;
function sanitizeText(s) {
  return String(s == null ? '' : s).replace(CTRL_RE, '').replace(/\s+/g, ' ').trim();
}

function stripJsonc(text) {
  const src = String(text || '').replace(/^\uFEFF/, '');
  let out = '';
  let inStr = false;
  let esc = false;
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    const next = src[i + 1];
    if (inStr) {
      out += c;
      if (esc) esc = false;
      else if (c === '\\') esc = true;
      else if (c === '"') inStr = false;
      continue;
    }
    if (c === '"') { inStr = true; out += c; continue; }
    if (c === '/' && next === '/') {
      i += 2;
      while (i < src.length && src[i] !== '\n') i++;
      continue;
    }
    if (c === '/' && next === '*') {
      i += 2;
      while (i < src.length && !(src[i] === '*' && src[i + 1] === '/')) i++;
      i++;
      continue;
    }
    out += c;
  }
  let cleaned = '';
  inStr = false;
  esc = false;
  for (let j = 0; j < out.length; j++) {
    const c = out[j];
    if (inStr) {
      cleaned += c;
      if (esc) esc = false;
      else if (c === '\\') esc = true;
      else if (c === '"') inStr = false;
      continue;
    }
    if (c === '"') { inStr = true; cleaned += c; continue; }
    if (c === ',') {
      let k = j + 1;
      while (k < out.length && /\s/.test(out[k])) k++;
      if (out[k] === '}' || out[k] === ']') continue;
    }
    cleaned += c;
  }
  return cleaned;
}

function channels(hex) {
  const h = String(hex || '#ffffff').replace('#', '');
  return [
    parseInt(h.slice(0, 2), 16) || 0,
    parseInt(h.slice(2, 4), 16) || 0,
    parseInt(h.slice(4, 6), 16) || 0,
  ];
}

const CUBE_LEVELS = [0, 95, 135, 175, 215, 255];

function rgbTo256(r, g, b) {
  const nearestCube = (v) => {
    let best = 0;
    let bestDist = Infinity;
    for (let i = 0; i < CUBE_LEVELS.length; i++) {
      const d = Math.abs(v - CUBE_LEVELS[i]);
      if (d < bestDist) { bestDist = d; best = i; }
    }
    return best;
  };
  const ci = nearestCube(r);
  const cj = nearestCube(g);
  const ck = nearestCube(b);
  const cr = CUBE_LEVELS[ci];
  const cg = CUBE_LEVELS[cj];
  const cb = CUBE_LEVELS[ck];
  const cubeDist = (r - cr) ** 2 + (g - cg) ** 2 + (b - cb) ** 2;
  const cubeIdx = 16 + 36 * ci + 6 * cj + ck;

  const avg = (r + g + b) / 3;
  const grayStep = Math.max(0, Math.min(23, Math.round((avg - 8) / 10)));
  const gv = 8 + grayStep * 10;
  const grayDist = (r - gv) ** 2 + (g - gv) ** 2 + (b - gv) ** 2;
  const grayIdx = 232 + grayStep;

  return grayDist < cubeDist ? grayIdx : cubeIdx;
}

// 256 色检测顺序对齐 CodeBuddy ChalkFactory：
// CODEBUDDY_BEAUTIFY_TRUECOLOR 覆盖 → COLORTERM truecolor/24bit → Apple_Terminal / xterm-256color / screen → 默认真彩
function use256Color() {
  if (process.env.CODEBUDDY_BEAUTIFY_TRUECOLOR === '0') return true;
  if (process.env.CODEBUDDY_BEAUTIFY_TRUECOLOR === '1') return false;
  const ct = String(process.env.COLORTERM || '').toLowerCase();
  if (ct.includes('truecolor') || ct.includes('24bit')) return false;
  if (process.env.TERM_PROGRAM === 'Apple_Terminal') return true;
  const term = String(process.env.TERM || '').toLowerCase();
  if (
    term === 'xterm' ||
    term === 'xterm-256color' ||
    term === 'screen' ||
    term === 'screen-256color' ||
    term === 'vt100'
  ) {
    return true;
  }
  return false;
}

function fg(hex) {
  const [r, g, b] = channels(hex);
  if (use256Color()) return `\x1b[38;5;${rgbTo256(r, g, b)}m`;
  return `\x1b[38;2;${r};${g};${b}m`;
}

function bg(hex) {
  const [r, g, b] = channels(hex);
  if (use256Color()) return `\x1b[48;5;${rgbTo256(r, g, b)}m`;
  return `\x1b[48;2;${r};${g};${b}m`;
}

function colorEnabled() {
  if (process.env.NO_COLOR !== undefined && process.env.NO_COLOR !== '') return false;
  if (process.env.FORCE_COLOR === '0') return false;
  if (process.env.CODEBUDDY_BEAUTIFY_COLOR === '0') return false;
  if (String(process.env.TERM || '').toLowerCase() === 'dumb') return false;
  return true;
}

function paint(text, hex, bold = false) {
  if (!text) return '';
  if (!colorEnabled() || !hex) return text;
  return (bold ? BOLD : '') + fg(hex) + text + RESET;
}

function detectColorFgBgMode() {
  const raw = String(process.env.COLORFGBG || '').trim();
  if (!raw) return null;
  const parts = raw.split(';');
  const bgNum = parseInt(parts[parts.length - 1], 10);
  if (!Number.isFinite(bgNum)) return null;
  // ANSI 背景色 7 (white) 或 >= 8 (bright) 通常表示浅色背景
  return (bgNum === 7 || bgNum >= 8) ? 'light' : 'dark';
}

function readSettingsMeta() {
  try {
    const p = path.join(codebuddyDir(), 'settings.json');
    const raw = fs.readFileSync(p, 'utf8');
    const data = JSON.parse(stripJsonc(raw) || '{}');
    const theme = typeof data.theme === 'string' ? data.theme.trim().toLowerCase() : '';
    let mode;
    if (theme.startsWith('light')) mode = 'light';
    else if (theme.startsWith('dark')) mode = 'dark';
    else mode = detectColorFgBgMode() || 'dark';
    return {
      mode,
      effort: typeof data.reasoningEffort === 'string' ? data.reasoningEffort : '',
    };
  } catch {
    return { mode: detectColorFgBgMode() || 'dark', effort: '' };
  }
}

function readBeautifyConfig() {
  let fileCfg = {};
  try {
    const p = path.join(codebuddyDir(), 'beautify.json');
    fileCfg = JSON.parse(fs.readFileSync(p, 'utf8')) || {};
  } catch { /* 使用默认配置 */ }
  const cfg = { ...DEFAULT_CFG, ...fileCfg };
  if (process.env.CODEBUDDY_BEAUTIFY_PRESET) cfg.preset = process.env.CODEBUDDY_BEAUTIFY_PRESET.toLowerCase();
  if (process.env.CODEBUDDY_BEAUTIFY_LAYOUT) cfg.layout = process.env.CODEBUDDY_BEAUTIFY_LAYOUT.toLowerCase();
  if (process.env.CODEBUDDY_BEAUTIFY_STYLE) cfg.style = process.env.CODEBUDDY_BEAUTIFY_STYLE.toLowerCase();
  if (process.env.CODEBUDDY_BEAUTIFY_POWERLINE === '1') cfg.layout = 'powerline';
  if (process.env.CODEBUDDY_BEAUTIFY_POWERLINE === '0' && cfg.layout === 'powerline') cfg.layout = 'compact';
  return cfg;
}

function activeThemeMode() {
  const override = String(process.env.CODEBUDDY_BEAUTIFY_THEME || '').toLowerCase();
  if (override.startsWith('light')) return 'light';
  if (override.startsWith('dark')) return 'dark';
  return readSettingsMeta().mode;
}

function detectTerminalWidth() {
  const envW = parseInt(process.env.CODEBUDDY_BEAUTIFY_WIDTH, 10);
  if (envW > 0) return envW;
  const colsEnv = parseInt(process.env.COLUMNS, 10);
  if (colsEnv > 0) return colsEnv;
  if (process.stdout && process.stdout.columns > 0) return process.stdout.columns;
  if (process.stderr && process.stderr.columns > 0) return process.stderr.columns;
  // POSIX 下子进程 stdout 为 pipe 时尝试只读打开 /dev/tty 查询实际窗口列数
  if (process.platform !== 'win32') {
    let fd = null;
    try {
      fd = fs.openSync('/dev/tty', 'r');
      const ws = new tty.WriteStream(fd);
      const cols = ws.columns;
      ws.destroy();
      fd = null;
      if (cols > 0) return cols;
    } catch {
      if (fd !== null) { try { fs.closeSync(fd); } catch { /* noop */ } }
    }
  }
  return 120;
}

function readTailLines(filePath, bytes) {
  let fd;
  try {
    fd = fs.openSync(filePath, 'r');
    const size = fs.fstatSync(fd).size;
    const start = Math.max(0, size - bytes);
    const len = size - start;
    const buf = Buffer.alloc(len);
    fs.readSync(fd, buf, 0, len, start);
    let text = buf.toString('utf8');
    if (start > 0) {
      const nl = text.indexOf('\n');
      text = nl >= 0 ? text.slice(nl + 1) : '';
    }
    const out = [];
    for (const line of text.split('\n')) {
      const t = line.trim();
      if (!t) continue;
      try { out.push(JSON.parse(t)); } catch { /* 跳过坏行 */ }
    }
    return { lines: out, truncated: start > 0, size };
  } catch {
    return { lines: [], truncated: false, size: 0 };
  } finally {
    try { if (fd !== undefined) fs.closeSync(fd); } catch { /* noop */ }
  }
}

// 解析单条消息用量：区分 OpenAI (prompt_tokens 已含缓存) 与 Anthropic (input_tokens 不含缓存)
function usageOf(entry) {
  const raw = entry && entry.providerData && entry.providerData.rawUsage;
  if (raw && typeof raw.prompt_tokens === 'number') {
    const cacheRead = raw.prompt_cache_hit_tokens
      || raw.cache_read_input_tokens
      || (raw.prompt_tokens_details && raw.prompt_tokens_details.cached_tokens)
      || raw.cached_tokens
      || 0;
    const cacheCreate = raw.cache_creation_input_tokens || 0;
    const totalIn = raw.prompt_tokens || 0;
    return {
      prompt: totalIn,
      completion: raw.completion_tokens || 0,
      cacheRead,
      cacheCreate,
      cacheBase: Math.max(totalIn, cacheRead + cacheCreate),
    };
  }
  const u = entry && entry.message && entry.message.usage;
  if (u && typeof u.input_tokens === 'number') {
    const inputOther = u.input_tokens || 0;
    const cacheRead = u.cache_read_input_tokens || 0;
    const cacheCreate = u.cache_creation_input_tokens || 0;
    const totalIn = inputOther + cacheRead + cacheCreate;
    return {
      prompt: totalIn,
      completion: u.output_tokens || 0,
      cacheRead,
      cacheCreate,
      cacheBase: totalIn,
    };
  }
  return null;
}

function safeParseArgs(args) {
  if (!args) return null;
  if (typeof args === 'object') return args;
  if (typeof args === 'string') {
    try { return JSON.parse(args); } catch { return null; }
  }
  return null;
}

function extractTaskIdFromOutput(output) {
  if (!output) return null;
  if (typeof output === 'object') {
    const id = output.taskId || output.task_id || output.id;
    if (id !== undefined && id !== null && String(id).trim()) return String(id).trim();
    if (typeof output.content === 'string') return extractTaskIdFromOutput(output.content);
    if (typeof output.text === 'string') return extractTaskIdFromOutput(output.text);
    return null;
  }
  const s = String(output).trim();
  if (!s) return null;
  if (s.startsWith('{')) {
    try {
      const obj = JSON.parse(s);
      const id = obj.taskId || obj.task_id || obj.id;
      if (id !== undefined && id !== null && String(id).trim()) return String(id).trim();
    } catch { /* fallback regex */ }
  }
  const m1 = /Task\s*#?([A-Za-z0-9_-]+)/i.exec(s);
  if (m1) return m1[1];
  const m2 = /\b(?:taskId|task_id|id)\s*[:=]\s*["']?([A-Za-z0-9_-]+)["']?/i.exec(s);
  if (m2) return m2[1];
  return null;
}

function shortenToolName(name) {
  const clean = sanitizeText(name);
  if (!clean) return '';
  if (/^mcp__.+__.+$/.test(clean)) return clean.split('__').pop() || clean;
  return clean;
}

const ANSI_RE = /\x1b\[[0-9;]*m/g;
function stripAnsi(s) {
  return String(s || '').replace(ANSI_RE, '');
}

function charWidth(cp) {
  // 零宽组合音标、变体选择符、ZWJ
  if (
    cp === 0x200D ||
    (cp >= 0x0300 && cp <= 0x036F) ||
    (cp >= 0xFE00 && cp <= 0xFE0F) ||
    (cp >= 0xE0100 && cp <= 0xE01EF)
  ) {
    return 0;
  }
  // CJK 宽字符 + 宽符号/Emoji（含 ⚡ 0x26A1、常用 Emoji 块）
  if (
    (cp >= 0x1100 && cp <= 0x115F) ||
    cp === 0x231A || cp === 0x231B || cp === 0x23E9 || cp === 0x23F0 || cp === 0x23F3 ||
    cp === 0x26A1 || cp === 0x26A0 || (cp >= 0x2600 && cp <= 0x26FF && cp >= 0x26A0) ||
    (cp >= 0x2E80 && cp <= 0xA4CF) ||
    (cp >= 0xAC00 && cp <= 0xD7A3) ||
    (cp >= 0xF900 && cp <= 0xFAFF) ||
    (cp >= 0xFE10 && cp <= 0xFE6F) ||
    (cp >= 0xFF00 && cp <= 0xFF60) ||
    (cp >= 0x1F300 && cp <= 0x1FAFF)
  ) {
    return 2;
  }
  return 1;
}

function visibleWidth(s) {
  const plain = stripAnsi(s);
  let w = 0;
  for (const ch of plain) {
    w += charWidth(ch.codePointAt(0));
  }
  return w;
}

// 码点安全截断（不会劈开 UTF-16 代理对）
function truncateToWidth(str, maxW) {
  const clean = String(str || '');
  if (maxW <= 0) return '';
  if (visibleWidth(clean) <= maxW) return clean;
  if (maxW === 1) return '…';
  let out = '';
  let w = 0;
  for (const ch of clean) {
    const cw = charWidth(ch.codePointAt(0));
    if (w + cw > maxW - 1) break;
    out += ch;
    w += cw;
  }
  return out + '…';
}

// ANSI 感知的终态行宽兜底截断（保证任何一行都不超过 maxWidth，且闭合转义序列）
function truncateAnsiToWidth(str, maxW) {
  if (maxW <= 0) return '';
  if (visibleWidth(str) <= maxW) return str;
  if (maxW === 1) return '…';
  const target = maxW - 1;
  let out = '';
  let w = 0;
  let hasAnsi = false;
  let i = 0;
  while (i < str.length) {
    if (str[i] === '\x1b' && str[i + 1] === '[') {
      const m = /^\x1b\[[0-9;]*m/.exec(str.slice(i));
      if (m) {
        out += m[0];
        hasAnsi = true;
        i += m[0].length;
        continue;
      }
    }
    const cp = str.codePointAt(i);
    const ch = String.fromCodePoint(cp);
    const cw = charWidth(cp);
    if (w + cw > target) break;
    out += ch;
    w += cw;
    i += ch.length;
  }
  return out + '…' + (hasAnsi ? RESET : '');
}

function extractToolTarget(name, rawArgs) {
  const args = safeParseArgs(rawArgs);
  if (!args || typeof args !== 'object') return '';
  const cand = args.file_path || args.path || args.filePath || args.pattern || args.description || args.command || args.query || args.url || '';
  if (!cand || typeof cand !== 'string') return '';
  const single = sanitizeText(cand);
  if (!single) return '';
  if (/[/\\]/.test(single) && !single.includes(' ')) {
    const base = path.basename(single);
    return truncateToWidth(base, 24);
  }
  return truncateToWidth(single, 24);
}

function atomicWriteTmpJson(filePath, obj) {
  const tmp = `${filePath}.tmp-${process.pid}-${Date.now()}`;
  try {
    fs.writeFileSync(tmp, JSON.stringify(obj));
    fs.renameSync(tmp, filePath);
  } catch {
    try { fs.rmSync(tmp, { force: true }); } catch { /* ignore */ }
  }
}

// 从 transcript 尾部提取本轮与会话级活动（带跨进程 stat 文件缓存）
function scanTranscript(transcriptPath) {
  if (!transcriptPath) return null;
  let stat;
  try {
    stat = fs.statSync(transcriptPath);
  } catch {
    return null;
  }

  const cacheKey = crypto.createHash('md5').update(path.resolve(transcriptPath)).digest('hex').slice(0, 12);
  const cacheFile = path.join(os.tmpdir(), `codebuddy-beautify-scan-${cacheKey}.json`);
  try {
    const cached = JSON.parse(fs.readFileSync(cacheFile, 'utf8'));
    if (cached && cached.size === stat.size && cached.mtimeMs === stat.mtimeMs && cached.data) {
      // 进行中轮次需按当前时间刷新实时耗时，不能用旧快照的 durationMs
      const data = { ...cached.data };
      if (!data.hasFinalTurnMetrics && data.turnStart > 0 && Date.now() - data.turnEnd <= 30000) {
        data.durationMs = Math.max(0, Date.now() - data.turnStart);
        data.speed = data.turnOutput > 0 && data.durationMs >= 500
          ? (data.turnOutput / (data.durationMs / 1000))
          : 0;
      }
      return data;
    }
  } catch { /* 无缓存 */ }

  let tail = readTailLines(transcriptPath, TAIL_BYTES);
  if (!tail.lines.length) return null;

  const findLastUserIdx = (arr) => {
    for (let i = arr.length - 1; i >= 0; i--) {
      if (arr[i].type === 'message' && arr[i].role === 'user') return i;
    }
    return -1;
  };

  let lastUserIdx = findLastUserIdx(tail.lines);
  // 若 192KB 窗口装不下本轮 user 消息边界，自动扩展到 768KB 回溯
  if (lastUserIdx === -1 && tail.truncated && tail.size > TAIL_BYTES) {
    tail = readTailLines(transcriptPath, MAX_TAIL_BYTES);
    lastUserIdx = findLastUserIdx(tail.lines);
  }

  const lines = tail.lines;
  let model = null, cwd = null, usage = null, turnMetrics = null;
  let todos = null;

  for (let i = lines.length - 1; i >= 0; i--) {
    const e = lines[i];
    if (model === null && e.providerData) {
      model = e.providerData.requestModelName || e.providerData.model || null;
    }
    if (cwd === null && typeof e.cwd === 'string' && e.cwd) cwd = e.cwd;
    if (usage === null) usage = usageOf(e);
  }

  // 仅采纳本轮 lastUserIdx 之后、且非后台任务的 turn-metrics
  const lastUserTs = lastUserIdx >= 0 && typeof lines[lastUserIdx].timestamp === 'number'
    ? lines[lastUserIdx].timestamp
    : 0;
  if (lastUserIdx >= 0) {
    for (let i = lines.length - 1; i > lastUserIdx; i--) {
      const e = lines[i];
      if (e.type !== 'turn-metrics') continue;
      if (e.source && /background|subagent|async/i.test(String(e.source))) continue;
      if (lastUserTs && typeof e.timestamp === 'number' && e.timestamp < lastUserTs) continue;
      turnMetrics = e;
      break;
    }
  }

  // 扫描全窗口的 TodoWrite 与 TaskCreate/TaskUpdate（建立 callId -> 业务 taskId 映射）
  const taskMap = new Map();
  const pendingCreates = new Map();
  let taskSeq = 0;

  for (let i = 0; i < lines.length; i++) {
    const e = lines[i];
    if (e.type === 'function_call') {
      const n = (e.name || (e.providerData && e.providerData.name) || '').trim();
      if (n === 'TodoWrite' || n === 'todo_write') {
        const a = safeParseArgs(e.arguments);
        if (a && Array.isArray(a.todos)) {
          todos = a.todos.map((item) => ({
            content: sanitizeText(item.content || item.subject || item.title || ''),
            status: String(item.status || 'pending').toLowerCase(),
          })).filter((x) => x.content);
        }
      } else if (n === 'TaskCreate') {
        const a = safeParseArgs(e.arguments);
        if (a && (a.subject || a.title || a.content)) {
          const rec = {
            content: sanitizeText(a.subject || a.title || a.content),
            status: 'pending',
          };
          const callId = e.callId || e.id;
          if (callId) {
            pendingCreates.set(String(callId), rec);
          } else {
            taskMap.set(String(++taskSeq), rec);
          }
        }
      } else if (n === 'TaskUpdate') {
        const a = safeParseArgs(e.arguments);
        if (a && a.taskId !== undefined && a.taskId !== null) {
          const key = String(a.taskId);
          const cur = taskMap.get(key);
          if (cur) {
            if (a.status) cur.status = String(a.status).toLowerCase();
            if (a.subject || a.title) cur.content = sanitizeText(a.subject || a.title);
          }
        }
      }
    } else if (e.type === 'function_call_result' || e.type === 'function_call_output') {
      const callId = e.callId || e.call_id;
      if (callId && pendingCreates.has(String(callId))) {
        const rec = pendingCreates.get(String(callId));
        pendingCreates.delete(String(callId));
        const realId = extractTaskIdFromOutput(e.output) || String(++taskSeq);
        taskMap.set(realId, rec);
      }
    }
  }
  for (const [cid, rec] of pendingCreates.entries()) {
    taskMap.set(cid, rec);
  }
  if (!todos && taskMap.size > 0) {
    todos = [...taskMap.values()];
  }

  // 追踪本轮工具调用与完成状态（找不到 lastUserIdx 边界时不展示未知归属的幽灵 running 工具）
  const callMap = new Map();
  const completedCounts = new Map();
  const seenUsageIds = new Set();
  let turnOut = 0, turnCalls = 0, turnStart = lastUserTs, turnEnd = lastUserTs, lastTool = null;

  if (lastUserIdx >= 0) {
    for (let i = lastUserIdx + 1; i < lines.length; i++) {
      const e = lines[i];
      if (typeof e.timestamp === 'number') {
        if (!turnStart) turnStart = e.timestamp;
        turnEnd = Math.max(turnEnd, e.timestamp);
      }
      if (e.type === 'function_call') {
        turnCalls++;
        const rawName = (e.name || (e.providerData && e.providerData.name) || '').trim();
        const name = shortenToolName(rawName);
        if (name) lastTool = name;
        const callId = e.callId || e.id || `anon-${i}`;
        const isAgent = name === 'Agent' || name === 'Task' || name === 'Subagent';
        callMap.set(callId, {
          name,
          target: extractToolTarget(name, e.arguments),
          isAgent,
          status: 'running',
        });
      } else if (e.type === 'function_call_result' || e.type === 'function_call_output') {
        const callId = e.callId || e.call_id;
        if (callId && callMap.has(callId)) {
          const rec = callMap.get(callId);
          rec.status = 'done';
          if (!rec.isAgent && rec.name) {
            completedCounts.set(rec.name, (completedCounts.get(rec.name) || 0) + 1);
          }
        }
      }
      const u = usageOf(e);
      if (u && u.completion > 0) {
        const uid = e.id || e.messageId || `idx-${i}`;
        if (!seenUsageIds.has(uid)) {
          seenUsageIds.add(uid);
          turnOut += u.completion;
        }
      }
    }
  }

  const runningTools = [];
  const runningAgents = [];
  for (const rec of callMap.values()) {
    if (rec.status !== 'running') continue;
    if (rec.isAgent) runningAgents.push(rec);
    else runningTools.push(rec);
  }

  const hasFinalTurnMetrics = Boolean(turnMetrics && typeof turnMetrics.durationMs === 'number' && turnMetrics.durationMs > 0);
  let durationMs = 0;
  if (hasFinalTurnMetrics) {
    durationMs = turnMetrics.durationMs;
  } else if (turnStart > 0) {
    const now = Date.now();
    // 活跃轮次用实时经过时间；历史 transcript 离线回放（最后写入 > 30s 前）用落盘时间差
    durationMs = (turnEnd > turnStart && now - turnEnd > 30000)
      ? (turnEnd - turnStart)
      : Math.max(0, now - turnStart);
  }

  const speed = turnOut > 0 && durationMs >= 500
    ? (turnOut / (durationMs / 1000))
    : 0;

  const result = {
    model,
    cwd,
    usage,
    turnCalls,
    lastTool,
    runningTools,
    runningAgents,
    completedTools: [...completedCounts.entries()].sort((a, b) => b[1] - a[1]),
    todos,
    turnOutput: turnOut,
    turnStart,
    turnEnd,
    hasFinalTurnMetrics,
    durationMs,
    speed,
  };

  atomicWriteTmpJson(cacheFile, { size: stat.size, mtimeMs: stat.mtimeMs, data: result });
  return result;
}

// 解析 `git status --porcelain=v1 --branch` 首行，支持含 `.` 分支（release/v2.0）、空仓无提交、detached HEAD
function parseGitBranchLine(head) {
  const line = String(head || '').trim();
  if (!line.startsWith('## ')) return null;
  const body = line.slice(3).trim();
  if (!body) return null;

  const aheadM = /ahead (\d+)/.exec(body);
  const behindM = /behind (\d+)/.exec(body);
  const ahead = aheadM ? parseInt(aheadM[1], 10) : 0;
  const behind = behindM ? parseInt(behindM[1], 10) : 0;

  const noCommitM = /^(?:No commits yet on|Initial commit on) (.+)$/.exec(body);
  if (noCommitM) {
    return { branch: sanitizeText(noCommitM[1]), ahead, behind };
  }
  if (/^HEAD \(no branch\)/.test(body)) {
    return { branch: 'HEAD', detached: true, ahead, behind };
  }
  // 去掉 upstream（...origin/main）与方括号状态（[ahead 1]）
  const beforeUpstream = body.split('...')[0];
  const branch = beforeUpstream.replace(/\s+\[[^\]]*\]$/, '').trim();
  if (!branch) return null;
  return { branch: sanitizeText(branch), ahead, behind };
}

// 按 cwd 做 3s 文件缓存，解析分支、脏文件数及 ahead/behind
function gitInfo(cwd) {
  if (!cwd) return null;
  const key = crypto.createHash('md5').update(cwd).digest('hex').slice(0, 10);
  const cacheFile = path.join(os.tmpdir(), `codebuddy-beautify-git-${key}.json`);
  try {
    const st = fs.statSync(cacheFile);
    if (Date.now() - st.mtimeMs < GIT_TTL_MS) {
      return JSON.parse(fs.readFileSync(cacheFile, 'utf8'));
    }
  } catch { /* 无缓存 */ }

  let result = null;
  const r = spawnSync('git', ['-C', cwd, 'status', '--porcelain=v1', '--branch'], {
    encoding: 'utf8', timeout: 800,
  });
  if (r.status === 0 && r.stdout) {
    const lines = String(r.stdout).split('\n');
    const parsed = parseGitBranchLine(lines[0] || '');
    if (parsed) {
      let branch = parsed.branch;
      if (parsed.detached) {
        const rev = spawnSync('git', ['-C', cwd, 'rev-parse', '--short', 'HEAD'], { encoding: 'utf8', timeout: 400 });
        if (rev.status === 0 && rev.stdout && rev.stdout.trim()) {
          branch = `@${rev.stdout.trim()}`;
        }
      }
      result = {
        branch,
        dirty: lines.slice(1).filter((l) => l.trim()).length,
        ahead: parsed.ahead,
        behind: parsed.behind,
      };
    }
  }
  atomicWriteTmpJson(cacheFile, result);
  return result;
}

function fmtTokens(n) {
  if (n >= 1e6) return (n / 1e6).toFixed(1) + 'M';
  if (n >= 1e3) return (n / 1e3).toFixed(1) + 'k';
  return String(n || 0);
}

function fmtDuration(ms) {
  const s = (ms || 0) / 1000;
  if (s < 1) return '0s';
  if (s < 60) return s.toFixed(1) + 's';
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m${Math.round(s - m * 60)}s`;
  const h = Math.floor(m / 60);
  return `${h}h${m - h * 60}m`;
}

function progressBar(pct, glyphs, width) {
  const filled = Math.max(0, Math.min(width, Math.round((pct / 100) * width)));
  return glyphs.bar[0].repeat(filled) + glyphs.bar[1].repeat(width - filled);
}

function trimByPriority(segs, maxWidth, sepWidth) {
  const measure = (arr) => arr.reduce((n, s, i) => n + s.w + (i > 0 ? sepWidth : 0), 0);
  let kept = segs;
  while (kept.length > 1 && measure(kept) > maxWidth) {
    const maxP = Math.max.apply(null, kept.map((s) => s.p));
    kept = kept.filter((s) => s.p !== maxP);
  }
  return kept;
}

function renderActivityLine(state, g, pal, maxWidth) {
  const parts = [];
  const runningTools = (state.runningTools || []).slice(-2);
  const runningAgents = (state.runningAgents || []).slice(-2);
  const completed = (state.completedTools || []).slice(0, 4);

  for (const ag of runningAgents) {
    const name = sanitizeText(ag.name);
    const target = ag.target ? `: ${sanitizeText(ag.target)}` : '';
    parts.push(paint(`${g.agent} ${name}`, pal.agent, true) + paint(target, pal.muted));
  }
  for (const t of runningTools) {
    const name = sanitizeText(t.name);
    const target = t.target ? `: ${sanitizeText(t.target)}` : '';
    parts.push(paint(g.run, pal.toolRun) + ' ' + paint(name, pal.toolName) + paint(target, pal.muted));
  }
  for (const [name, count] of completed) {
    parts.push(paint(g.done, pal.toolDone) + ' ' + paint(sanitizeText(name), pal.text) + paint(` ×${count}`, pal.muted));
  }
  const extra = (state.completedTools || []).length - completed.length;
  if (extra > 0) parts.push(paint(`+${extra} more`, pal.muted));

  if (!parts.length) return '';
  const sep = paint(g.sep, pal.sep);
  let line = '';
  for (const part of parts) {
    const next = line ? line + sep + part : part;
    if (visibleWidth(next) > maxWidth) {
      if (!line) line = truncateAnsiToWidth(part, maxWidth);
      break;
    }
    line = next;
  }
  return truncateAnsiToWidth(line, maxWidth);
}

function renderTodoLine(state, g, pal, maxWidth) {
  if (!Array.isArray(state.todos) || !state.todos.length) return '';
  // 过滤 deleted 状态任务
  const todos = state.todos.filter((x) => x && x.status !== 'deleted' && x.content);
  if (!todos.length) return '';
  const total = todos.length;
  const done = todos.filter((x) => x.status === 'completed' || x.status === 'done').length;
  const active = todos.find((x) => x.status === 'in_progress' || x.status === 'in-progress')
    || todos.find((x) => x.status !== 'completed' && x.status !== 'done');

  if (!active || done === total) {
    const text = paint(`${g.done} Todos`, pal.toolDone, true) + paint(` (${done}/${total} done)`, pal.muted);
    return truncateAnsiToWidth(text, maxWidth);
  }
  const pct = Math.round((done / total) * 100);
  const suffix = ` (${done}/${total} · ${pct}%)`;
  const prefixW = visibleWidth(g.todo) + 1;
  const avail = maxWidth - prefixW - visibleWidth(suffix);
  if (avail <= 2) {
    return truncateAnsiToWidth(paint(`${g.todo} Todos`, pal.todo, true) + paint(suffix, pal.muted), maxWidth);
  }
  const budget = Math.min(48, avail);
  const label = truncateToWidth(sanitizeText(active.content), budget);
  const text = paint(g.todo, pal.todo, true) + ' ' + paint(label, pal.text) + paint(suffix, pal.muted);
  return truncateAnsiToWidth(text, maxWidth);
}

function formatPermBadge(perm) {
  if (!perm || perm === 'default') return '';
  const map = {
    acceptEdits: 'edit',
    bypassPermissions: 'bypass',
    dontAsk: 'dontAsk',
    plan: 'plan',
    auto: 'auto',
  };
  return sanitizeText(map[perm] || perm);
}

function buildParts(state) {
  const cfg = readBeautifyConfig();
  const style = cfg.style || 'unicode';
  const layout = cfg.layout || 'hud';
  const g = SYMBOLS[style] || SYMBOLS.unicode;
  const envCtx = parseInt(process.env.CODEBUDDY_BEAUTIFY_CTX, 10) || 0;
  const ctxSize = state.ctxSize || envCtx || 0;
  const mode = activeThemeMode();
  const presetObj = resolvePreset(cfg.preset);
  const hudPal = presetObj.hud[mode];
  const plHex = presetObj.powerline[mode];

  const prompt = state.prompt || 0;
  const completion = state.completion || 0;
  const cacheBase = state.cacheBase !== undefined ? state.cacheBase : prompt;
  const hasPct = state.usedPercentage != null || ctxSize > 0;
  const pct = state.usedPercentage != null
    ? Math.min(100, state.usedPercentage)
    : (ctxSize > 0 ? Math.min(100, (prompt / ctxSize) * 100) : 0);
  const hit = cacheBase > 0 ? Math.min(100, ((state.cacheRead || 0) / cacheBase) * 100) : 0;
  const dir = state.cwd ? sanitizeText(path.basename(state.cwd) || state.cwd) : '';
  // gitInfo 使用与展示目录一致的 cwd，避免嵌套仓库显示错配
  const git = state.git !== undefined ? state.git : gitInfo(state.cwd);
  const effort = sanitizeText(state.effort !== undefined ? state.effort : readSettingsMeta().effort);
  const permBadge = cfg.showPermission ? formatPermBadge(state.permissionMode) : '';
  const outputStyle = state.outputStyle && state.outputStyle !== 'default' ? sanitizeText(state.outputStyle) : '';
  const exceeds200k = Boolean(state.exceeds200k);
  const modelName = state.model ? sanitizeText(state.model) : '';
  const maxWidth = detectTerminalWidth();

  // 经典单行 Powerline 模式
  if (layout === 'powerline') {
    const segs = [];
    const add = (t, c, p, bgKey) => segs.push({ t, c, p, bgKey, w: visibleWidth(t) + 2 });
    if (modelName) {
      const mLabel = g.model + ' ' + modelName + (cfg.showEffort && effort ? ` [${effort}]` : '');
      add(mLabel, 'accent', 0, 'accent');
    }
    if (permBadge) add(permBadge, 'warn', 2);
    if (outputStyle) add(outputStyle, 'info', 5);
    if (dir) add(g.dir + ' ' + dir, 'text', 2);
    if (git) {
      let gt = g.git + ' ' + sanitizeText(git.branch);
      if (git.dirty) gt += ' *' + git.dirty;
      if (git.ahead) gt += ' ↑' + git.ahead;
      if (git.behind) gt += ' ↓' + git.behind;
      add(gt, git.dirty ? 'warn' : 'success', 3);
    }
    if (cfg.showDiff && (state.linesAdded || state.linesRemoved)) {
      add(`+${state.linesAdded || 0}/-${state.linesRemoved || 0}`, 'success', 4);
    }
    if (hasPct) {
      const ctxColor = (exceeds200k || pct >= 85) ? 'hot' : (pct >= 70 ? 'warn' : 'info');
      add(progressBar(pct, g, 10) + ' ' + pct.toFixed(0) + '%' + (exceeds200k ? ' >200k' : ''), ctxColor, 0);
    }
    add(g.in + fmtTokens(prompt) + ' ' + g.out + fmtTokens(completion), 'text', 1);
    if (cfg.showCache && cacheBase > 0) add(g.cache + ' ' + hit.toFixed(1) + '%', hit >= 80 ? 'success' : 'muted', 4);
    if (cfg.showSpeed && state.speed > 0) add(state.speed.toFixed(1) + 't/s', 'info', 5);
    if (cfg.showCost && state.costUsd > 0) add(`$${state.costUsd.toFixed(state.costUsd < 0.01 ? 4 : 2)}`, 'warn', 6);
    if (state.turnCalls) add(g.tools + ' ' + state.turnCalls + (state.lastTool ? ' ' + sanitizeText(state.lastTool) : ''), 'muted', 6);
    if (state.durationMs) add(g.time + ' ' + fmtDuration(state.durationMs), 'muted', 7);

    const kept = trimByPriority(segs, maxWidth, 0);
    const out = kept.map((s, i) => {
      const isAccent = s.bgKey === 'accent';
      const bgHex = isAccent ? plHex.bg.accent : (i % 2 ? plHex.bg.a : plHex.bg.b);
      const fgHex = isAccent ? plHex.fg.onAccent : (plHex.fg[s.c] || plHex.fg.text);
      if (!colorEnabled()) return ` ${s.t} `;
      return bg(bgHex) + fg(fgHex) + ' ' + s.t + ' ' + RESET;
    }).join('');
    return truncateAnsiToWidth(out, maxWidth);
  }

  // OMP 逐字段真彩 HUD（hud / compact）
  const segs = [];
  const addHud = (rendered, p) => {
    if (!rendered) return;
    segs.push({ rendered, p, w: visibleWidth(rendered) });
  };

  // 1. Model + effort + permission + output_style + vim
  if (modelName) {
    let m = paint(`${g.model} ${modelName}`, hudPal.model, true);
    if (cfg.showEffort && effort) m += ' ' + paint(`[${effort}]`, hudPal.effort);
    if (permBadge) m += ' ' + paint(`(${permBadge})`, hudPal.perm);
    if (outputStyle) m += ' ' + paint(`{${outputStyle}}`, hudPal.muted);
    if (state.vimMode) m += ' ' + paint(`[${sanitizeText(state.vimMode)}]`, hudPal.muted);
    addHud(m, 0);
  }

  // 2. Context bar + % (+ >200k alert)
  if (hasPct) {
    const ctxHex = (exceeds200k || pct >= 85) ? hudPal.ctxHot : (pct >= 70 ? hudPal.ctxWarn : hudPal.ctxOk);
    let barStr = paint(progressBar(pct, g, 10), ctxHex) + ' ' + paint(`${pct.toFixed(0)}%`, ctxHex, exceeds200k || pct >= 85);
    if (exceeds200k) barStr += ' ' + paint('>200k', hudPal.ctxHot, true);
    addHud(barStr, 0);
  }

  // 3. Project dir + Git + Diff
  if (dir) {
    let proj = paint(`${g.dir} ${dir}`, hudPal.dir);
    if (git) {
      let branchStr = ` ${g.git} ${sanitizeText(git.branch)}`;
      if (git.dirty) branchStr += `*${git.dirty}`;
      if (git.ahead) branchStr += `↑${git.ahead}`;
      if (git.behind) branchStr += `↓${git.behind}`;
      proj += paint(branchStr, git.dirty ? hudPal.dirty : hudPal.git);
    }
    if (cfg.showDiff && (state.linesAdded || state.linesRemoved)) {
      proj += ' ' + paint(`+${state.linesAdded || 0}`, hudPal.diffAdd)
        + paint(`/-${state.linesRemoved || 0}`, hudPal.diffDel);
    }
    addHud(proj, 2);
  }

  // 4. Token breakdown
  const tokStr = paint(`${g.in}${fmtTokens(prompt)}`, hudPal.input)
    + ' ' + paint(`${g.out}${fmtTokens(completion)}`, hudPal.output);
  addHud(tokStr, 1);

  // 5. Cache hit rate
  if (cfg.showCache && cacheBase > 0) {
    addHud(paint(`${g.cache} ${hit.toFixed(1)}%`, hit >= 80 ? hudPal.cacheHit : hudPal.cache), 4);
  }

  // 6. Output speed
  if (cfg.showSpeed && state.speed > 0) {
    addHud(paint(`${state.speed.toFixed(1)} tok/s`, hudPal.speed), 5);
  }

  // 7. Cost
  if (cfg.showCost && state.costUsd > 0) {
    addHud(paint(`$${state.costUsd.toFixed(state.costUsd < 0.01 ? 4 : 2)}`, hudPal.cost), 6);
  }

  // 8. Duration
  if (state.durationMs) {
    addHud(paint(`${g.time} ${fmtDuration(state.durationMs)}`, hudPal.time), 7);
  }

  const sep = paint(g.sep, hudPal.sep);
  const sepW = visibleWidth(g.sep);
  const kept = trimByPriority(segs, maxWidth, sepW);
  const line1 = truncateAnsiToWidth(kept.map((s) => s.rendered).join(sep), maxWidth);

  if (layout === 'compact') return line1;

  // 多行 HUD（最多 3 行，严格对齐 CodeBuddy maxLines=3）
  const lines = [line1];
  if (cfg.showActivity) {
    const act = renderActivityLine(state, g, hudPal, maxWidth);
    if (act) lines.push(act);
  }
  if (cfg.showTodos) {
    const todo = renderTodoLine(state, g, hudPal, maxWidth);
    if (todo) lines.push(todo);
  }
  return lines.slice(0, 3).join('\n');
}

function stateFromPayload(payload) {
  const cw = payload.context_window || {};
  const cur = cw.current_usage || {};
  const cost = payload.cost || {};
  const scan = scanTranscript(payload.transcript_path) || {};
  const cwd = payload.cwd
    || (payload.workspace && payload.workspace.current_dir)
    || scan.cwd
    || process.cwd();

  // 区分单轮 current_usage 口径与整场会话 total_* 累计口径，避免用累计输入做单轮缓存命中率分母
  const hasCur = typeof cur.input_tokens === 'number' || typeof cur.cache_read_input_tokens === 'number';
  let turnInput = 0;
  let cacheRead = 0;
  let cacheBase = 0;

  if (hasCur) {
    const curIn = cur.input_tokens || 0;
    const curRead = cur.cache_read_input_tokens || 0;
    const curCreate = cur.cache_creation_input_tokens || 0;
    turnInput = curIn + curRead + curCreate;
    cacheRead = curRead;
    cacheBase = turnInput;
  } else if (scan.usage && (scan.usage.cacheBase > 0 || scan.usage.prompt > 0)) {
    turnInput = scan.usage.prompt;
    cacheRead = scan.usage.cacheRead || 0;
    cacheBase = scan.usage.cacheBase || scan.usage.prompt;
  }

  const prompt = cw.total_input_tokens || turnInput || 0;
  const completion = cw.total_output_tokens || cur.output_tokens || (scan.usage && scan.usage.completion) || 0;
  const outputStyle = payload.output_style && typeof payload.output_style.name === 'string'
    ? payload.output_style.name
    : '';

  return {
    model: (payload.model && (payload.model.display_name || payload.model.id)) || scan.model || null,
    cwd,
    prompt,
    completion,
    cacheRead,
    cacheBase,
    usedPercentage: typeof cw.used_percentage === 'number' ? cw.used_percentage : null,
    ctxSize: cw.context_window_size || 0,
    exceeds200k: Boolean(payload.exceeds_200k_tokens),
    outputStyle,
    permissionMode: payload.permission_mode || 'default',
    vimMode: payload.vim && payload.vim.mode ? payload.vim.mode : '',
    costUsd: typeof cost.total_cost_usd === 'number' ? cost.total_cost_usd : 0,
    linesAdded: typeof cost.total_lines_added === 'number' ? cost.total_lines_added : 0,
    linesRemoved: typeof cost.total_lines_removed === 'number' ? cost.total_lines_removed : 0,
    turnCalls: scan.turnCalls || 0,
    lastTool: scan.lastTool || null,
    runningTools: scan.runningTools || [],
    runningAgents: scan.runningAgents || [],
    completedTools: scan.completedTools || [],
    todos: scan.todos || null,
    speed: scan.speed || 0,
    durationMs: scan.durationMs || cost.total_duration_ms || 0,
  };
}

function stateFromTranscript(transcriptPath) {
  const scan = scanTranscript(transcriptPath);
  if (!scan || !scan.usage) return null;
  return {
    model: scan.model,
    cwd: scan.cwd || process.cwd(),
    prompt: scan.usage.prompt,
    completion: scan.usage.completion,
    cacheRead: scan.usage.cacheRead,
    cacheBase: scan.usage.cacheBase || scan.usage.prompt,
    usedPercentage: null,
    ctxSize: 0,
    permissionMode: 'default',
    vimMode: '',
    costUsd: 0,
    linesAdded: 0,
    linesRemoved: 0,
    turnCalls: scan.turnCalls,
    lastTool: scan.lastTool,
    runningTools: scan.runningTools,
    runningAgents: scan.runningAgents,
    completedTools: scan.completedTools,
    todos: scan.todos,
    speed: scan.speed,
    durationMs: scan.durationMs,
  };
}

function renderStatusBar(transcriptPath) {
  const state = stateFromTranscript(transcriptPath);
  return state ? buildParts(state) : '';
}

function readStdin(timeoutMs) {
  return new Promise((resolve) => {
    if (process.stdin.isTTY) return resolve('');
    const chunks = [];
    let done = false;
    const finish = (v) => { if (!done) { done = true; resolve(v); } };
    const timer = setTimeout(() => finish(Buffer.concat(chunks).toString('utf8')), timeoutMs);
    process.stdin.on('data', (c) => chunks.push(c));
    process.stdin.on('end', () => { clearTimeout(timer); finish(Buffer.concat(chunks).toString('utf8')); });
    process.stdin.on('error', () => { clearTimeout(timer); finish(''); });
    process.stdin.resume();
  });
}

async function main() {
  const arg = process.argv[2];
  if (arg) {
    const out = renderStatusBar(arg);
    if (out) process.stdout.write(out + '\n');
    return;
  }
  const raw = (await readStdin(600)).trim();
  if (!raw) return;
  try {
    const payload = JSON.parse(raw);
    const out = buildParts(stateFromPayload(payload));
    if (out) process.stdout.write(out + '\n');
  } catch { /* 静默忽略非 JSON 输入 */ }
}

if (require.main === module) {
  main().catch(() => {});
}

module.exports = {
  buildParts,
  renderStatusBar,
  scanTranscript,
  stateFromPayload,
  stateFromTranscript,
  usageOf,
  parseGitBranchLine,
  sanitizeText,
  stripAnsi,
  visibleWidth,
  truncateToWidth,
  truncateAnsiToWidth,
  gitInfo,
  rgbTo256,
  use256Color,
  colorEnabled,
  activeThemeMode,
};
