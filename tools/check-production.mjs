#!/usr/bin/env node
// 生产静态门禁脚本：
// 1) src/ 下所有 .js 文件执行 node --check 语法校验
// 2) src/game/ 下禁止 DOM / Window / Storage / RAF 依赖
// 3) 禁止外部 HTTP/HTTPS CDN、外部字体/图片/音频引用
// 4) 游戏文案与内容配置禁止出现 Emoji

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

export function runProductionChecks(rootDir = DEFAULT_ROOT) {
  const syntax = checkSyntax(rootDir);
  const noDom = checkNoDomInGame(rootDir);
  const external = checkExternalResources(rootDir);
  const emoji = checkNoEmoji(rootDir);

  const checks = { syntax, noDom, external, emoji };
  const errors = [
    ...syntax.errors,
    ...noDom.errors,
    ...external.errors,
    ...emoji.errors,
  ];
  return {
    ok: errors.length === 0,
    checks,
    errors,
  };
}

if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  const report = runProductionChecks(DEFAULT_ROOT);
  const { syntax, noDom, external, emoji } = report.checks;
  console.log(`[check:production] 语法校验: ${syntax.ok ? 'PASS' : 'FAIL'} (${syntax.checked} files)`);
  console.log(`[check:production] 模拟零DOM: ${noDom.ok ? 'PASS' : 'FAIL'} (${noDom.checked} files)`);
  console.log(`[check:production] 禁外链资源: ${external.ok ? 'PASS' : 'FAIL'} (${external.checked} files)`);
  console.log(`[check:production] 禁Emoji文案: ${emoji.ok ? 'PASS' : 'FAIL'} (${emoji.checked} files)`);
  if (!report.ok) {
    for (const err of report.errors) console.error(`  - ${err}`);
    process.exit(1);
  }
}
