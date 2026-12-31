// 读写 ~/.codebuddy/beautify.json 配置（预设主题、HUD 布局、符号风格、模块开关）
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

export function configPath() {
  const base = process.env.CODEBUDDY_CONFIG_DIR || path.join(os.homedir(), '.codebuddy');
  return path.join(base, 'beautify.json');
}

export function normalizeConfig(raw = {}) {
  const out = { ...DEFAULT_CONFIG };
  if (raw && typeof raw === 'object') {
    if (PRESET_NAMES.includes(raw.preset)) out.preset = raw.preset;
    if (LAYOUT_NAMES.includes(raw.layout)) out.layout = raw.layout;
    if (STYLE_NAMES.includes(raw.style)) out.style = raw.style;
    for (const k of [
      'showActivity', 'showTodos', 'showSpeed', 'showDiff',
      'showEffort', 'showPermission', 'showCost', 'showCache',
    ]) {
      if (typeof raw[k] === 'boolean') out[k] = raw[k];
    }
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
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, JSON.stringify(merged, null, 2) + '\n');
  return merged;
}
