'use strict';

/**
 * preload：在隔离的渲染进程与主进程之间暴露一组受控的接口（window.syhw）。
 * 渲染进程本身没有 Node 权限，只能调用这里列出的方法。
 */

const { contextBridge, ipcRenderer, webUtils } = require('electron');

contextBridge.exposeInMainWorld(
  'syhw',
  Object.freeze({
    /** 读取磁盘上的全部数据，文件不存在时返回 null */
    loadData: () => ipcRenderer.invoke('data:load'),
    /** 把全部数据写入磁盘 */
    saveData: (payload) => ipcRenderer.invoke('data:save', payload),
    /** 把拖入的本地文件路径转换为 file:// 链接 */
    fileUrls: (paths) => ipcRenderer.invoke('file:urls', paths),
    /** 打开链接：网页交给系统浏览器，本地文件用默认程序打开 */
    openLink: (href) => ipcRenderer.invoke('file:open', href),
    readClipboard: () => ipcRenderer.invoke('clipboard:read'),
    writeClipboard: (text) => ipcRenderer.invoke('clipboard:write', text),
    /** 确认对话框，返回 true 表示用户确认 */
    confirm: (options) => ipcRenderer.invoke('dialog:confirm', options),
    /** 错误提示对话框 */
    alert: (options) => ipcRenderer.invoke('dialog:alert', options),
    /** 系统通知 */
    notify: (options) => ipcRenderer.invoke('app:notify', options),
    appInfo: () => ipcRenderer.invoke('app:info'),
    /** 当前主题：{ preference: 'system' | 'light' | 'dark', dark: boolean } */
    getTheme: () => ipcRenderer.invoke('theme:get'),
    /** 设置主题，返回设置后的主题状态 */
    setTheme: (value) => ipcRenderer.invoke('theme:set', value),
    /** 作业字号的设置：{ min, max, step, default, value }，value 为 null 表示还没有保存过 */
    fontSizeSettings: () => ipcRenderer.sendSync('font-size:initial'),
    /** 保存作业字号 */
    saveFontSize: (value) => ipcRenderer.invoke('font-size:save', value),
    /** 取得拖拽事件中 File 对象对应的本地路径 */
    pathForFile: (file) => {
      try {
        return webUtils.getPathForFile(file);
      } catch {
        return '';
      }
    },
    /** 窗口即将关闭：需要立即保存 */
    onFlush: (callback) => ipcRenderer.on('app:flush', () => callback()),
    /** 通知主进程保存已完成 */
    flushed: () => ipcRenderer.invoke('app:flushed'),
  }),
);
