// 读写 ~/.codebuddy/beautify.json 配置（预设主题、HUD 布局、符号风格、模块开关与停用标记）
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { PRESET_NAMES } = require('./palettes.cjs');

export { PRESET_NAMES };
export const LAYOUT_NAMES = ['hud', 'powerline', 'compact'];
export const STYLE_NAMES = ['nerd', 'unicode', 'ascii'];

export const DEFAULT_CONFIG = {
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
  withStatusline: true,
};

export function configDir() {
  return process.env.CODEBUDDY_CONFIG_DIR || path.join(os.homedir(), '.codebuddy');
}

export function configPath() {
  return path.join(configDir(), 'beautify.json');
}

export function disabledMarkerPath() {
  return path.join(configDir(), '.beautify-disabled');
}

export function isAutoEnsureDisabled() {
  if (fs.existsSync(disabledMarkerPath())) return true;
  try {
    const raw = JSON.parse(fs.readFileSync(configPath(), 'utf8'));
    if (raw && raw.enabled === false) return true;
  } catch { /* ignore */ }
  return false;
}

export function setDisabledMarker(disabled) {
  const p = disabledMarkerPath();
  if (disabled) {
    fs.mkdirSync(path.dirname(p), { recursive: true });
    atomicWriteFile(p, JSON.stringify({ disabledAt: new Date().toISOString() }) + '\n');
  } else {
    try { fs.rmSync(p, { force: true }); } catch { /* ignore */ }
  }
}

export function atomicWriteFile(filePath, content) {
  const dir = path.dirname(filePath);
  fs.mkdirSync(dir, { recursive: true });
  const tmp = path.join(dir, `.${path.basename(filePath)}.tmp-${process.pid}-${Date.now()}-${Math.random().toString(16).slice(2, 8)}`);
  fs.writeFileSync(tmp, content);
  try {
    fs.renameSync(tmp, filePath);
  } catch (err) {
    try { fs.rmSync(tmp, { force: true }); } catch { /* ignore */ }
    throw err;
  }
}

export function normalizeConfig(raw = {}) {
  const out = { ...DEFAULT_CONFIG };
  if (raw && typeof raw === 'object') {
    if (typeof raw.enabled === 'boolean') out.enabled = raw.enabled;
    if (PRESET_NAMES.includes(raw.preset)) out.preset = raw.preset;
    if (LAYOUT_NAMES.includes(raw.layout)) out.layout = raw.layout;
    if (STYLE_NAMES.includes(raw.style)) out.style = raw.style;
    for (const k of [
      'showActivity', 'showTodos', 'showSpeed', 'showDiff',
      'showEffort', 'showPermission', 'showCost', 'showCache',
    ]) {
      if (typeof raw[k] === 'boolean') out[k] = raw[k];
    }
    if (typeof raw.withStatusline === 'boolean') out.withStatusline = raw.withStatusline;
  }
  return out;
}

export function readConfig() {
  try {
    const raw = JSON.parse(fs.readFileSync(configPath(), 'utf8'));
    return normalizeConfig(raw);
  } catch {
    return { ...DEFAULT_CONFIG };
  }
}

export function writeConfig(partial) {
  const p = configPath();
  const merged = normalizeConfig({ ...readConfig(), ...partial });
  atomicWriteFile(p, JSON.stringify(merged, null, 2) + '\n');
  return merged;
}
