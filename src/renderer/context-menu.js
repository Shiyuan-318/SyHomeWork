/**
 * 自定义右键菜单。
 * openMenu(x, y, build) 在指定位置弹出一个菜单，build(menu) 负责往里填充内容；
 * 点击菜单外部、按 Esc、窗口失焦或缩放时自动关闭。
 */

import { icon } from './icons.js';

let currentMenu = null;

function onPointerDown(event) {
  if (currentMenu && !currentMenu.contains(event.target)) closeMenu();
}

function onKeyDown(event) {
  if (event.key === 'Escape') closeMenu();
}

export function closeMenu() {
  if (!currentMenu) return;
  const menu = currentMenu;
  currentMenu = null;
  menu.remove();
  document.removeEventListener('pointerdown', onPointerDown, true);
  document.removeEventListener('keydown', onKeyDown, true);
  window.removeEventListener('blur', closeMenu);
  window.removeEventListener('resize', closeMenu);
}

export function openMenu(x, y, build) {
  closeMenu();
  const menu = document.createElement('div');
  menu.className = 'context-menu';
  menu.setAttribute('role', 'menu');
  build(menu);
  document.body.append(menu);
  currentMenu = menu;

  // 位置：尽量靠近鼠标，同时不超出窗口
  const { width, height } = menu.getBoundingClientRect();
  const margin = 8;
  const left = Math.min(x, window.innerWidth - width - margin);
  const top = Math.min(y, window.innerHeight - height - margin);
  menu.style.left = `${Math.max(margin, left)}px`;
  menu.style.top = `${Math.max(margin, top)}px`;

  document.addEventListener('pointerdown', onPointerDown, true);
  document.addEventListener('keydown', onKeyDown, true);
  window.addEventListener('blur', closeMenu);
  window.addEventListener('resize', closeMenu);
  return menu;
}

/** 普通菜单项；disabled 为 true 时不可点击，checked 为 true 时在右侧显示对勾（用于单选） */
export function menuItem({ iconName, label, hint = '', danger = false, disabled = false, checked = false, onClick }) {
  const el = document.createElement('button');
  el.type = 'button';
  el.className = `menu-item${danger ? ' danger' : ''}`;
  el.setAttribute('role', 'menuitem');
  if (disabled) el.disabled = true;
  const iconSlot = document.createElement('span');
  iconSlot.className = 'menu-item-icon';
  iconSlot.innerHTML = iconName ? icon(iconName, 15) : '';
  const labelSlot = document.createElement('span');
  labelSlot.className = 'menu-item-label';
  labelSlot.textContent = label;
  el.append(iconSlot, labelSlot);
  if (hint) {
    const hintSlot = document.createElement('span');
    hintSlot.className = 'menu-item-hint';
    hintSlot.textContent = hint;
    el.append(hintSlot);
  }
  if (checked) {
    const mark = document.createElement('span');
    mark.className = 'menu-item-check';
    mark.innerHTML = icon('check', 15);
    el.append(mark);
  }
  if (checked) {
    el.setAttribute('role', 'menuitemradio');
    el.setAttribute('aria-checked', 'true');
  }
  el.addEventListener('click', () => {
    closeMenu();
    onClick();
  });
  return el;
}

export function menuSeparator() {
  const el = document.createElement('div');
  el.className = 'menu-separator';
  return el;
}
