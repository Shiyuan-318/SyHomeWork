/**
 * 倒计时
 * 每个科目最多有一个倒计时，保存在作业数据里（subject.countdown）：
 *   { total, remaining, endsAt, state }
 *   - running：按绝对时间 endsAt 计算剩余时间，所以重启软件之后依然准确
 *   - paused / done：remaining 记录剩余的毫秒数
 */

import { icon } from './icons.js';

/** 右键菜单里的快捷时长（分钟） */
export const PRESETS = [5, 10, 15, 20, 25, 30, 45, 60];

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;

export function createCountdown(total, now = Date.now()) {
  return { total, remaining: total, endsAt: now + total, state: 'running' };
}

export function pauseCountdown(countdown, now = Date.now()) {
  return { ...countdown, state: 'paused', remaining: remainingOf(countdown, now), endsAt: null };
}

export function resumeCountdown(countdown, now = Date.now()) {
  return { ...countdown, state: 'running', endsAt: now + countdown.remaining };
}

export function finishCountdown(countdown) {
  return { ...countdown, state: 'done', remaining: 0, endsAt: null };
}

export function remainingOf(countdown, now = Date.now()) {
  if (!countdown) return 0;
  if (countdown.state === 'running') return Math.max(0, countdown.endsAt - now);
  return Math.max(0, countdown.remaining);
}

/** 载入数据时校正状态：软件关闭期间已经走完的倒计时直接标记为结束 */
export function normalizeCountdown(raw, now = Date.now()) {
  if (!raw || typeof raw !== 'object') return null;
  const state = raw.state;
  const total = Number(raw.total);
  const remaining = Number(raw.remaining);
  if (!['running', 'paused', 'done'].includes(state) || !Number.isFinite(total) || total <= 0) {
    return null;
  }
  if (state === 'running') {
    if (!Number.isFinite(raw.endsAt)) return null;
    const countdown = { total, remaining: total, endsAt: raw.endsAt, state };
    return remainingOf(countdown, now) <= 0 ? finishCountdown(countdown) : countdown;
  }
  return { total, remaining: Number.isFinite(remaining) ? Math.min(Math.max(remaining, 0), total) : total, endsAt: null, state };
}

/** 29:59 或 1:29:59 */
export function formatDuration(ms) {
  // 向上取整：刚开始计时显示 30:00，而不是立刻变成 29:59
  const total = Math.max(0, Math.ceil(ms / 1000));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  const mm = String(minutes).padStart(2, '0');
  const ss = String(seconds).padStart(2, '0');
  return hours > 0 ? `${hours}:${mm}:${ss}` : `${mm}:${ss}`;
}

export function formatLength(ms) {
  const minutes = Math.round(ms / MINUTE);
  if (minutes < 60) return `${minutes} 分钟`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest === 0 ? `${hours} 小时` : `${hours} 小时 ${rest} 分钟`;
}

/* ------------------------------------------------------------------ */
/* 边框倒计时                                                          */
/* ------------------------------------------------------------------ */

const STROKE = 3;
/** SVG 比卡片四周各超出的距离 */
const MARGIN = 4;
const RADIUS = 17.5;

/**
 * 让卡片的边框变成倒计时：
 * 一圈描边随剩余时间逐渐缩短，剩余时间显示在嵌于上边框的小徽标里。
 */
export class CountdownRing {
  constructor(card) {
    this.card = card;
    this.bar = card.querySelector('.timer-bar');
    this.track = card.querySelector('.timer-track');
    this.badge = card.querySelector('.timer-badge');
    this.badgeIcon = this.badge.querySelector('.timer-icon');
    this.badgeText = this.badge.querySelector('.timer-text');
    this.badgeState = null;
    this.fraction = undefined;
    this.width = 0;
    this.height = 0;
    this.observer = new ResizeObserver(() => this.measure());
    this.observer.observe(card);
  }

  /** 卡片尺寸变化（文字增减、窗口缩放）后重新计算边框矩形 */
  measure() {
    const width = this.card.offsetWidth;
    const height = this.card.offsetHeight;
    if (width === this.width && height === this.height) return;
    this.width = width;
    this.height = height;
    // 让描边的中心线正好落在卡片 1px 边框所在的位置上
    const inset = MARGIN + 0.5 - STROKE / 2;
    const rectWidth = width + 2 * MARGIN - 2 * inset;
    const rectHeight = height + 2 * MARGIN - 2 * inset;
    for (const rect of [this.track, this.bar]) {
      rect.setAttribute('x', String(inset));
      rect.setAttribute('y', String(inset));
      rect.setAttribute('width', String(rectWidth));
      rect.setAttribute('height', String(rectHeight));
      rect.setAttribute('rx', String(RADIUS));
      rect.setAttribute('ry', String(RADIUS));
    }
    if (this.fraction !== undefined) this.paint(this.fraction);
  }

  /** fraction：剩余时间占 Total 的比例（0 ~ 1） */
  paint(fraction) {
    this.fraction = fraction;
    if (!this.width) return;
    const width = this.width + 2 * MARGIN;
    const height = this.height + 2 * MARGIN;
    const straight = 2 * (width - 2 * RADIUS) + 2 * (height - 2 * RADIUS);
    const length = straight + 2 * Math.PI * RADIUS;
    // 描边从右上角圆弧的末端开始顺时针延伸，最后缩回到徽标旁边
    const startLength = width - 2 * RADIUS + (Math.PI / 2) * RADIUS;
    const visible = Math.min(1, Math.max(0, fraction)) * 100;
    this.bar.style.strokeDasharray = `${visible} 100`;
    this.bar.style.strokeDashoffset = `${(-startLength / length) * 100}`;
  }

  /** 根据 countdown（可为 null）刷新卡片的边框倒计时显示 */
  render(countdown, now = Date.now()) {
    const card = this.card;
    if (!countdown) {
      card.classList.remove('counting');
      delete card.dataset.state;
      delete card.dataset.phase;
      this.badge.hidden = true;
      this.fraction = undefined;
      this.badgeState = null;
      return;
    }

    const remaining = remainingOf(countdown, now);
    const fraction = countdown.total > 0 ? remaining / countdown.total : 0;
    card.classList.add('counting');
    card.dataset.state = countdown.state;

    let phase = '';
    if (countdown.state === 'running') {
      if (remaining <= MINUTE || fraction <= 0.1) phase = 'danger';
      else if (fraction <= 1 / 3) phase = 'warn';
    }
    if (phase) card.dataset.phase = phase;
    else delete card.dataset.phase;

    this.badge.hidden = false;
    // 图标和提示只在状态变化时更新，计时的过程中只改数字
    if (this.badgeState !== countdown.state) {
      this.badgeState = countdown.state;
      if (countdown.state === 'done') {
        this.badgeIcon.innerHTML = icon('bell', 14);
        this.badge.title = '倒计时结束，点击清除';
      } else if (countdown.state === 'paused') {
        this.badgeIcon.innerHTML = icon('pause', 13);
        this.badge.title = '已暂停，点击继续';
      } else {
        this.badgeIcon.innerHTML = icon('timer', 14);
        this.badge.title = `倒计时中（共 ${formatLength(countdown.total)}），点击暂停`;
      }
    }
    this.badgeText.textContent = countdown.state === 'done' ? '时间到' : formatDuration(remaining);
    this.paint(countdown.state === 'done' ? 0 : fraction);
  }
}

/* ------------------------------------------------------------------ */
/* 右键菜单中的倒计时区域                                              */
/* ------------------------------------------------------------------ */

/**
 * 在右键菜单里填充倒计时区域：快捷时长、自定义时长，以及进行中时的暂停 / 重新计时 / 停止。
 * actions: { onStart(totalMs), onPause(), onResume(), onRestart(), onStop() }
 */
export function mountCountdownMenu(menu, { subjectName, countdown, actions }) {
  const title = document.createElement('div');
  title.className = 'menu-title';
  title.innerHTML = `${icon('timer', 15)}<span>倒计时</span><span class="menu-title-note">${subjectName}</span>`;
  menu.append(title);

  if (countdown) {
    const controls = document.createElement('div');
    controls.className = 'menu-controls';
    const paused = countdown.state !== 'running';
    const done = countdown.state === 'done';
    const buttons = [
      done
        ? { action: 'restart', iconName: 'play', label: '重新开始' }
        : paused
          ? { action: 'resume', iconName: 'play', label: '继续' }
          : { action: 'pause', iconName: 'pause', label: '暂停' },
      done
        ? { action: 'stop', iconName: 'x', label: '清除' }
        : { action: 'restart', iconName: 'restart', label: '重新计时' },
    ];
    if (!done) buttons.push({ action: 'stop', iconName: 'stop', label: '停止' });
    controls.innerHTML = buttons
      .map(
        (item) =>
          `<button type="button" class="menu-btn" data-action="${item.action}">${icon(item.iconName, 14)}<span>${item.label}</span></button>`,
      )
      .join('');
    controls.addEventListener('click', (event) => {
      const button = event.target.closest('[data-action]');
      if (!button) return;
      const action = button.dataset.action;
      if (action === 'pause') actions.onPause();
      else if (action === 'resume') actions.onResume();
      else if (action === 'restart') actions.onRestart();
      else actions.onStop();
    });
    menu.append(controls);
  }

  const presets = document.createElement('div');
  presets.className = 'preset-grid';
  presets.innerHTML = PRESETS.map(
    (minutes) => `<button type="button" class="preset" data-minutes="${minutes}">${minutes}<small>分钟</small></button>`,
  ).join('');
  presets.addEventListener('click', (event) => {
    const button = event.target.closest('[data-minutes]');
    if (button) actions.onStart(Number(button.dataset.minutes) * MINUTE);
  });
  menu.append(presets);

  const custom = document.createElement('div');
  custom.className = 'custom-time';
  const initial = countdown ? countdown.total : 30 * MINUTE;
  custom.innerHTML = `
    <label><input class="time-input" data-unit="h" inputmode="numeric" aria-label="小时"><span>时</span></label>
    <label><input class="time-input" data-unit="m" inputmode="numeric" aria-label="分钟"><span>分</span></label>
    <label><input class="time-input" data-unit="s" inputmode="numeric" aria-label="秒"><span>秒</span></label>
    <button type="button" class="menu-btn primary start-btn">${icon('play', 14)}<span>开始</span></button>
  `;
  const inputs = [...custom.querySelectorAll('.time-input')];
  const units = { h: Math.floor(initial / HOUR), m: Math.floor((initial % HOUR) / MINUTE), s: Math.floor((initial % MINUTE) / 1000) };
  for (const input of inputs) input.value = String(units[input.dataset.unit]);

  const readTotal = () => {
    const value = (unit) => {
      const parsed = Number.parseInt(custom.querySelector(`[data-unit="${unit}"]`).value, 10);
      return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
    };
    return value('h') * HOUR + value('m') * MINUTE + value('s') * 1000;
  };
  const submit = () => {
    const total = readTotal();
    if (total <= 0) {
      custom.classList.add('invalid');
      return;
    }
    actions.onStart(total);
  };
  custom.querySelector('.start-btn').addEventListener('click', submit);
  custom.addEventListener('input', () => custom.classList.remove('invalid'));
  custom.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      submit();
    }
  });
  menu.append(custom);

  // 右键之后可以直接输入分钟数
  window.requestAnimationFrame(() => {
    const minutes = custom.querySelector('[data-unit="m"]');
    if (!countdown) {
      minutes.focus();
      minutes.select();
    }
  });
}
