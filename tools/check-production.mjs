#!/usr/bin/env node
// 生产静态门禁脚本：
// 1) src/ 下所有 .js 文件执行 node --check 语法校验
// 2) src/game/ 下禁止 DOM / Window / Storage / RAF 依赖
// 3) 禁止外部 HTTP/HTTPS CDN、外部字体/图片/音频引用
// 4) 游戏文案与内容配置禁止出现 Emoji
// 5) package.json 零运行时/开发依赖且为 type=module
// 6) src/ 纯 ES Modules（禁止 require / module.exports / exports.*）
// 7) src/ 分层有向依赖边界（content/core 独立，game/render/ui 不互引）
// 8) src/ 禁止网络请求 API（fetch / XMLHttpRequest / WebSocket / EventSource / sendBeacon）
// 9) index.html / styles/ / src/ui/ 入口、主题 Token 与降动效契约

import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
export const DEFAULT_ROOT = path.resolve(__dirname, '..');

const SAFE_XML_URLS = new Set([
  'http://www.w3.org/2000/svg',
  'http://www.w3.org/1999/xlink',
  'https://www.w3.org/2000/svg',
  'https://www.w3.org/1999/xlink',
]);

const EMOJI_RE = /\p{Extended_Pictographic}|\uFE0F|\u20E3/gu;
const DOM_GLOBAL_RE = /\b(window|document|localStorage|sessionStorage|requestAnimationFrame)\b/g;
const CJS_RE = /\brequire\s*\(|\bmodule\.exports\b|(?:^|[^\w.$])exports\s*\.\s*[A-Za-z_$]/gm;
const NETWORK_API_RE = /(?:^|[^.\w$])(?:fetch\s*\(|new\s+(?:XMLHttpRequest|WebSocket|EventSource)\b|(?:navigator\.)?sendBeacon\s*\()|\b(?:window|globalThis|self)\.(?:fetch|XMLHttpRequest|WebSocket|EventSource)\b/g;

const LAYER_ALLOWED_TARGETS = {
  content: new Set(['content']),
  core: new Set(['core']),
  tutorial: new Set(['tutorial', 'content']),
  game: new Set(['game', 'content']),
  render: new Set(['render', 'content']),
  ui: new Set(['ui', 'content']),
  app: new Set(['app', 'game', 'render', 'ui', 'core', 'content', 'tutorial']),
  main: new Set(['app']),
};

function stripCommentsOnly(code) {
  return code
    .replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '))
    .replace(/\/\/[^\n]*/g, '');
}

function walkFiles(dir, predicate) {
  if (!existsSync(dir)) return [];
  const results = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...walkFiles(full, predicate));
    } else if (predicate(full, entry.name)) {
      results.push(full);
    }
  }
  return results.sort();
}

function stripCommentsAndStrings(code) {
  // 保留换行以维持准确行号
  return code
    .replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '))
    .replace(/\/\/[^\n]*/g, '')
    .replace(/(['"`])(?:\\[\s\S]|(?!\1)[^\\\n])*\1/g, (m) => (m.includes('\n') ? m.replace(/[^\n]/g, ' ') : '""'));
}

function lineAndColAt(text, index) {
  const slice = text.slice(0, index);
  const lines = slice.split('\n');
  return {
    line: lines.length,
    col: lines[lines.length - 1].length + 1,
  };
}

function isLocalhostUrl(url) {
  return /^https?:\/\/(?:127\.0\.0\.1|localhost)(?::\d+)?(?:\/|$)/i.test(url);
}

/**
 * 在纯文本中查找外部 URL 与外部资源引用（放行 SVG XML 命名空间）。
 */
export function findExternalUrls(text, filePath = '') {
  const issues = [];
  const lines = text.split('\n');

  const httpRe = /https?:\/\/[^\s"'`<>()]+/gi;
  const protoResourceRe = /(?:src|href)\s*=\s*["'](\/\/[^"']+)["']|url\(\s*["']?(\/\/[^)"']+)["']?\s*\)|@import\s+(?:url\()?\s*["']?((?:https?:)?\/\/[^)"'\s]+)["']?/gi;
  const localAssetTagRe = /<(?:script|link|img|audio|video|source)\b[^>]*(?:src|href)\s*=\s*["'](https?:\/\/(?:127\.0\.0\.1|localhost)[^"']*)["']/gi;
  const cssAssetUrlRe = /(?:url\(\s*["']?(https?:\/\/(?:127\.0\.0\.1|localhost)[^)"']*)["']?\s*\)|@import\s+(?:url\()?\s*["']?(https?:\/\/(?:127\.0\.0\.1|localhost)[^)"'\s]*)["']?)/gi;

  for (let i = 0; i < lines.length; i += 1) {
    const lineText = lines[i];
    const lineNo = i + 1;

    httpRe.lastIndex = 0;
    let match;
    while ((match = httpRe.exec(lineText)) !== null) {
      const rawUrl = match[0].replace(/[.,;]+$/, '');
      if (SAFE_XML_URLS.has(rawUrl)) continue;
      if (isLocalhostUrl(rawUrl)) continue;
      issues.push({
        file: filePath,
        line: lineNo,
        url: rawUrl,
        reason: '禁止外部 HTTP/HTTPS 引用',
      });
    }

    protoResourceRe.lastIndex = 0;
    while ((match = protoResourceRe.exec(lineText)) !== null) {
      const url = match[1] || match[2] || match[3];
      if (!url) continue;
      issues.push({
        file: filePath,
        line: lineNo,
        url,
        reason: '禁止外部资源加载（协议相对或 @import）',
      });
    }

    localAssetTagRe.lastIndex = 0;
    while ((match = localAssetTagRe.exec(lineText)) !== null) {
      issues.push({
        file: filePath,
        line: lineNo,
        url: match[1],
        reason: 'HTML 资源标签禁止硬编码 HTTP 地址',
      });
    }

    cssAssetUrlRe.lastIndex = 0;
    while ((match = cssAssetUrlRe.exec(lineText)) !== null) {
      issues.push({
        file: filePath,
        line: lineNo,
        url: match[1] || match[2],
        reason: 'CSS 资源禁止硬编码 HTTP 地址',
      });
    }
  }

  return issues;
}

/**
 * 在文本中查找 Emoji 字符，返回命中的行列列表。
 */
export function findEmojiMatches(text) {
  const matches = [];
  EMOJI_RE.lastIndex = 0;
  let match;
  while ((match = EMOJI_RE.exec(text)) !== null) {
    const pos = lineAndColAt(text, match.index);
    matches.push({
      char: match[0],
      line: pos.line,
      col: pos.col,
    });
  }
  return matches;
}

export function checkSyntax(rootDir = DEFAULT_ROOT) {
  const srcDir = path.join(rootDir, 'src');
  const files = walkFiles(srcDir, (_, name) => name.endsWith('.js'));
  const errors = [];
  for (const file of files) {
    try {
      execFileSync(process.execPath, ['--check', file], { stdio: 'pipe' });
    } catch (error) {
      errors.push(`${path.relative(rootDir, file)}: ${error.stderr?.toString() || error.message}`);
    }
  }
  return { ok: errors.length === 0, checked: files.length, errors };
}

export function checkNoDomInGame(rootDir = DEFAULT_ROOT) {
  const gameDir = path.join(rootDir, 'src', 'game');
  const files = walkFiles(gameDir, (_, name) => name.endsWith('.js'));
  const errors = [];
  for (const file of files) {
    const raw = readFileSync(file, 'utf8');
    const stripped = stripCommentsAndStrings(raw);
    const lines = stripped.split('\n');
    for (let i = 0; i < lines.length; i += 1) {
      DOM_GLOBAL_RE.lastIndex = 0;
      let match;
      while ((match = DOM_GLOBAL_RE.exec(lines[i])) !== null) {
        const prevChar = match.index > 0 ? lines[i][match.index - 1] : '';
        if (prevChar === '.') continue;
        errors.push(`${path.relative(rootDir, file)}:${i + 1} 禁止在 src/game/ 中使用 ${match[1]}`);
      }
    }
  }
  return { ok: errors.length === 0, checked: files.length, errors };
}

export function checkExternalResources(rootDir = DEFAULT_ROOT) {
  const files = [];
  const indexHtml = path.join(rootDir, 'index.html');
  if (existsSync(indexHtml)) files.push(indexHtml);
  files.push(...walkFiles(path.join(rootDir, 'styles'), (_, name) => name.endsWith('.css')));
  files.push(
    ...walkFiles(
      path.join(rootDir, 'src'),
      (full, name) => name.endsWith('.js') && !full.includes(`${path.sep}render${path.sep}dev${path.sep}`),
    ),
  );

  const errors = [];
  for (const file of files) {
    const rel = path.relative(rootDir, file);
    const text = readFileSync(file, 'utf8');
    for (const issue of findExternalUrls(text, rel)) {
      errors.push(`${issue.file}:${issue.line} ${issue.reason} (${issue.url})`);
    }
  }
  return { ok: errors.length === 0, checked: files.length, errors };
}

export function checkNoEmoji(rootDir = DEFAULT_ROOT) {
  const files = [];
  const indexHtml = path.join(rootDir, 'index.html');
  if (existsSync(indexHtml)) files.push(indexHtml);
  files.push(...walkFiles(path.join(rootDir, 'src'), (_, name) => name.endsWith('.js')));

  const errors = [];
  for (const file of files) {
    const rel = path.relative(rootDir, file);
    const text = readFileSync(file, 'utf8');
    for (const hit of findEmojiMatches(text)) {
      errors.push(`${rel}:${hit.line}:${hit.col} 禁止出现 Emoji (${hit.char})`);
    }
  }
  return { ok: errors.length === 0, checked: files.length, errors };
}

export function checkZeroDependencies(rootDir = DEFAULT_ROOT) {
  const pkgPath = path.join(rootDir, 'package.json');
  if (!existsSync(pkgPath)) return { ok: true, checked: 0, errors: [] };
  const errors = [];
  let pkg;
  try {
    pkg = JSON.parse(readFileSync(pkgPath, 'utf8'));
  } catch (error) {
    return { ok: false, checked: 1, errors: [`package.json 解析失败: ${error.message}`] };
  }
  if (pkg.type !== 'module') {
    errors.push(`package.json 必须设置 "type": "module"（当前: ${String(pkg.type)}）`);
  }
  for (const field of ['dependencies', 'devDependencies', 'optionalDependencies', 'peerDependencies']) {
    const map = pkg[field];
    if (map && typeof map === 'object' && Object.keys(map).length > 0) {
      errors.push(`package.json 禁止包含 ${field}: ${Object.keys(map).join(', ')}`);
    }
  }
  return { ok: errors.length === 0, checked: 1, errors };
}

export function checkPureEsm(rootDir = DEFAULT_ROOT) {
  const files = walkFiles(path.join(rootDir, 'src'), (_, name) => name.endsWith('.js'));
  const errors = [];
  for (const file of files) {
    const rel = path.relative(rootDir, file);
    const stripped = stripCommentsAndStrings(readFileSync(file, 'utf8'));
    const lines = stripped.split('\n');
    for (let i = 0; i < lines.length; i += 1) {
      CJS_RE.lastIndex = 0;
      const hit = CJS_RE.exec(lines[i]);
      if (hit) {
        errors.push(`${rel}:${i + 1} 禁止 CommonJS 语法 (${hit[0].trim()})，必须使用原生 ES Modules`);
      }
    }
  }
  return { ok: errors.length === 0, checked: files.length, errors };
}

function layerOfRelPath(relPath) {
  const norm = relPath.split(path.sep).join('/');
  if (norm === 'src/main.js') return 'main';
  const match = /^src\/([^/]+)\//.exec(norm);
  return match ? match[1] : null;
}

export function checkLayerBoundaries(rootDir = DEFAULT_ROOT) {
  const srcDir = path.join(rootDir, 'src');
  const files = walkFiles(
    srcDir,
    (full, name) => name.endsWith('.js') && !full.includes(`${path.sep}render${path.sep}dev${path.sep}`),
  );
  const errors = [];
  const staticImportRe = /(?:^|\n)\s*(?:import|export)\s+(?:[\s\S]*?\s+from\s+)?['"]([^'"]+)['"]/g;
  const dynamicImportRe = /\bimport\s*\(\s*['"]([^'"]+)['"]\s*\)/g;

  for (const file of files) {
    const rel = path.relative(rootDir, file);
    const fromLayer = layerOfRelPath(rel);
    const allowed = fromLayer ? LAYER_ALLOWED_TARGETS[fromLayer] : null;
    const code = stripCommentsOnly(readFileSync(file, 'utf8'));
    const refs = [];

    for (const re of [staticImportRe, dynamicImportRe]) {
      re.lastIndex = 0;
      let m;
      while ((m = re.exec(code)) !== null) {
        refs.push({ spec: m[1], line: lineAndColAt(code, m.index).line });
      }
    }

    for (const { spec, line } of refs) {
      if (!spec.startsWith('./') && !spec.startsWith('../')) {
        if (!spec.startsWith('node:')) {
          errors.push(`${rel}:${line} 禁止引入外部/裸模块依赖 "${spec}"`);
        }
        continue;
      }
      const targetAbs = path.resolve(path.dirname(file), spec);
      const targetRel = path.relative(rootDir, targetAbs);
      const targetLayer = layerOfRelPath(targetRel);
      if (!targetLayer) {
        errors.push(`${rel}:${line} 禁止跨出 src/ 导入 "${spec}"`);
        continue;
      }
      if (allowed && !allowed.has(targetLayer)) {
        errors.push(`${rel}:${line} 违反分层边界：src/${fromLayer} 禁止依赖 src/${targetLayer} ("${spec}")`);
      }
    }
  }
  return { ok: errors.length === 0, checked: files.length, errors };
}

export function checkNoNetworkApis(rootDir = DEFAULT_ROOT) {
  const files = walkFiles(
    path.join(rootDir, 'src'),
    (full, name) => name.endsWith('.js') && !full.includes(`${path.sep}render${path.sep}dev${path.sep}`),
  );
  const errors = [];
  for (const file of files) {
    const rel = path.relative(rootDir, file);
    const lines = stripCommentsAndStrings(readFileSync(file, 'utf8')).split('\n');
    for (let i = 0; i < lines.length; i += 1) {
      NETWORK_API_RE.lastIndex = 0;
      const hit = NETWORK_API_RE.exec(lines[i]);
      if (hit) {
        errors.push(`${rel}:${i + 1} 禁止网络请求 API (${hit[0].trim()})`);
      }
    }
  }
  return { ok: errors.length === 0, checked: files.length, errors };
}

export function checkUiAndA11yContracts(rootDir = DEFAULT_ROOT) {
  const errors = [];
  let checked = 0;
  const indexHtml = path.join(rootDir, 'index.html');
  if (existsSync(indexHtml)) {
    checked += 1;
    const html = readFileSync(indexHtml, 'utf8');
    if (!/id=["']game-canvas["']/.test(html)) errors.push('index.html 缺少 #game-canvas');
    if (!/id=["']ui["']/.test(html)) errors.push('index.html 缺少 #ui');
    if (!/<script\b[^>]*type=["']module["'][^>]*src=["'](?:\.\/)?src\/main\.js["']/.test(html)) {
      errors.push('index.html 缺少 type="module" 的 src/main.js 入口脚本');
    }
  }
  const baseCss = path.join(rootDir, 'styles', 'base.css');
  if (existsSync(baseCss)) {
    checked += 1;
    const css = readFileSync(baseCss, 'utf8');
    for (const token of ['--ink-1000', '--paper', '--lamp', '--aqua', '--coral', '--font-sans', '--font-mono']) {
      if (!css.includes(`${token}:`)) errors.push(`styles/base.css 缺少核心设计变量 ${token}`);
    }
  }
  const cssFiles = walkFiles(path.join(rootDir, 'styles'), (_, name) => name.endsWith('.css'));
  if (cssFiles.length > 0) {
    checked += cssFiles.length;
    const hasReduceMedia = cssFiles.some((f) => /@media\s*\(\s*prefers-reduced-motion\s*:\s*reduce\s*\)/.test(readFileSync(f, 'utf8')));
    if (!hasReduceMedia) errors.push('styles/ 缺少 @media (prefers-reduced-motion: reduce) 降动效规则');
  }
  const uiFiles = walkFiles(path.join(rootDir, 'src', 'ui'), (_, name) => name.endsWith('.js'));
  if (uiFiles.length > 0) {
    checked += uiFiles.length;
    const handlesReducedMotion = uiFiles.some((f) => readFileSync(f, 'utf8').includes('reducedMotion'));
    if (!handlesReducedMotion) errors.push('src/ui/ 缺少 reducedMotion 设置支持');
  }
  return { ok: errors.length === 0, checked, errors };
}

export function runProductionChecks(rootDir = DEFAULT_ROOT) {
  const syntax = checkSyntax(rootDir);
  const noDom = checkNoDomInGame(rootDir);
  const external = checkExternalResources(rootDir);
  const emoji = checkNoEmoji(rootDir);
  const zeroDeps = checkZeroDependencies(rootDir);
  const pureEsm = checkPureEsm(rootDir);
  const layers = checkLayerBoundaries(rootDir);
  const noNetwork = checkNoNetworkApis(rootDir);
  const uiA11y = checkUiAndA11yContracts(rootDir);

  const checks = { syntax, noDom, external, emoji, zeroDeps, pureEsm, layers, noNetwork, uiA11y };
  const errors = [
    ...syntax.errors,
    ...noDom.errors,
    ...external.errors,
    ...emoji.errors,
    ...zeroDeps.errors,
    ...pureEsm.errors,
    ...layers.errors,
    ...noNetwork.errors,
    ...uiA11y.errors,
  ];
  return {
    ok: errors.length === 0,
    checks,
    errors,
  };
}

if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  const report = runProductionChecks(DEFAULT_ROOT);
  const { syntax, noDom, external, emoji, zeroDeps, pureEsm, layers, noNetwork, uiA11y } = report.checks;
  console.log(`[check:production] 语法校验: ${syntax.ok ? 'PASS' : 'FAIL'} (${syntax.checked} files)`);
  console.log(`[check:production] 模拟零DOM: ${noDom.ok ? 'PASS' : 'FAIL'} (${noDom.checked} files)`);
  console.log(`[check:production] 禁外链资源: ${external.ok ? 'PASS' : 'FAIL'} (${external.checked} files)`);
  console.log(`[check:production] 禁Emoji文案: ${emoji.ok ? 'PASS' : 'FAIL'} (${emoji.checked} files)`);
  console.log(`[check:production] 零依赖ESM包: ${zeroDeps.ok ? 'PASS' : 'FAIL'} (${zeroDeps.checked} files)`);
  console.log(`[check:production] 纯ESM规范: ${pureEsm.ok ? 'PASS' : 'FAIL'} (${pureEsm.checked} files)`);
  console.log(`[check:production] 分层有向边界: ${layers.ok ? 'PASS' : 'FAIL'} (${layers.checked} files)`);
  console.log(`[check:production] 禁网络请求: ${noNetwork.ok ? 'PASS' : 'FAIL'} (${noNetwork.checked} files)`);
  console.log(`[check:production] 入口与降动效: ${uiA11y.ok ? 'PASS' : 'FAIL'} (${uiA11y.checked} files)`);
  if (!report.ok) {
    for (const err of report.errors) console.error(`  - ${err}`);
    process.exit(1);
  }
}
