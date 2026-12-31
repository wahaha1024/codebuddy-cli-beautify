#!/usr/bin/env node
'use strict';

/*
 * statusbar v2 — 移植 oh-my-claude OMP 风格的多行 HUD / Powerline 状态栏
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
const { spawnSync } = require('child_process');
const { resolvePreset } = require('./palettes.cjs');

const TAIL_BYTES = 192 * 1024;
const GIT_TTL_MS = 1500;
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
      if (d < bestDist) {
        bestDist = d;
        best = i;
      }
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

function use256Color() {
  if (process.env.CODEBUDDY_BEAUTIFY_TRUECOLOR === '0') return true;
  if (process.env.CODEBUDDY_BEAUTIFY_TRUECOLOR === '1') return false;
  if (process.env.TERM_PROGRAM === 'Apple_Terminal') return true;
  const ct = String(process.env.COLORTERM || '').toLowerCase();
  if (ct.includes('truecolor') || ct.includes('24bit')) return false;
  const term = String(process.env.TERM || '').toLowerCase();
  if (term === 'xterm' || term === 'screen' || term === 'vt100') return true;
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
  if (process.env.CODEBUDDY_BEAUTIFY_COLOR === '0') return false;
  return true;
}

function paint(text, hex, bold = false) {
  if (!text) return '';
  if (!colorEnabled() || !hex) return text;
  return (bold ? BOLD : '') + fg(hex) + text + RESET;
}

// 按 mtime 缓存 settings.json 与 beautify.json，避免高频调用重复解析
let settingsCache = { mtime: -1, mode: 'dark', effort: '' };
function readSettingsMeta() {
  try {
    const p = path.join(codebuddyDir(), 'settings.json');
    const st = fs.statSync(p);
    if (st.mtimeMs !== settingsCache.mtime) {
      let data = {};
      try { data = JSON.parse(fs.readFileSync(p, 'utf8')); } catch { data = {}; }
      const theme = String(data.theme || 'dark');
      settingsCache = {
        mtime: st.mtimeMs,
        mode: theme.startsWith('light') ? 'light' : 'dark',
        effort: typeof data.reasoningEffort === 'string' ? data.reasoningEffort : '',
      };
    }
  } catch { /* 使用缓存或默认值 */ }
  return settingsCache;
}

let cfgCache = { mtime: -1, cfg: { ...DEFAULT_CFG } };
function readBeautifyConfig() {
  try {
    const p = path.join(codebuddyDir(), 'beautify.json');
    const st = fs.statSync(p);
    if (st.mtimeMs !== cfgCache.mtime) {
      let data = {};
      try { data = JSON.parse(fs.readFileSync(p, 'utf8')); } catch { data = {}; }
      cfgCache = { mtime: st.mtimeMs, cfg: { ...DEFAULT_CFG, ...data } };
    }
  } catch { /* 使用默认配置 */ }
  const cfg = { ...cfgCache.cfg };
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
    return out;
  } catch {
    return [];
  } finally {
    try { if (fd !== undefined) fs.closeSync(fd); } catch { /* noop */ }
  }
}

function usageOf(entry) {
  const raw = entry && entry.providerData && entry.providerData.rawUsage;
  if (raw && typeof raw.prompt_tokens === 'number') {
    const cached = raw.prompt_cache_hit_tokens
      || raw.cache_read_input_tokens
      || (raw.prompt_tokens_details && raw.prompt_tokens_details.cached_tokens)
      || raw.cached_tokens
      || 0;
    return {
      prompt: raw.prompt_tokens || 0,
      completion: raw.completion_tokens || 0,
      cacheRead: cached,
    };
  }
  const u = entry && entry.message && entry.message.usage;
  if (u && typeof u.input_tokens === 'number') {
    return {
      prompt: u.input_tokens || 0,
      completion: u.output_tokens || 0,
      cacheRead: u.cache_read_input_tokens || 0,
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

function extractToolTarget(name, rawArgs) {
  const args = safeParseArgs(rawArgs);
  if (!args || typeof args !== 'object') return '';
  const cand = args.file_path || args.path || args.filePath || args.pattern || args.description || args.command || args.query || args.url || '';
  if (!cand || typeof cand !== 'string') return '';
  const single = cand.replace(/\s+/g, ' ').trim();
  if (/[/\\]/.test(single) && !single.includes(' ')) {
    const base = path.basename(single);
    return base.length <= 24 ? base : base.slice(0, 23) + '…';
  }
  return single.length <= 24 ? single : single.slice(0, 23) + '…';
}

function shortenToolName(name) {
  if (!name) return '';
  if (/^mcp__.+__.+$/.test(name)) return name.split('__').pop() || name;
  return name;
}

// 从 transcript 尾部提取本轮与会话级活动（运行中工具、已完成计数、子代理、TODO、用量、速率）
function scanTranscript(transcriptPath) {
  if (!transcriptPath) return null;
  const lines = readTailLines(transcriptPath, TAIL_BYTES);
  if (!lines.length) return null;

  let model = null, cwd = null, usage = null, turnMetrics = null, ctxSize = 0;
  let lastUserIdx = -1;
  let todos = null;

  for (let i = lines.length - 1; i >= 0; i--) {
    const e = lines[i];
    if (model === null && e.providerData) {
      model = e.providerData.requestModelName || e.providerData.model || null;
    }
    if (cwd === null && typeof e.cwd === 'string' && e.cwd) cwd = e.cwd;
    if (ctxSize === 0 && e.type === 'session-meta' && typeof e.contextWindow === 'number') {
      ctxSize = e.contextWindow;
    }
    if (turnMetrics === null && e.type === 'turn-metrics') turnMetrics = e;
    if (usage === null) usage = usageOf(e);
  }

  for (let i = lines.length - 1; i >= 0; i--) {
    const e = lines[i];
    if (e.type === 'message' && e.role === 'user') { lastUserIdx = i; break; }
  }

  // 扫描全窗口的 TodoWrite，获取最新的 TODO 列表状态
  const taskMap = new Map();
  for (let i = 0; i < lines.length; i++) {
    const e = lines[i];
    if (e.type !== 'function_call') continue;
    const n = (e.name || (e.providerData && e.providerData.name) || '').trim();
    if (n === 'TodoWrite' || n === 'todo_write') {
      const a = safeParseArgs(e.arguments);
      if (a && Array.isArray(a.todos)) {
        todos = a.todos.map((item) => ({
          content: String(item.content || item.subject || item.title || '').trim(),
          status: String(item.status || 'pending').toLowerCase(),
        })).filter((x) => x.content);
      }
    } else if (n === 'TaskCreate') {
      const a = safeParseArgs(e.arguments);
      if (a && (a.subject || a.title)) {
        const id = String(e.callId || taskMap.size + 1);
        taskMap.set(id, { content: String(a.subject || a.title), status: 'pending' });
      }
    } else if (n === 'TaskUpdate') {
      const a = safeParseArgs(e.arguments);
      if (a && a.taskId && taskMap.has(String(a.taskId))) {
        const cur = taskMap.get(String(a.taskId));
        if (a.status) cur.status = String(a.status).toLowerCase();
        if (a.subject) cur.content = String(a.subject);
      }
    }
  }
  if (!todos && taskMap.size > 0) {
    todos = [...taskMap.values()];
  }

  // 追踪本轮工具调用与完成状态
  const callMap = new Map(); // callId -> { name, target, isAgent, status }
  const completedCounts = new Map();
  let turnOut = 0, turnCalls = 0, turnStart = 0, turnEnd = 0, lastTool = null;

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
    if (u) turnOut += u.completion;
  }

  if (lastUserIdx >= 0 && lines[lastUserIdx] && typeof lines[lastUserIdx].timestamp === 'number') {
    turnStart = lines[lastUserIdx].timestamp;
  }

  const runningTools = [];
  const runningAgents = [];
  for (const rec of callMap.values()) {
    if (rec.status !== 'running') continue;
    if (rec.isAgent) runningAgents.push(rec);
    else runningTools.push(rec);
  }

  const durationMs = turnMetrics && turnMetrics.durationMs
    ? turnMetrics.durationMs
    : Math.max(0, turnEnd - turnStart);
  const speed = turnOut > 0 && durationMs >= 500
    ? (turnOut / (durationMs / 1000))
    : 0;

  return {
    model,
    cwd,
    ctxSize,
    usage,
    turnCalls,
    lastTool,
    runningTools,
    runningAgents,
    completedTools: [...completedCounts.entries()].sort((a, b) => b[1] - a[1]),
    todos,
    turnOutput: turnOut,
    durationMs,
    speed,
  };
}

// 按 cwd 做 1.5s 文件缓存，解析分支、脏文件数及 ahead/behind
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
    const head = lines[0] || '';
    const m = /^## ([^.\s]+)/.exec(head);
    if (m) {
      const aheadM = /ahead (\d+)/.exec(head);
      const behindM = /behind (\d+)/.exec(head);
      result = {
        branch: m[1],
        dirty: lines.slice(1).filter((l) => l.trim()).length,
        ahead: aheadM ? parseInt(aheadM[1], 10) : 0,
        behind: behindM ? parseInt(behindM[1], 10) : 0,
      };
    }
  }
  try { fs.writeFileSync(cacheFile, JSON.stringify(result)); } catch { /* 忽略 */ }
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

const ANSI_RE = /\x1b\[[0-9;]*m/g;
function stripAnsi(s) {
  return String(s || '').replace(ANSI_RE, '');
}

// 计算可见列宽（CJK 宽字符占 2 列）
function visibleWidth(s) {
  const plain = stripAnsi(s);
  let w = 0;
  for (const ch of plain) {
    const cp = ch.codePointAt(0);
    if (
      (cp >= 0x1100 && cp <= 0x115F) ||
      (cp >= 0x2E80 && cp <= 0xA4CF) ||
      (cp >= 0xAC00 && cp <= 0xD7A3) ||
      (cp >= 0xF900 && cp <= 0xFAFF) ||
      (cp >= 0xFE10 && cp <= 0xFE6F) ||
      (cp >= 0xFF00 && cp <= 0xFF60)
    ) {
      w += 2;
    } else {
      w += 1;
    }
  }
  return w;
}

function trimByPriority(segs, maxWidth, sepWidth) {
  const measure = (arr) => arr.reduce((n, s, i) => n + s.w + (i > 0 ? sepWidth : 0), 0);
  let kept = segs;
  while (kept.length > 2 && measure(kept) > maxWidth) {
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
    const target = ag.target ? `: ${ag.target}` : '';
    parts.push(paint(`${g.agent} ${ag.name}`, pal.agent, true) + paint(target, pal.muted));
  }
  for (const t of runningTools) {
    const target = t.target ? `: ${t.target}` : '';
    parts.push(paint(g.run, pal.toolRun) + ' ' + paint(t.name, pal.toolName) + paint(target, pal.muted));
  }
  for (const [name, count] of completed) {
    parts.push(paint(g.done, pal.toolDone) + ' ' + paint(name, pal.text) + paint(` ×${count}`, pal.muted));
  }
  const extra = (state.completedTools || []).length - completed.length;
  if (extra > 0) parts.push(paint(`+${extra} more`, pal.muted));

  if (!parts.length) return '';
  const sep = paint(g.sep, pal.sep);
  let line = '';
  for (const part of parts) {
    const next = line ? line + sep + part : part;
    if (visibleWidth(next) > maxWidth && line) break;
    line = next;
  }
  return line;
}

function truncateToWidth(str, maxW) {
  if (maxW <= 1) return '';
  if (visibleWidth(str) <= maxW) return str;
  let out = '';
  let w = 0;
  for (const ch of str) {
    const cw = visibleWidth(ch);
    if (w + cw > maxW - 1) break;
    out += ch;
    w += cw;
  }
  return out + '…';
}

function renderTodoLine(state, g, pal, maxWidth) {
  const todos = state.todos;
  if (!Array.isArray(todos) || !todos.length) return '';
  const total = todos.length;
  const done = todos.filter((x) => x.status === 'completed' || x.status === 'done').length;
  const active = todos.find((x) => x.status === 'in_progress' || x.status === 'in-progress')
    || todos.find((x) => x.status !== 'completed' && x.status !== 'done');

  if (!active || done === total) {
    return paint(`${g.done} Todos`, pal.toolDone, true) + paint(` (${done}/${total} done)`, pal.muted);
  }
  const pct = Math.round((done / total) * 100);
  const suffix = ` (${done}/${total} · ${pct}%)`;
  const prefixW = visibleWidth(g.todo) + 1;
  const budget = Math.max(10, Math.min(48, maxWidth - prefixW - visibleWidth(suffix)));
  const label = truncateToWidth(active.content, budget);
  return paint(g.todo, pal.todo, true) + ' ' + paint(label, pal.text) + paint(suffix, pal.muted);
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
  return map[perm] || perm;
}

function buildParts(state) {
  const cfg = readBeautifyConfig();
  const style = cfg.style || 'unicode';
  const layout = cfg.layout || 'hud';
  const g = SYMBOLS[style] || SYMBOLS.unicode;
  const ctxSize = state.ctxSize || parseInt(process.env.CODEBUDDY_BEAUTIFY_CTX, 10) || 272000;
  const mode = activeThemeMode();
  const presetObj = resolvePreset(cfg.preset);
  const hudPal = presetObj.hud[mode];
  const plHex = presetObj.powerline[mode];

  const prompt = state.prompt || 0;
  const completion = state.completion || 0;
  const cacheBase = state.cacheBase !== undefined ? state.cacheBase : prompt;
  const pct = state.usedPercentage != null
    ? Math.min(100, state.usedPercentage)
    : (ctxSize > 0 ? Math.min(100, (prompt / ctxSize) * 100) : 0);
  const hit = cacheBase > 0 ? Math.min(100, ((state.cacheRead || 0) / cacheBase) * 100) : 0;
  const dir = state.cwd ? (path.basename(state.cwd) || state.cwd) : '';
  const git = state.git !== undefined ? state.git : gitInfo(state.projectDir || state.cwd);
  const effort = state.effort !== undefined ? state.effort : readSettingsMeta().effort;
  const permBadge = cfg.showPermission ? formatPermBadge(state.permissionMode) : '';
  const outputStyle = state.outputStyle && state.outputStyle !== 'default' ? state.outputStyle : '';
  const exceeds200k = Boolean(state.exceeds200k);
  const maxWidth = parseInt(process.env.CODEBUDDY_BEAUTIFY_WIDTH, 10)
    || (process.stdout.columns || 0)
    || 120;

  // 经典单行 Powerline 模式
  if (layout === 'powerline') {
    const segs = [];
    const add = (t, c, p, bgKey) => segs.push({ t, c, p, bgKey, w: visibleWidth(t) + 2 });
    if (state.model) {
      const mLabel = g.model + ' ' + state.model + (cfg.showEffort && effort ? ` [${effort}]` : '');
      add(mLabel, 'accent', 0, 'accent');
    }
    if (permBadge) add(permBadge, 'warn', 2);
    if (outputStyle) add(outputStyle, 'info', 5);
    if (dir) add(g.dir + ' ' + dir, 'text', 2);
    if (git) {
      let gt = g.git + ' ' + git.branch;
      if (git.dirty) gt += ' *' + git.dirty;
      if (git.ahead) gt += ' ↑' + git.ahead;
      if (git.behind) gt += ' ↓' + git.behind;
      add(gt, git.dirty ? 'warn' : 'success', 3);
    }
    if (cfg.showDiff && (state.linesAdded || state.linesRemoved)) {
      add(`+${state.linesAdded || 0}/-${state.linesRemoved || 0}`, 'success', 4);
    }
    const ctxColor = (exceeds200k || pct >= 85) ? 'hot' : (pct >= 70 ? 'warn' : 'info');
    add(progressBar(pct, g, 10) + ' ' + pct.toFixed(0) + '%' + (exceeds200k ? ' >200k' : ''), ctxColor, 0);
    add(g.in + fmtTokens(prompt) + ' ' + g.out + fmtTokens(completion), 'text', 1);
    if (cfg.showCache && cacheBase > 0) add(g.cache + ' ' + hit.toFixed(1) + '%', hit >= 80 ? 'success' : 'muted', 4);
    if (cfg.showSpeed && state.speed > 0) add(state.speed.toFixed(1) + 't/s', 'info', 5);
    if (cfg.showCost && state.costUsd > 0) add(`$${state.costUsd.toFixed(state.costUsd < 0.01 ? 4 : 2)}`, 'warn', 6);
    if (state.turnCalls) add(g.tools + ' ' + state.turnCalls + (state.lastTool ? ' ' + state.lastTool : ''), 'muted', 6);
    if (state.durationMs) add(g.time + ' ' + fmtDuration(state.durationMs), 'muted', 7);

    const kept = trimByPriority(segs, maxWidth, 0);
    return kept.map((s, i) => {
      const isAccent = s.bgKey === 'accent';
      const bgHex = isAccent ? plHex.bg.accent : (i % 2 ? plHex.bg.a : plHex.bg.b);
      const fgHex = isAccent ? plHex.fg.onAccent : (plHex.fg[s.c] || plHex.fg.text);
      if (!colorEnabled()) return ` ${s.t} `;
      return bg(bgHex) + fg(fgHex) + ' ' + s.t + ' ' + RESET;
    }).join('');
  }

  // OMP 逐字段真彩 HUD（hud / compact）
  const segs = [];
  const addHud = (rendered, p) => {
    if (!rendered) return;
    segs.push({ rendered, p, w: visibleWidth(rendered) });
  };

  // 1. Model + effort + permission + output_style + vim
  if (state.model) {
    let m = paint(`${g.model} ${state.model}`, hudPal.model, true);
    if (cfg.showEffort && effort) m += ' ' + paint(`[${effort}]`, hudPal.effort);
    if (permBadge) m += ' ' + paint(`(${permBadge})`, hudPal.perm);
    if (outputStyle) m += ' ' + paint(`{${outputStyle}}`, hudPal.muted);
    if (state.vimMode) m += ' ' + paint(`[${state.vimMode}]`, hudPal.muted);
    addHud(m, 0);
  }

  // 2. Context bar + % (+ >200k alert)
  const ctxHex = (exceeds200k || pct >= 85) ? hudPal.ctxHot : (pct >= 70 ? hudPal.ctxWarn : hudPal.ctxOk);
  let barStr = paint(progressBar(pct, g, 10), ctxHex) + ' ' + paint(`${pct.toFixed(0)}%`, ctxHex, exceeds200k || pct >= 85);
  if (exceeds200k) barStr += ' ' + paint('>200k', hudPal.ctxHot, true);
  addHud(barStr, 0);

  // 3. Project dir + Git + Diff
  if (dir) {
    let proj = paint(`${g.dir} ${dir}`, hudPal.dir);
    if (git) {
      let branchStr = ` ${g.git} ${git.branch}`;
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
  const line1 = kept.map((s) => s.rendered).join(sep);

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
  const projectDir = (payload.workspace && payload.workspace.project_dir) || cwd;

  // 区分单轮 current_usage 口径与整场会话 total_* 累计口径，避免用累计输入做单轮缓存命中率分母
  const hasCur = typeof cur.input_tokens === 'number' || typeof cur.cache_read_input_tokens === 'number';
  let turnInput = 0;
  let cacheRead = 0;
  let cacheBase = 0;

  if (hasCur) {
    const curIn = cur.input_tokens || 0;
    const curRead = cur.cache_read_input_tokens || 0;
    const curCreate = cur.cache_creation_input_tokens || 0;
    // Anthropic / CodeBuddy current_usage 中 input_tokens 为非缓存部分，单轮总输入需加上 cache_read 与 cache_creation
    turnInput = curIn + curRead + curCreate;
    cacheRead = curRead;
    cacheBase = turnInput;
  } else if (scan.usage && scan.usage.prompt > 0) {
    turnInput = scan.usage.prompt;
    cacheRead = scan.usage.cacheRead || 0;
    cacheBase = scan.usage.prompt;
  }

  const prompt = cw.total_input_tokens || turnInput || 0;
  const completion = cw.total_output_tokens || cur.output_tokens || (scan.usage && scan.usage.completion) || 0;
  const outputStyle = payload.output_style && typeof payload.output_style.name === 'string'
    ? payload.output_style.name
    : '';

  return {
    model: (payload.model && (payload.model.display_name || payload.model.id)) || scan.model || null,
    cwd,
    projectDir,
    prompt,
    completion,
    cacheRead,
    cacheBase,
    usedPercentage: typeof cw.used_percentage === 'number' ? cw.used_percentage : null,
    ctxSize: cw.context_window_size || scan.ctxSize || 0,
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
    usedPercentage: null,
    ctxSize: scan.ctxSize || 0,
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
  stripAnsi,
  visibleWidth,
  gitInfo,
  rgbTo256,
  use256Color,
};
