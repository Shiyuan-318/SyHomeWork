/**
 * SyHomeWork 渲染进程入口
 *
 * 数据结构（保存在 userData/homework.json）：
 *   { version, activeId, records: [record] }
 *   record：{ id, title, createdAt, updatedAt, subjects: { <科目 key>: { content, countdown } } }
 *   records 按创建时间倒序排列。
 */

import { SUBJECTS, SUBJECT_BY_KEY, SUBJECT_KEYS } from './subjects.js';
import { icon } from './icons.js';
import {
  renderMarkdown,
  wrapSelection,
  cycleHeading,
  toggleLinePrefix,
  wrapCode,
  insertCodeBlock,
  insertLink,
  insertLines,
  replaceSelection,
  fitTextarea,
} from './markdown.js';
import {
  CountdownRing,
  mountCountdownMenu,
  createCountdown,
  pauseCountdown,
  resumeCountdown,
  finishCountdown,
  remainingOf,
  normalizeCountdown,
  formatLength,
} from './countdown.js';
import { openMenu, closeMenu, menuItem, menuSeparator } from './context-menu.js';
import { createMasonryLayout } from './layout.js';

const api = window.syhw;

const state = {
  records: [],
  activeId: null,
  query: '',
  /** 所有科目的默认显示方式：'edit' | 'preview' */
  mode: 'edit',
  /** 主题设置：'system' | 'light' | 'dark'（由主进程保存） */
  themePreference: 'system',
};

/** 科目 key → { root, textarea, preview, count, ring } */
const cards = new Map();
/** 科目 key → 'edit' | 'preview'（只保存在内存里） */
const cardModes = new Map();
/** 顶部 Markdown 工具栏当前作用的科目 key；null 表示还没有选择科目 */
let toolbarTarget = null;
/** 卡片的自动排列 */
let masonry = null;
/** 作业字号的设置（允许范围、步长、默认值）以及当前使用的字号 */
const FONT = window.syhw.fontSizeSettings();
let fontSize = FONT.value || FONT.default;

const els = {
  search: document.getElementById('search'),
  searchClear: document.getElementById('search-clear'),
  newButton: document.getElementById('btn-new'),
  list: document.getElementById('record-list'),
  recordCount: document.getElementById('record-count'),
  version: document.getElementById('app-version'),
  saveState: document.getElementById('save-state'),
  title: document.getElementById('record-title'),
  meta: document.getElementById('record-meta'),
  modeSwitch: document.getElementById('mode-switch'),
  toolbar: document.getElementById('md-toolbar'),
  themeButton: document.getElementById('btn-theme'),
  fontSmaller: document.getElementById('font-smaller'),
  fontLarger: document.getElementById('font-larger'),
  fontValue: document.getElementById('font-value'),
  deleteButton: document.getElementById('btn-delete'),
  boardWrap: document.getElementById('board-wrap'),
  board: document.getElementById('board'),
};

/** 顶部工具栏上的 Markdown 按钮，作用于当前正在编辑的科目 */
const TOOLBAR = [
  { id: 'bold', name: '粗体', hint: '**文字**', shortcut: 'Ctrl+B', iconName: 'bold', run: (ta) => wrapSelection(ta, '**', '**', '粗体') },
  { id: 'italic', name: '斜体', hint: '*文字*', shortcut: 'Ctrl+I', iconName: 'italic', run: (ta) => wrapSelection(ta, '*', '*', '斜体') },
  { id: 'strike', name: '删除线', hint: '~~文字~~', iconName: 'strike', run: (ta) => wrapSelection(ta, '~~', '~~', '删除线') },
  { id: 'heading', name: '标题', hint: '# 标题', iconName: 'heading', run: cycleHeading },
  { id: 'quote', name: '引用', hint: '> 引用', iconName: 'quote', run: (ta) => toggleLinePrefix(ta, 'quote') },
  { id: 'bullet', name: '无序列表', hint: '- 列表项', iconName: 'list-ul', run: (ta) => toggleLinePrefix(ta, 'bullet') },
  { id: 'ordered', name: '有序列表', hint: '1. 列表项', iconName: 'list-ol', run: (ta) => toggleLinePrefix(ta, 'ordered') },
  { id: 'code', name: '行内代码', hint: '`代码`', iconName: 'code', run: wrapCode },
  { id: 'codeblock', name: '代码块', hint: '```', iconName: 'code-block', run: insertCodeBlock },
  { id: 'link', name: '链接', hint: '[文字](地址)', iconName: 'link', run: (ta) => insertLink(ta) },
];

/* ------------------------------------------------------------------ */
/* 工具函数                                                            */
/* ------------------------------------------------------------------ */

const WEEKDAYS = '日一二三四五六';
const pad = (number) => String(number).padStart(2, '0');

function createId() {
  return `r${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
}

function defaultTitle(timestamp) {
  const date = new Date(timestamp);
  return `${date.getMonth() + 1}月${date.getDate()}日 周${WEEKDAYS[date.getDay()]}`;
}

function formatClock(timestamp) {
  const date = new Date(timestamp);
  return `${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function formatListTime(timestamp) {
  const date = new Date(timestamp);
  const now = new Date();
  const dayStart = (value) => new Date(value.getFullYear(), value.getMonth(), value.getDate()).getTime();
  const dayDiff = Math.round((dayStart(now) - dayStart(date)) / 86400000);
  if (dayDiff === 0) return `今天 ${formatClock(timestamp)}`;
  if (dayDiff === 1) return `昨天 ${formatClock(timestamp)}`;
  const day = `${date.getMonth() + 1}月${date.getDate()}日`;
  return date.getFullYear() === now.getFullYear() ? `${day} ${formatClock(timestamp)}` : `${date.getFullYear()}年${day}`;
}

function formatFullTime(timestamp) {
  const date = new Date(timestamp);
  return `${date.getFullYear()}年${date.getMonth() + 1}月${date.getDate()}日 ${formatClock(timestamp)}`;
}

/** 省略今年的年份：12月14日 21:45 */
function formatShortTime(timestamp) {
  const date = new Date(timestamp);
  const day = `${date.getMonth() + 1}月${date.getDate()}日`;
  return date.getFullYear() === new Date().getFullYear() ? `${day} ${formatClock(timestamp)}` : formatFullTime(timestamp);
}

function isSameDay(a, b) {
  const first = new Date(a);
  const second = new Date(b);
  return first.getFullYear() === second.getFullYear() && first.getMonth() === second.getMonth() && first.getDate() === second.getDate();
}

function activeRecord() {
  return state.records.find((record) => record.id === state.activeId) || null;
}

function cardOf(element) {
  const root = element && element.closest ? element.closest('.card') : null;
  return root ? cards.get(root.dataset.subject) || null : null;
}

/** 去掉一行文字里的 Markdown 标记，用作列表里的摘要 */
function plainText(line) {
  return line
    .replace(/^\s*(?:#{1,6}|>|[-+*]|\d+[.)])\s+/, '')
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/[*_`~]+/g, '');
}

function previewText(record) {
  for (const subject of SUBJECTS) {
    const line = record.subjects[subject.key].content
      .split('\n')
      .map((item) => item.trim())
      .find(Boolean);
    if (line) return `${subject.name} · ${plainText(line)}`;
  }
  return '';
}

function recordMatches(record, query) {
  if (record.title.toLowerCase().includes(query)) return true;
  return SUBJECT_KEYS.some((key) => record.subjects[key].content.toLowerCase().includes(query));
}

/* ------------------------------------------------------------------ */
/* 数据                                                                */
/* ------------------------------------------------------------------ */

function createRecord(now = Date.now()) {
  const subjects = {};
  for (const key of SUBJECT_KEYS) subjects[key] = { content: '', countdown: null };
  return { id: createId(), title: defaultTitle(now), createdAt: now, updatedAt: now, subjects };
}

/** 校正从磁盘读出的记录，补齐缺失字段，保证结构完整 */
function normalizeRecord(raw) {
  const source = raw && typeof raw === 'object' ? raw : {};
  const now = Date.now();
  const createdAt = Number.isFinite(source.createdAt) ? source.createdAt : now;
  const record = {
    id: typeof source.id === 'string' && source.id ? source.id : createId(),
    title: typeof source.title === 'string' && source.title.trim() ? source.title.trim() : defaultTitle(createdAt),
    createdAt,
    updatedAt: Number.isFinite(source.updatedAt) ? source.updatedAt : createdAt,
    subjects: {},
  };
  for (const key of SUBJECT_KEYS) {
    const subject = source.subjects && typeof source.subjects[key] === 'object' ? source.subjects[key] : {};
    record.subjects[key] = {
      content: typeof subject.content === 'string' ? subject.content : '',
      countdown: normalizeCountdown(subject.countdown),
    };
  }
  return record;
}

let saveTimer = null;
let writeChain = Promise.resolve();
let saveErrorReported = false;

const SAVE_STATE_TEXT = {
  saved: ['check', '已自动保存'],
  pending: ['restart', '有尚未保存的修改'],
  saving: ['restart', '正在保存…'],
  error: ['x', '保存失败，正在重试'],
};

function setSaveState(kind) {
  if (els.saveState.dataset.kind === kind) return;
  els.saveState.dataset.kind = kind;
  const [iconName, text] = SAVE_STATE_TEXT[kind];
  els.saveState.querySelector('.save-icon').innerHTML = icon(iconName, 13);
  els.saveState.querySelector('.save-text').textContent = text;
}

/** 延迟保存：连续输入时合并成一次写入 */
function scheduleSave(delay = 350) {
  setSaveState('pending');
  clearTimeout(saveTimer);
  saveTimer = setTimeout(persist, delay);
}

/** 立即保存。多次调用会依次排队，返回的 Promise 在写入完成后结束 */
function persist() {
  clearTimeout(saveTimer);
  saveTimer = null;
  writeChain = writeChain.then(writeToDisk);
  return writeChain;
}

async function writeToDisk() {
  setSaveState('saving');
  try {
    await api.saveData({
      version: 1,
      savedAt: Date.now(),
      activeId: state.activeId,
      records: [...state.records].sort((a, b) => b.createdAt - a.createdAt),
    });
    saveErrorReported = false;
    setSaveState('saved');
  } catch (error) {
    setSaveState('error');
    if (!saveErrorReported) {
      saveErrorReported = true;
      api.alert({
        title: '保存失败',
        message: '作业数据未能写入磁盘，请不要关闭窗口。',
        detail: String(error && error.message ? error.message : error),
      });
    }
    saveTimer = setTimeout(persist, 5000);
  }
}

/* ------------------------------------------------------------------ */
/* 左侧：作业列表                                                      */
/* ------------------------------------------------------------------ */

let listRefreshTimer = null;

function scheduleListRefresh() {
  clearTimeout(listRefreshTimer);
  listRefreshTimer = setTimeout(renderList, 300);
}

function renderList() {
  clearTimeout(listRefreshTimer);
  listRefreshTimer = null;
  const query = state.query.trim().toLowerCase();
  const visible = query ? state.records.filter((record) => recordMatches(record, query)) : state.records;

  const fragment = document.createDocumentFragment();
  for (const record of visible) fragment.append(renderRecordItem(record));
  if (visible.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'list-empty';
    if (query) {
      empty.append('没有找到包含');
      const strong = document.createElement('strong');
      strong.textContent = `“${state.query.trim()}”`;
      empty.append(strong, '的作业');
    } else {
      empty.textContent = '还没有作业，点击「新建作业」开始记录。';
    }
    fragment.append(empty);
  }
  els.list.replaceChildren(fragment);

  els.searchClear.hidden = state.query === '';
  els.recordCount.textContent = query ? `找到 ${visible.length} 份作业` : `共 ${state.records.length} 份作业`;
}

function renderRecordItem(record) {
  const item = document.createElement('div');
  item.className = record.id === state.activeId ? 'record active' : 'record';
  item.dataset.id = record.id;
  item.innerHTML = `
    <div class="record-top"><span class="record-title"></span><span class="record-time"></span></div>
    <div class="record-dots"></div>
    <div class="record-preview"></div>
  `;
  item.querySelector('.record-title').textContent = record.title;
  item.querySelector('.record-time').textContent = formatListTime(record.createdAt);

  const dots = item.querySelector('.record-dots');
  for (const subject of SUBJECTS) {
    const data = record.subjects[subject.key];
    const dot = document.createElement('span');
    dot.className = `dot subject-${subject.key}`;
    if (data.content.trim() !== '') dot.classList.add('filled');
    if (data.countdown && data.countdown.state === 'running') dot.classList.add('ticking');
    dot.title = `${subject.name}${data.countdown && data.countdown.state === 'running' ? '（倒计时中）' : ''}`;
    dots.append(dot);
  }

  const preview = item.querySelector('.record-preview');
  const text = previewText(record);
  if (text) preview.textContent = text;
  return item;
}

function showRecord(id, { focusFirst = false } = {}) {
  closeMenu();
  state.activeId = id;
  // 换了一份作业之后，需要重新点进某个科目，工具栏才会作用到它
  setToolbarTarget(null);
  const record = activeRecord();
  els.title.value = record ? record.title : '';
  renderMeta(record);

  for (const [key, card] of cards) {
    const subject = record ? record.subjects[key] : { content: '', countdown: null };
    card.textarea.value = subject.content;
    delete card.textarea.dataset.touched;
    applyCardMode(key, cardModes.get(key) || state.mode, subject.content);
    updateCount(card, subject.content);
    card.ring.render(subject.countdown);
  }

  els.boardWrap.scrollTop = 0;
  renderList();

  if (focusFirst) {
    // 新建作业后直接进入可以输入的状态：优先聚焦第一个处于编辑状态的科目，全部是预览状态时改为聚焦标题
    const editable = [...cards.values()].find((card) => cardModes.get(card.root.dataset.subject) === 'edit');
    if (editable) editable.textarea.focus();
    else startRename();
  }
}

function renderMeta(record) {
  if (!record) {
    els.meta.textContent = '';
    return;
  }
  const parts = [`创建于 ${formatShortTime(record.createdAt)}`];
  // 与创建时间不在同一分钟时才显示最后编辑时间；同一天只显示时刻，让这一行尽量短
  if (record.updatedAt - record.createdAt > 60000) {
    parts.push(`最后编辑 ${isSameDay(record.createdAt, record.updatedAt) ? formatClock(record.updatedAt) : formatShortTime(record.updatedAt)}`);
  }
  els.meta.textContent = parts.join('　·　');
  document.title = `${record.title} - SyHomeWork`;
}

function addRecord() {
  const record = createRecord();
  // 同一天新建多份作业时，给默认标题加上序号以便区分
  const baseTitle = record.title;
  for (let n = 2; state.records.some((item) => item.title === record.title); n += 1) {
    record.title = `${baseTitle}（${n}）`;
  }
  state.records.unshift(record);
  showRecord(record.id, { focusFirst: true });
  persist();
}

async function deleteRecord(id) {
  const index = state.records.findIndex((record) => record.id === id);
  if (index === -1) return;
  const record = state.records[index];
  const confirmed = await api.confirm({
    title: '删除作业',
    message: `确定删除「${record.title}」吗？`,
    detail: '六个科目的内容和倒计时会一并删除，此操作无法撤销。',
    confirmText: '删除',
  });
  if (!confirmed) return;

  state.records.splice(index, 1);
  let next = state.records[Math.min(index, state.records.length - 1)];
  if (!next) {
    next = createRecord();
    state.records.push(next);
  }
  showRecord(next.id);
  persist();
}

function startRename() {
  els.title.focus();
  els.title.select();
}

/* ------------------------------------------------------------------ */
/* 右侧：科目卡片                                                      */
/* ------------------------------------------------------------------ */

function buildBoard() {
  const fragment = document.createDocumentFragment();
  for (const subject of SUBJECTS) fragment.append(createCard(subject).root);
  els.board.append(fragment);

  // 卡片被拉伸填满窗口时，它自身的尺寸不会变，但里面的内容变多以后需要重新排列。
  // 所以除了卡片本身，还要观察每个卡片里的输入框和预览区域。
  const content = [];
  for (const card of cards.values()) content.push(card.textarea, card.preview);
  masonry = createMasonryLayout({
    board: els.board,
    scroller: els.boardWrap,
    measure: (item) => naturalHeightOf(cards.get(item.dataset.subject)),
    watch: content,
    minColumnWidth: minColumnWidthForFont,
  });
}

/* ------------------------------------------------------------------ */
/* 作业字号                                                            */
/* ------------------------------------------------------------------ */

/** 字号越大，卡片需要越宽，否则一行放不下几个字 */
function minColumnWidthForFont() {
  return Math.max(290, Math.round(fontSize * 15));
}

/** 把字号写入页面样式，并更新右上角按钮的状态（不重新排列、不保存） */
function paintFontSize() {
  const style = document.documentElement.style;
  style.setProperty('--content-size', `${fontSize}px`);
  style.setProperty('--scale', String(fontSize / 17));
  els.fontValue.textContent = String(fontSize);
  els.fontSmaller.disabled = fontSize <= FONT.min;
  els.fontLarger.disabled = fontSize >= FONT.max;
}

/** 设置作业字号：更新显示、重新排列卡片，并保存下来 */
function setFontSize(size) {
  const next = Math.min(FONT.max, Math.max(FONT.min, size));
  if (next === fontSize) return;
  fontSize = next;
  paintFontSize();
  masonry.layout();
  api.saveFontSize(fontSize).catch(() => {});
}

/**
 * 卡片由内容决定的高度，不包括为了填满窗口而拉伸出来的部分。
 * 卡片本身可能被设置了拉伸后的高度，所以要从里面的三个部分（标题、内容、底部）分别读取后再相加。
 * 如果调整了卡片内部的结构，这里也要跟着修改。
 */
function naturalHeightOf(card) {
  const cardStyle = getComputedStyle(card.root);
  const bodyStyle = getComputedStyle(card.body);
  let text = 0;
  for (const element of card.body.children) text = Math.max(text, element.offsetHeight);
  const body = text + Number.parseFloat(bodyStyle.paddingTop) + Number.parseFloat(bodyStyle.paddingBottom);
  const frame = Number.parseFloat(cardStyle.borderTopWidth) + Number.parseFloat(cardStyle.borderBottomWidth);
  const minHeight = Number.parseFloat(cardStyle.minHeight) || 0;
  return Math.max(card.head.offsetHeight + body + card.foot.offsetHeight + frame, minHeight);
}

/** 创建顶部共用的 Markdown 工具栏 */
function buildToolbar() {
  for (const definition of TOOLBAR) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'tool';
    button.dataset.tool = definition.id;
    button.setAttribute('aria-label', definition.name);
    button.title = `${definition.name}　${definition.hint}${definition.shortcut ? `（${definition.shortcut}）` : ''}`;
    button.innerHTML = icon(definition.iconName, 15);
    els.toolbar.append(button);
  }

  // 按下按钮时不让输入框失去焦点，这样标记会插入到原来的光标位置
  els.toolbar.addEventListener('mousedown', (event) => {
    if (event.target.closest('.tool')) event.preventDefault();
  });
  els.toolbar.addEventListener('click', (event) => {
    const button = event.target.closest('.tool');
    const definition = TOOLBAR.find((item) => item.id === button?.dataset.tool);
    if (definition && toolbarTarget) runTool(cards.get(toolbarTarget), definition);
  });

  setToolbarTarget(null);
}

/** 指定工具栏当前作用于哪个科目；传 null 表示还没有选择科目，按钮置灰 */
function setToolbarTarget(key) {
  toolbarTarget = key;
  const subject = key ? SUBJECT_BY_KEY.get(key) : null;
  const toolbar = els.toolbar;
  // 带上该科目的颜色
  toolbar.classList.remove(...SUBJECT_KEYS.map((item) => `subject-${item}`));
  if (subject) {
    toolbar.classList.add(`subject-${key}`);
    delete toolbar.dataset.empty;
  } else {
    toolbar.dataset.empty = 'true';
  }
  toolbar.querySelector('.toolbar-target-name').textContent = subject ? subject.name : '未选择科目';
  for (const button of toolbar.querySelectorAll('.tool')) button.disabled = !subject;
}

function createCard(subject) {
  const root = document.createElement('article');
  root.className = `card subject-${subject.key}`;
  root.dataset.subject = subject.key;
  root.innerHTML = `
    <header class="card-head">
      <span class="subject-badge">${subject.abbr}</span>
      <h2 class="subject-name">${subject.name}</h2>
      <div class="mode-switch" role="group" aria-label="${subject.name}的显示方式">
        <button type="button" data-mode="edit" title="编辑 Markdown" aria-label="编辑">${icon('pencil', 14)}</button>
        <button type="button" data-mode="preview" title="预览效果" aria-label="预览">${icon('eye', 15)}</button>
      </div>
    </header>
    <div class="card-body">
      <textarea spellcheck="false" aria-label="${subject.name}作业"></textarea>
      <div class="md" hidden></div>
    </div>
    <footer class="card-foot"><span class="count"></span></footer>
    <svg class="timer-ring" aria-hidden="true">
      <rect class="timer-track"></rect>
      <rect class="timer-bar" pathLength="100"></rect>
    </svg>
    <button type="button" class="timer-badge" hidden><span class="timer-icon"></span><span class="timer-text"></span></button>
    <div class="drop-hint" aria-hidden="true"><div class="drop-hint-box">${icon('paperclip', 20)}<span>松开，添加文件链接</span></div></div>
  `;

  const key = subject.key;
  const textarea = root.querySelector('textarea');
  textarea.placeholder = `${subject.placeholder}支持 Markdown，也可以把文件直接拖进来`;
  const card = {
    root,
    textarea,
    preview: root.querySelector('.md'),
    count: root.querySelector('.count'),
    // 以下三个部分的高度之和就是卡片由内容决定的高度，见 naturalHeightOf
    head: root.querySelector('.card-head'),
    body: root.querySelector('.card-body'),
    foot: root.querySelector('.card-foot'),
    ring: new CountdownRing(root),
  };

  root.querySelector('.mode-switch').addEventListener('click', (event) => {
    const button = event.target.closest('[data-mode]');
    if (button) setCardMode(key, button.dataset.mode);
  });

  textarea.addEventListener('focus', () => {
    textarea.dataset.touched = '1';
    // 正在编辑哪个科目，顶部的工具栏就作用于哪个科目
    setToolbarTarget(key);
  });
  textarea.addEventListener('input', () => onContentInput(key, card));

  // 卡片宽度变化（窗口缩放）后重新计算输入框高度
  new ResizeObserver(() => fitTextarea(textarea)).observe(root.querySelector('.card-body'));

  cards.set(key, card);
  return card;
}

/** 执行工具栏上的 Markdown 按钮；预览状态下会先切回编辑 */
function runTool(card, tool) {
  const key = card.root.dataset.subject;
  if (cardModes.get(key) !== 'edit') setCardMode(key, 'edit');
  if (card.textarea.dataset.touched !== '1') {
    // 还没有点进过这个输入框：默认在末尾插入
    card.textarea.dataset.touched = '1';
    const end = card.textarea.value.length;
    card.textarea.setSelectionRange(end, end);
  }
  tool.run(card.textarea);
  onContentInput(key, card);
}

function setCardMode(key, mode) {
  const record = activeRecord();
  applyCardMode(key, mode, record ? record.subjects[key].content : '');
}

function applyCardMode(key, mode, content) {
  const card = cards.get(key);
  const editing = mode === 'edit';
  cardModes.set(key, mode);
  for (const button of card.root.querySelectorAll('.mode-switch button')) {
    button.classList.toggle('on', button.dataset.mode === mode);
  }
  card.textarea.hidden = !editing;
  card.preview.hidden = editing;
  if (editing) {
    fitTextarea(card.textarea);
  } else {
    card.preview.replaceChildren(renderMarkdown(content));
    if (content.trim() === '') {
      const empty = document.createElement('div');
      empty.className = 'md-empty';
      empty.textContent = '暂无内容，切换到编辑模式开始记录';
      card.preview.append(empty);
    }
  }
}

/** 一次性切换六个科目的编辑 / 预览状态 */
function setAllModes(mode) {
  state.mode = mode;
  for (const button of els.modeSwitch.querySelectorAll('button')) {
    button.classList.toggle('on', button.dataset.mode === mode);
  }
  for (const key of SUBJECT_KEYS) setCardMode(key, mode);
}

function onContentInput(key, card) {
  const record = activeRecord();
  if (!record) return;
  record.subjects[key].content = card.textarea.value;
  record.updatedAt = Date.now();
  fitTextarea(card.textarea);
  updateCount(card, card.textarea.value);
  scheduleSave();
  scheduleListRefresh();
}

function updateCount(card, content) {
  const characters = content.replace(/\s/g, '').length;
  card.count.textContent = characters === 0 ? '' : `${characters} 字`;
}

/* ------------------------------------------------------------------ */
/* 倒计时                                                              */
/* ------------------------------------------------------------------ */

function setCountdown(record, key, countdown) {
  record.subjects[key].countdown = countdown;
  if (record.id === state.activeId) cards.get(key).ring.render(countdown);
  renderList();
  persist();
}

/** 每 250ms 刷新一次：更新边框上的剩余时间，并处理刚刚走完的倒计时 */
function tick() {
  const now = Date.now();
  const activeId = state.activeId;
  let finished = false;
  for (const record of state.records) {
    for (const key of SUBJECT_KEYS) {
      const countdown = record.subjects[key].countdown;
      if (!countdown) continue;
      if (countdown.state !== 'running') continue;
      if (remainingOf(countdown, now) > 0) {
        if (record.id === activeId) cards.get(key).ring.render(countdown, now);
        continue;
      }
      record.subjects[key].countdown = finishCountdown(countdown);
      if (record.id === activeId) cards.get(key).ring.render(record.subjects[key].countdown, now);
      announceFinished(record, key, countdown.total);
      finished = true;
    }
  }
  if (finished) {
    renderList();
    persist();
  }
}

function announceFinished(record, key, total) {
  const subjectName = SUBJECT_BY_KEY.get(key).name;
  playFinishSound();
  api.notify({ title: `${subjectName}倒计时结束`, body: `「${record.title}」的 ${formatLength(total)}倒计时已经结束` });
}

let audioContext = null;

/** 倒计时结束时的三声提示音（没有音频设备时静默） */
function playFinishSound() {
  try {
    audioContext = audioContext || new AudioContext();
    const start = audioContext.currentTime;
    [0, 0.22, 0.44].forEach((offset, index) => {
      const oscillator = audioContext.createOscillator();
      const gain = audioContext.createGain();
      oscillator.type = 'sine';
      oscillator.frequency.value = index === 2 ? 1046.5 : 783.99;
      gain.gain.setValueAtTime(0.0001, start + offset);
      gain.gain.exponentialRampToValueAtTime(0.16, start + offset + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + offset + 0.2);
      oscillator.connect(gain).connect(audioContext.destination);
      oscillator.start(start + offset);
      oscillator.stop(start + offset + 0.22);
    });
  } catch {
    // 忽略：无法播放声音不影响倒计时
  }
}

function currentCountdown(record, key, stateName) {
  const countdown = record.subjects[key].countdown;
  return countdown && countdown.state === stateName ? countdown : null;
}

function openSubjectMenu(card, event) {
  const key = card.root.dataset.subject;
  const definition = SUBJECT_BY_KEY.get(key);
  const record = activeRecord();
  if (!record) return;

  openMenu(event.clientX, event.clientY, (menu) => {
    mountCountdownMenu(menu, {
      subjectName: definition.name,
      countdown: record.subjects[key].countdown,
      actions: {
        onStart: (total) => {
          closeMenu();
          setCountdown(record, key, createCountdown(total));
        },
        onPause: () => {
          closeMenu();
          const countdown = currentCountdown(record, key, 'running');
          if (countdown) setCountdown(record, key, pauseCountdown(countdown));
        },
        onResume: () => {
          closeMenu();
          const countdown = currentCountdown(record, key, 'paused');
          if (countdown) setCountdown(record, key, resumeCountdown(countdown));
        },
        onRestart: () => {
          closeMenu();
          const countdown = record.subjects[key].countdown;
          if (countdown) setCountdown(record, key, createCountdown(countdown.total));
        },
        onStop: () => {
          closeMenu();
          setCountdown(record, key, null);
        },
      },
    });

    // 在输入框里点右键：附带剪切 / 复制 / 粘贴 / 全选
    const textarea = card.textarea;
    if (event.target === textarea) {
      const start = textarea.selectionStart;
      const end = textarea.selectionEnd;
      const selected = textarea.value.slice(start, end);
      const row = document.createElement('div');
      row.className = 'menu-controls';
      row.append(
        menuItem({
          iconName: 'scissors',
          label: '剪切',
          disabled: selected === '',
          onClick: () => {
            api.writeClipboard(selected);
            textarea.focus();
            textarea.setSelectionRange(start, end);
            replaceSelection(textarea, '');
          },
        }),
        menuItem({
          iconName: 'copy',
          label: '复制',
          disabled: selected === '',
          onClick: () => api.writeClipboard(selected),
        }),
        menuItem({
          iconName: 'clipboard',
          label: '粘贴',
          onClick: async () => {
            const text = await api.readClipboard();
            textarea.focus();
            textarea.setSelectionRange(start, end);
            replaceSelection(textarea, text);
          },
        }),
        menuItem({
          iconName: 'text-select',
          label: '全选',
          onClick: () => {
            textarea.focus();
            textarea.select();
          },
        }),
      );
      menu.append(menuSeparator(), row);
    }

    menu.append(
      menuSeparator(),
      menuItem({
        iconName: 'eraser',
        label: '清空本科目内容',
        danger: true,
        disabled: record.subjects[key].content === '',
        onClick: () => clearSubject(record, key),
      }),
    );
  });
}

async function clearSubject(record, key) {
  const confirmed = await api.confirm({
    title: '清空科目',
    message: `确定清空「${SUBJECT_BY_KEY.get(key).name}」的内容吗？`,
    detail: '已添加的文件链接也会一并删除，此操作无法撤销。',
    confirmText: '清空',
  });
  if (!confirmed || activeRecord() !== record) return;
  record.subjects[key].content = '';
  record.updatedAt = Date.now();
  const card = cards.get(key);
  card.textarea.value = '';
  delete card.textarea.dataset.touched;
  applyCardMode(key, cardModes.get(key) || state.mode, '');
  updateCount(card, '');
  renderList();
  renderMeta(record);
  persist();
}

/* ------------------------------------------------------------------ */
/* 拖入文件                                                            */
/* ------------------------------------------------------------------ */

let dragOverCard = null;
let dragClearTimer = null;

function hasFiles(event) {
  return Array.from((event.dataTransfer && event.dataTransfer.types) || []).includes('Files');
}

function setDragOver(card) {
  if (dragOverCard === card) return;
  if (dragOverCard) dragOverCard.root.classList.remove('drag-over');
  dragOverCard = card;
  if (card) card.root.classList.add('drag-over');
}

async function addDroppedFiles(card, fileList) {
  const paths = Array.from(fileList)
    .map((file) => api.pathForFile(file))
    .filter(Boolean);
  if (paths.length === 0) return;
  const record = activeRecord();
  if (!record) return;

  const key = card.root.dataset.subject;
  const urls = await api.fileUrls(paths);
  const lines = paths.map((filePath, index) => {
    const name = filePath.split(/[\\/]/).pop().replace(/([[\]])/g, '\\$1');
    // 文件名里的括号在链接中转义，否则会提前结束 Markdown 链接
    const url = urls[index].replace(/[()]/g, (character) => `%${character.charCodeAt(0).toString(16).toUpperCase()}`);
    return `- [${name}](${url})`;
  });

  if (cardModes.get(key) !== 'edit') setCardMode(key, 'edit');
  insertLines(card.textarea, lines.join('\n'));
  onContentInput(key, card);
}

function bindDropEvents() {
  // 拖拽经过时始终阻止默认行为，否则松开鼠标后窗口会直接跳去打开这个文件
  window.addEventListener('dragover', (event) => {
    if (!hasFiles(event)) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'copy';
    setDragOver(cardOf(event.target));
    // dragover 会持续触发；停止触发说明已经离开窗口，此时清除高亮
    clearTimeout(dragClearTimer);
    dragClearTimer = setTimeout(() => setDragOver(null), 350);
  });

  // 拖出窗口时立即取消高亮
  window.addEventListener('dragleave', (event) => {
    if (hasFiles(event) && event.relatedTarget === null) setDragOver(null);
  });

  window.addEventListener('drop', (event) => {
    if (!hasFiles(event)) return;
    event.preventDefault();
    clearTimeout(dragClearTimer);
    const card = cardOf(event.target);
    setDragOver(null);
    if (card) addDroppedFiles(card, event.dataTransfer.files);
  });
}

/* ------------------------------------------------------------------ */
/* 主题                                                                */
/* ------------------------------------------------------------------ */

const darkScheme = window.matchMedia('(prefers-color-scheme: dark)');
const THEME_OPTIONS = [
  { value: 'system', label: '跟随系统', iconName: 'monitor' },
  { value: 'light', label: '浅色', iconName: 'sun' },
  { value: 'dark', label: '深色', iconName: 'moon' },
];

/** 按钮图标表示当前实际使用的主题 */
function paintThemeButton(dark) {
  els.themeButton.innerHTML = icon(dark ? 'moon' : 'sun', 16);
  els.themeButton.title = `主题：当前为${dark ? '深色' : '浅色'}，点击切换`;
}

/**
 * 主题由主进程统一管理（nativeTheme）：切换时页面样式、窗口背景和系统窗口按钮会一起变化，
 * 设置保存在用户数据目录的 settings.json 中，下次启动时自动恢复。
 */
function initTheme() {
  darkScheme.addEventListener('change', () => paintThemeButton(darkScheme.matches));

  els.themeButton.addEventListener('click', () => {
    const bounds = els.themeButton.getBoundingClientRect();
    openMenu(bounds.left, bounds.bottom + 6, (menu) => {
      for (const option of THEME_OPTIONS) {
        menu.append(
          menuItem({
            iconName: option.iconName,
            label: option.label,
            checked: option.value === state.themePreference,
            onClick: async () => {
              const next = await api.setTheme(option.value);
              state.themePreference = next.preference;
              paintThemeButton(next.dark);
            },
          }),
        );
      }
    });
  });

  return api.getTheme().then((theme) => {
    state.themePreference = theme.preference;
    paintThemeButton(theme.dark);
  });
}

/* ------------------------------------------------------------------ */
/* 全局事件                                                            */
/* ------------------------------------------------------------------ */

function mountStaticIcons() {
  document.querySelector('.search-icon').innerHTML = icon('search', 15);
  els.searchClear.innerHTML = icon('x', 13);
  els.newButton.querySelector('.btn-icon').innerHTML = icon('plus', 16);
  els.deleteButton.querySelector('.btn-icon').innerHTML = icon('trash', 15);
  els.modeSwitch.querySelector('[data-mode="edit"] .seg-icon').innerHTML = icon('pencil', 14);
  els.modeSwitch.querySelector('[data-mode="preview"] .seg-icon').innerHTML = icon('eye', 15);
  setSaveState('saved');
}

function bindEvents() {
  els.search.addEventListener('input', () => {
    state.query = els.search.value;
    renderList();
  });

  els.searchClear.addEventListener('click', () => {
    els.search.value = '';
    state.query = '';
    renderList();
    els.search.focus();
  });

  els.newButton.addEventListener('click', addRecord);
  els.deleteButton.addEventListener('click', () => {
    const record = activeRecord();
    if (record) deleteRecord(record.id);
  });

  els.list.addEventListener('click', (event) => {
    const item = event.target.closest('.record');
    if (item && item.dataset.id !== state.activeId) showRecord(item.dataset.id);
  });

  els.list.addEventListener('dblclick', (event) => {
    const item = event.target.closest('.record');
    if (!item) return;
    if (item.dataset.id !== state.activeId) showRecord(item.dataset.id);
    startRename();
  });

  els.list.addEventListener('contextmenu', (event) => {
    const item = event.target.closest('.record');
    if (!item) return;
    event.preventDefault();
    const record = state.records.find((entry) => entry.id === item.dataset.id);
    if (!record) return;
    openMenu(event.clientX, event.clientY, (menu) => {
      menu.append(
        menuItem({
          iconName: 'pencil',
          label: '重命名',
          onClick: () => {
            if (state.activeId !== record.id) showRecord(record.id);
            startRename();
          },
        }),
        menuItem({ iconName: 'trash', label: '删除这份作业', danger: true, onClick: () => deleteRecord(record.id) }),
      );
    });
  });

  els.title.addEventListener('input', () => {
    const record = activeRecord();
    if (!record) return;
    record.title = els.title.value;
    record.updatedAt = Date.now();
    scheduleSave();
    scheduleListRefresh();
  });
  els.title.addEventListener('blur', () => {
    const record = activeRecord();
    if (!record) return;
    record.title = els.title.value.trim() || defaultTitle(record.createdAt);
    els.title.value = record.title;
    scheduleSave();
    scheduleListRefresh();
    renderMeta(record);
  });
  els.title.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' || event.key === 'Escape') {
      if (event.key === 'Escape') els.title.value = activeRecord()?.title || '';
      event.preventDefault();
      els.title.blur();
    }
  });

  els.modeSwitch.addEventListener('click', (event) => {
    const button = event.target.closest('[data-mode]');
    if (button) setAllModes(button.dataset.mode);
  });

  // 作业字号：右上角的按钮，以及按住 Ctrl 滚动鼠标滚轮
  els.fontSmaller.addEventListener('click', () => setFontSize(fontSize - FONT.step));
  els.fontLarger.addEventListener('click', () => setFontSize(fontSize + FONT.step));
  els.fontValue.addEventListener('click', () => setFontSize(FONT.default));
  let wheelDelta = 0;
  let wheelTimer = null;
  els.boardWrap.addEventListener(
    'wheel',
    (event) => {
      if (!event.ctrlKey) return;
      event.preventDefault();
      // 鼠标滚轮每格滚动量较大；触控板会连续产生很小的滚动量，所以先累积，够一定大小再调整一次
      wheelDelta += event.deltaY;
      clearTimeout(wheelTimer);
      wheelTimer = setTimeout(() => {
        wheelDelta = 0;
      }, 200);
      if (Math.abs(wheelDelta) < 40) return;
      setFontSize(fontSize + (wheelDelta < 0 ? FONT.step : -FONT.step));
      wheelDelta = 0;
    },
    { passive: false },
  );

  // 科目卡片：右键菜单、边框上的倒计时徽标、预览里的链接
  els.board.addEventListener('contextmenu', (event) => {
    const card = cardOf(event.target);
    if (!card) return;
    event.preventDefault();
    openSubjectMenu(card, event);
  });

  els.board.addEventListener('click', async (event) => {
    const card = cardOf(event.target);
    if (!card) return;
    const record = activeRecord();
    if (!record) return;
    const key = card.root.dataset.subject;

    const badge = event.target.closest('.timer-badge');
    if (badge) {
      const countdown = record.subjects[key].countdown;
      if (!countdown) return;
      if (countdown.state === 'running') setCountdown(record, key, pauseCountdown(countdown));
      else if (countdown.state === 'paused') setCountdown(record, key, resumeCountdown(countdown));
      else setCountdown(record, key, null);
      return;
    }

    const anchor = event.target.closest('.md a[href]');
    if (anchor) {
      event.preventDefault();
      const result = await api.openLink(anchor.getAttribute('href'));
      if (!result.ok) {
        api.alert({ title: '无法打开链接', message: '链接指向的文件或网页打不开', detail: result.error });
      }
    }
  });

  bindDropEvents();

  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && !event.target.closest('.context-menu')) {
      if (document.activeElement === els.search && els.search.value !== '') {
        els.search.value = '';
        state.query = '';
        renderList();
      } else if (document.activeElement?.matches('.card textarea, #record-title')) {
        document.activeElement.blur();
      }
      return;
    }

    const command = event.ctrlKey || event.metaKey;
    if (!command || event.altKey) return;
    const key = event.key.toLowerCase();

    if (key === 'f') {
      event.preventDefault();
      els.search.focus();
      els.search.select();
    } else if (key === 'n' && !event.shiftKey) {
      event.preventDefault();
      addRecord();
    } else if (key === 'e' && !event.shiftKey) {
      event.preventDefault();
      setAllModes(state.mode === 'edit' ? 'preview' : 'edit');
    } else if (key === 's') {
      event.preventDefault();
      persist();
    } else if (key === 'b' || key === 'i') {
      const card = cardOf(event.target);
      if (card && event.target.matches('textarea')) {
        event.preventDefault();
        runTool(card, TOOLBAR.find((tool) => tool.id === (key === 'b' ? 'bold' : 'italic')));
      }
    }
  });

  // 窗口最小化或切到后台时立即保存
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && saveTimer) persist();
  });
}

/* ------------------------------------------------------------------ */
/* 启动                                                                */
/* ------------------------------------------------------------------ */

async function init() {
  mountStaticIcons();
  buildToolbar();
  // 先用保存过的字号，再创建卡片，这样页面第一次显示时的字号和排布就是对的
  paintFontSize();
  buildBoard();
  bindEvents();
  setAllModes('edit');
  initTheme();
  setInterval(tick, 250);

  const [data, info] = await Promise.all([
    api.loadData().catch((error) => {
      console.error('读取作业数据失败', error);
      return null;
    }),
    api.appInfo(),
  ]);
  els.version.textContent = `${info.name} v${info.version}`;

  state.records = ((data && Array.isArray(data.records)) ? data.records : [])
    .map(normalizeRecord)
    .sort((a, b) => b.createdAt - a.createdAt);
  let current = data && state.records.find((record) => record.id === data.activeId);
  if (!current) {
    current = state.records[0] || createRecord();
    if (state.records.length === 0) state.records.push(current);
  }

  // 关闭窗口前，先把还没写入的内容保存下来
  api.onFlush(async () => {
    try {
      await Promise.race([persist(), new Promise((resolve) => setTimeout(resolve, 1000))]);
    } finally {
      api.flushed().catch(() => {});
    }
  });

  showRecord(current.id);
}

init();
