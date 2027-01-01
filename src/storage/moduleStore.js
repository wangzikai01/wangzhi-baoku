// ============================================================
// moduleStore.js —— 模块存储层（应用箱的"仓库"）
//
// 存放在哪：App 的私有目录（documentDirectory）
//   <私有目录>/modules-index.json   模块清单（谁、什么时候导入的、打开过几次）
//   <私有目录>/modules/<id>.html    每个模块的代码本体
//
// 为什么放私有目录：卸载 App 才会清空，用户可以随便清缓存，模块不会丢。
//
// 【重要】expo-file-system 在 SDK 54 换过 API。
//   新 API（本文件用的）：Paths / File / Directory，方法是同步的
//   旧 API 已经移到 'expo-file-system/legacy'
// ============================================================

import { validHtml } from './updates.js';
import { Directory, File, Paths } from 'expo-file-system';

const INDEX_FILE_NAME = 'modules-index.json';
const MODULES_DIR_NAME = 'modules';

// ------------------------------------------------------------
// 基础工具
// ------------------------------------------------------------

// 模块目录（不存在就建一个）
function getModulesDir() {
  const dir = new Directory(Paths.document, MODULES_DIR_NAME);
  if (!dir.exists) {
    dir.create({ intermediates: true, idempotent: true });
  }
  return dir;
}

// 清单文件对象（不一定存在）
function getIndexFile() {
  return new File(Paths.document, INDEX_FILE_NAME);
}

// 生成形如 2026-02-20 的日期字符串
function todayString() {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

// 生成唯一 id
function genId() {
  return 'm' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
}

// ------------------------------------------------------------
// 读 / 写清单
// ------------------------------------------------------------

function readIndex(file) {
  if (!file.exists) return null;
  try {
    const data = JSON.parse(file.textSync());
    return Array.isArray(data) ? data : null;
  } catch {
    return null;
  }
}

function indexBackup() {
  return new File(Paths.document, INDEX_FILE_NAME + '.bak');
}

export function loadModules() {
  const file = getIndexFile();
  const backup = indexBackup();
  if (!file.exists && !backup.exists) return [];
  const list = readIndex(file) || readIndex(backup);
  if (!list) throw new Error('模块清单损坏，已停止写入以保护原数据');
  return list;
}

function writeIndex(file, data) {
  if (!file.exists) file.create();
  file.write(data);
  if (file.textSync() !== data) throw new Error('清单写入不完整');
}

function saveModules(list) {
  const file = getIndexFile();
  const before = JSON.stringify(loadModules());
  const backup = indexBackup();
  if (readIndex(file) || !backup.exists) writeIndex(backup, before);
  try {
    writeIndex(file, JSON.stringify(list));
  } catch (error) {
    writeIndex(file, before);
    throw error;
  }
}

// ------------------------------------------------------------
// 对外功能
// ------------------------------------------------------------

// 导入一个模块：把 HTML 内容存成文件，并在清单里加一条记录
// 返回新建的记录
export function addModule(name, html) {
  const id = genId();
  const fileName = `${id}.html`;

  // 1. 写代码文件
  const dir = getModulesDir();
  const file = new File(dir, fileName);
  if (!file.exists) file.create();
  file.write(html);

  // 2. 写清单记录
  const record = {
    id,
    name: name || '未命名模块',
    fileName,
    importedAt: todayString(), // 导入时间 = 安装时间
    openCount: 0,
    lastOpenedAt: null,
    size: file.size || 0,
  };
  const list = loadModules();
  list.unshift(record);
  saveModules(list);

  return record;
}

// 读取某个模块的 HTML 源码
export function readModuleHtml(record) {
  const file = new File(getModulesDir(), record.fileName);
  if (!file.exists) return '';
  return file.textSync();
}

// 记录"打开了一次"
export function markOpened(id) {
  const list = loadModules().map((m) =>
    m.id === id
      ? { ...m, openCount: (m.openCount || 0) + 1, lastOpenedAt: todayString() }
      : m
  );
  saveModules(list);
  return list;
}

// 删除模块（同时删掉文件）
export function removeModule(id) {
  const list = loadModules();
  const target = list.find((m) => m.id === id);
  if (target?.builtin) throw new Error('内置模块不可删除');
  if (target) {
    const file = new File(getModulesDir(), target.fileName);
    if (file.exists) file.delete();
  }
  const next = list.filter((m) => m.id !== id);
  saveModules(next);
  return next;
}

// 重命名
export function renameModule(id, name) {
  const next = loadModules().map((m) => (m.id === id ? { ...m, name } : m));
  saveModules(next);
  return next;
}

// ------------------------------------------------------------
// key 标识内置功能，id 标识设备上的 WebView 存储空间。迁移时保留原 id。
function snapshot(record) {
  const { fileName, version, sha256, size } = record;
  return { fileName, version, sha256, size };
}

function readable(record) {
  if (!record?.sha256) return false;
  try {
    return validHtml(readModuleHtml(record), record.sha256);
  } catch {
    return false;
  }
}

// 先写入独立文件并回读校验，再切换清单。上一版留给回退使用。
function install(list, record, pkg, previous) {
  const fileName = record.id + '-' + genId() + '.html';
  const file = new File(getModulesDir(), fileName);
  const next = {
    ...record, fileName, version: pkg.version, sha256: pkg.sha256,
    previous, updatedAt: todayString(),
  };
  try {
    file.create();
    file.write(pkg.html);
    if (!readable(next)) throw new Error('写入校验失败');
    next.size = file.size;
    saveModules(record.fileName
      ? list.map(m => m.id === record.id ? next : m)
      : [next, ...list]);
  } catch (error) {
    if (file.exists) file.delete();
    throw error;
  }
  for (const old of [record, record.previous]) {
    if (old?.fileName && old.fileName !== previous?.fileName) {
      try {
        const stale = new File(getModulesDir(), old.fileName);
        if (stale.exists) stale.delete();
      } catch { /* 清理失败不影响已安装版本 */ }
    }
  }
  return next;
}

export function ensureBuiltinModule(mod) {
  const list = loadModules();
  const existing = list.find(m => m.builtin && m.key === mod.key)
    || list.find(m => m.builtin && !m.key && [mod.legacyName, mod.name].includes(m.name));
  const record = existing
    ? { ...existing, key: mod.key, name: mod.name }
    : { id: genId(), key: mod.key, builtin: true, name: mod.name,
        importedAt: todayString(), openCount: 0, lastOpenedAt: null };
  delete record.skipSync;
  // 旧版在线文件没有校验信息，且旧容器实际运行的是内置包。
  if (record.version >= mod.version && readable(record)) {
    if (existing.name !== mod.name) saveModules(list.map(m => m.id === record.id ? record : m));
    return record;
  }
  if (record.previous?.version > mod.version && readable(record.previous)) {
    return rollbackModule(record.id);
  }
  return install(list, record, mod, null);
}

export function updateModule(id, pkg) {
  const list = loadModules();
  const current = list.find(m => m.id === id && m.builtin);
  if (!current || pkg.version <= current.version || !readable(current)) {
    throw new Error('本地版本已变化或损坏，请重启后重试');
  }
  return install(list, current, pkg, snapshot(current));
}

export function rollbackModule(id) {
  const list = loadModules();
  const current = list.find(m => m.id === id && m.builtin);
  if (!readable(current?.previous)) throw new Error('没有可用的备份');
  const restored = { ...current, ...current.previous, previous: null };
  saveModules(list.map(m => m.id === id ? restored : m));
  const old = new File(getModulesDir(), current.fileName);
  try { if (old.exists) old.delete(); } catch { /* 回退已生效 */ }
  return restored;
}
