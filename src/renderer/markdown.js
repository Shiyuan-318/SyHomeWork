/**
 * Markdown 相关能力：
 * - renderMarkdown：把 Markdown 文本渲染成安全的 DOM（基于 marked，并清理掉原始 HTML 中的危险内容）
 * - 一组编辑辅助函数：在文本框的光标或选区处插入 / 取消 Markdown 标记，并保留 Ctrl+Z 撤销能力
 *
 * marked 通过 app:// 协议提供（见 main.js 中的 resolvePageFile），路径对应 package.json 里的依赖版本。
 */

import { marked } from './vendor/marked.esm.js';

marked.use({ gfm: true, breaks: true });

/* ------------------------------------------------------------------ */
/* 渲染                                                                */
/* ------------------------------------------------------------------ */

const ALLOWED_TAGS = new Set([
  'A', 'BLOCKQUOTE', 'BR', 'CODE', 'DEL', 'EM', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'HR', 'IMG',
  'INPUT', 'LI', 'OL', 'P', 'PRE', 'S', 'STRONG', 'SUB', 'SUP', 'TABLE', 'TBODY', 'TD', 'TH',
  'THEAD', 'TR', 'UL',
]);

const KEPT_ATTRIBUTES = new Set([
  'href', 'src', 'alt', 'title', 'start', 'align', 'type', 'checked', 'colspan', 'rowspan',
]);

function isSafeUrl(value) {
  const url = value.trim();
  if (url === '') return true;
  if (/^(?:https?:|file:|mailto:)/i.test(url)) return true;
  if (/^data:image\//i.test(url)) return true;
  // 不带协议的相对地址和页内锚点
  return !/^[a-z][a-z0-9+.-]*:/i.test(url);
}

/** 只保留 Markdown 输出需要的标签与属性，其余（脚本、事件属性、危险链接等）全部移除 */
function sanitize(root) {
  for (const element of [...root.querySelectorAll('*')]) {
    if (!element.isConnected) continue;
    if (!ALLOWED_TAGS.has(element.tagName)) {
      element.remove();
      continue;
    }
    if (element.tagName === 'INPUT') {
      // 任务列表的复选框：仅保留勾选状态，且不可编辑
      if (element.getAttribute('type') !== 'checkbox') {
        element.remove();
        continue;
      }
      for (const attribute of [...element.attributes]) {
        if (attribute.name !== 'type' && attribute.name !== 'checked') {
          element.removeAttribute(attribute.name);
        }
      }
      element.setAttribute('disabled', '');
      continue;
    }
    for (const attribute of [...element.attributes]) {
      const name = attribute.name.toLowerCase();
      const isUrl = name === 'href' || name === 'src';
      if (!KEPT_ATTRIBUTES.has(name) || (isUrl && !isSafeUrl(attribute.value))) {
        element.removeAttribute(attribute.name);
      }
    }
  }
}

/** 把 Markdown 文本渲染为 DocumentFragment */
export function renderMarkdown(text) {
  const source = typeof text === 'string' ? text : '';
  const html = source.trim() === '' ? '' : marked.parse(source);
  const doc = new DOMParser().parseFromString(html, 'text/html');
  sanitize(doc.body);
  for (const anchor of doc.body.querySelectorAll('a[href]')) {
    anchor.classList.add(/^file:/i.test(anchor.getAttribute('href')) ? 'link-file' : 'link-web');
  }
  const fragment = document.createDocumentFragment();
  while (doc.body.firstChild) {
    fragment.append(doc.body.firstChild);
  }
  return fragment;
}

/* ------------------------------------------------------------------ */
/* 编辑辅助                                                            */
/* ------------------------------------------------------------------ */

function selectionOf(textarea) {
  return { start: textarea.selectionStart, end: textarea.selectionEnd };
}

/**
 * 用 text 替换 [start, end) 的内容，并把光标放到 [selectStart, selectEnd)。
 * 优先使用 execCommand，这样可以保留输入框原有的撤销记录（Ctrl+Z 能撤回插入的标记）。
 */
function commit(textarea, start, end, text, selectStart, selectEnd) {
  textarea.focus();
  textarea.setSelectionRange(start, end);
  let done = false;
  try {
    done = text === ''
      ? document.execCommand('delete')
      : document.execCommand('insertText', false, text);
  } catch {
    done = false;
  }
  if (!done) {
    textarea.setRangeText(text, start, end, 'end');
    textarea.dispatchEvent(new Event('input', { bubbles: true }));
  }
  if (selectStart !== undefined) {
    textarea.setSelectionRange(selectStart, selectEnd ?? selectStart);
  }
}

/** 选区覆盖的整行范围（含行首到行尾，不含末尾换行符） */
function lineBlock(textarea) {
  const value = textarea.value;
  const { start, end } = selectionOf(textarea);
  const from = value.lastIndexOf('\n', start - 1) + 1;
  let to = value.indexOf('\n', end);
  if (to === -1) to = value.length;
  // 选区末尾停在行首时（选中的是上一行的换行符），不把后面那一行算进来
  if (end > start && value[end - 1] === '\n') to = end - 1;
  return { from, to, text: value.slice(from, to) };
}

/** 对选区涉及的每一行应用 transform；返回值与原行相同时不产生修改 */
function transformLines(textarea, transform) {
  const block = lineBlock(textarea);
  const updated = block.text.split('\n').map((line, index) => transform(line, index)).join('\n');
  if (updated === block.text) return;
  commit(textarea, block.from, block.to, updated, block.from, block.from + updated.length);
}

/** 用 before / after 包住选区；如果已经包住了则取消包裹。没有选区时插入一组标记并选中占位文字 */
export function wrapSelection(textarea, before, after, placeholder = '文字') {
  const value = textarea.value;
  let { start, end } = selectionOf(textarea);
  // 把选区收缩到非空白字符上：空格或换行被包进标记里会让 Markdown 不生效
  while (start < end && /\s/.test(value[start])) start += 1;
  while (end > start && /\s/.test(value[end - 1])) end -= 1;

  const alreadyWrapped =
    start < end &&
    value.slice(Math.max(0, start - before.length), start) === before &&
    value.slice(end, end + after.length) === after;

  if (alreadyWrapped) {
    const innerStart = start - before.length;
    const innerEnd = innerStart + (end - start);
    commit(textarea, innerStart, end + after.length, value.slice(start, end), innerStart, innerEnd);
    return;
  }

  const selected = value.slice(start, end) || placeholder;
  const innerStart = start + before.length;
  commit(textarea, start, end, before + selected + after, innerStart, innerStart + selected.length);
}

/** 标题：无标题 → 一级 → 二级 → 三级 → 无标题，循环切换 */
export function cycleHeading(textarea) {
  transformLines(textarea, (line) => {
    const match = /^(#{1,6})\s+(.*)$/.exec(line);
    if (!match) return `# ${line}`;
    if (match[1].length < 3) return `${'#'.repeat(match[1].length + 1)} ${match[2]}`;
    return match[2];
  });
}

const QUOTE_PREFIX = /^(\s*)>\s?/;
const BULLET_PREFIX = /^(\s*)[-+*]\s+/;
const ORDERED_PREFIX = /^(\s*)\d+[.)]\s+/;
const ANY_LIST_PREFIX = /^(\s*)(?:[-+*]|\d+[.)])\s+/;

/**
 * 引用 / 无序列表 / 有序列表。选区内的行如果都已带同类标记则全部取消，否则统一换成指定类型
 * （例如已有的无序列表点“有序列表”会变成编号列表）。
 * kind：'quote' | 'bullet' | 'ordered'
 */
export function toggleLinePrefix(textarea, kind) {
  const block = lineBlock(textarea);
  const ownPattern = kind === 'quote' ? QUOTE_PREFIX : kind === 'bullet' ? BULLET_PREFIX : ORDERED_PREFIX;
  // 替换时去掉已有的任意一种列表标记
  const anyPattern = kind === 'quote' ? QUOTE_PREFIX : ANY_LIST_PREFIX;
  const lines = block.text.split('\n');
  const nonEmpty = lines.filter((line) => line.trim() !== '');
  const allMarked = nonEmpty.length > 0 && nonEmpty.every((line) => ownPattern.test(line));

  transformLines(textarea, (line, index) => {
    const stripped = line.replace(anyPattern, '$1');
    if (allMarked) return stripped;
    const indent = stripped.match(/^\s*/)[0];
    const content = stripped.slice(indent.length);
    // 无序列表和引用中的空行保持为空行；有序列表需要连续编号，空行也占用序号
    if (content === '' && kind !== 'ordered') return '';
    if (kind === 'quote') return `${indent}> ${content}`;
    if (kind === 'bullet') return `${indent}- ${content}`;
    return `${indent}${index + 1}. ${content}`;
  });
}

/** 行内代码 */
export function wrapCode(textarea) {
  wrapSelection(textarea, '`', '`', '代码');
}

/** 代码块：有选区时包住选中内容；没有选区时插入一个空的代码块 */
export function insertCodeBlock(textarea) {
  const value = textarea.value;
  const { start, end } = selectionOf(textarea);
  const selected = value.slice(start, end);

  if (selected.trim() === '') {
    const lead = start === 0 || value[start - 1] === '\n' ? '' : '\n';
    const fence = `${lead}\`\`\`\n\n\`\`\`\n`;
    const caret = start + lead.length + 4;
    commit(textarea, start, start, fence, caret, caret);
    return;
  }

  const lead = start === 0 || value[start - 1] === '\n' ? '' : '\n';
  const tail = end === value.length || value[end] === '\n' ? '' : '\n';
  const text = `${lead}\`\`\`\n${selected}\n\`\`\`${tail}`;
  const caret = start + lead.length + 4;
  commit(textarea, start, end, text, caret, caret + selected.length);
}

/** 链接：选中的文字作为链接文字；如果选中的是一个网址，则把它作为链接地址 */
export function insertLink(textarea, url = 'https://') {
  const value = textarea.value;
  const { start, end } = selectionOf(textarea);
  const selected = value.slice(start, end);
  const label = selected === '' ? '链接文字' : selected;
  const target = /^(?:https?:|file:)/i.test(selected.trim()) ? selected.trim() : url;
  const text = `[${label}](${target})`;
  const urlStart = start + label.length + 3;
  // 选中链接地址，输入时直接替换
  commit(textarea, start, end, text, urlStart, urlStart + target.length);
}

/** 用 text 替换当前选中的内容，光标移到插入内容之后 */
export function replaceSelection(textarea, text) {
  const { start, end } = selectionOf(textarea);
  const caret = start + text.length;
  commit(textarea, start, end, text, caret, caret);
}

/**
 * 在光标处插入若干行文本，不影响输入框里已有的内容；append 为 true（或文本框从未获得过焦点）时追加到末尾。
 * 必要时在前面补换行，保证插入的内容从新的一行开始。
 */
export function insertLines(textarea, text, { append = false } = {}) {
  const value = textarea.value;
  const hasSelection = textarea.selectionStart !== textarea.selectionEnd;
  // 从未点进过输入框，或者正选中一段文字时，追加到末尾，避免插进选中的内容中间
  const useCaret = !append && !hasSelection && textarea.dataset.touched === '1';
  const start = useCaret ? textarea.selectionStart : value.length;

  let lead = '';
  if (start > 0 && value[start - 1] !== '\n') lead += '\n';
  // 光标还停在未闭合的代码块里时，先补上结束的围栏，避免链接被包进代码块
  const fences = (value.slice(0, start).match(/^[ \t]*(?:```|~~~)/gm) || []).length;
  if (fences % 2 === 1) lead += '```\n';

  // 只在光标处插入，不替换输入框里选中的文字
  commit(textarea, start, start, lead + text, start + lead.length, start + lead.length + text.length);
}

/** 让文本框高度跟随内容（最小高度由 CSS 的 min-height 决定） */
export function fitTextarea(textarea) {
  textarea.style.height = 'auto';
  textarea.style.height = `${textarea.scrollHeight}px`;
}
