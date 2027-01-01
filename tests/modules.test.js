const { test, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { registerHooks } = require('node:module');
const { sha256 } = require('js-sha256');
const vm = require('node:vm');

// 用内存文件系统执行实际的存储代码，支持注入写入故障。
const files = new Map();
let fail;
class File {
  constructor(dir, name) { this.name = name; }
  get exists() { return files.has(this.name); }
  get size() { return files.get(this.name).length; }
  create() { files.set(this.name, ''); }
  write(data) {
    if (fail?.test(this.name)) {
      fail = null;
      files.set(this.name, 'partial');
      throw new Error('磁盘已满');
    }
    files.set(this.name, data);
  }
  textSync() { return files.get(this.name); }
  delete() { files.delete(this.name); }
}
globalThis.mockFile = File;
registerHooks({
  resolve(specifier, context, next) {
    if (specifier === 'expo-file-system') return {
      shortCircuit: true, url: 'data:text/javascript,export const File=globalThis.mockFile, Paths={}, Directory=class {exists=true};',
    };
    return next(specifier, context);
  },
});
const store = require('../src/storage/moduleStore.js');
const { fetchUpdate, fetchManifest } = require('../src/storage/updates.js');
const catalog = require('../modules/catalog.json');
const manifest = require('../release/manifest.json');
const base = { ...catalog[0], ...require('../release/ledger.json'), ...manifest.ledger };
const html = base.html.replace('</body>', '<p>新版</p></body>');
const pkg = { version: base.version + 1, html, sha256: sha256(html) };
const index = 'modules-index.json';
beforeEach(() => { files.clear(); fail = null; });

test('全部在线包与安装包一致，题库可以实际解析', async () => {
  global.fetch = async url => ({
    ok: true, json: async () => require('../release/' + new URL(url).pathname.split('/').pop()),
  });
  const remote = await fetchManifest();
  for (const { key } of catalog) {
    const result = await fetchUpdate({ key, version: 0 }, remote);
    assert.equal(result.html, require('../release/' + key + '.json').html);
    if (key === 'exam') {
      const code = result.html.split('<script>')[1].split('</script>')[0];
      const count = vm.runInNewContext(code.slice(0, code.indexOf('//  存储')) + '\nparseBank().length');
      assert.equal(count, 1005);
    }
  }
});

test('旧版迁移、改名和同名导入保留独立 id 和打开次数', () => {
  const imported = store.addModule(base.name, 'original');
  files.set(index, JSON.stringify([imported, { id: 'original', name: base.name,
    builtin: true, skipSync: true, fileName: 'old.html', openCount: 17 }]));
  files.set('old.html', 'broken');
  const migrated = store.ensureBuiltinModule({ ...base, name: '新名称' });
  assert.equal(migrated.id, 'original');
  assert.equal(migrated.openCount, 17);
  assert.equal(store.readModuleHtml(migrated), base.html);
  assert.equal(store.ensureBuiltinModule({ ...base, name: '再次改名' }).id, migrated.id);
  assert.equal(store.loadModules().length, 2);
  assert.equal(store.readModuleHtml(imported), 'original');
});

test('更新后重启读取新版本，回退保留 id 与统计', () => {
  const first = store.ensureBuiltinModule(base);
  store.updateModule(first.id, pkg);
  store.markOpened(first.id);
  assert.equal(store.readModuleHtml(store.ensureBuiltinModule(base)), html);
  const old = store.rollbackModule(first.id);
  assert.equal(old.id, first.id);
  assert.equal(old.openCount, 1);
  assert.equal(store.readModuleHtml(old), base.html);
  assert.throws(() => store.rollbackModule(old.id));
});

test('拒绝过期、同版本冲突、错包、损坏内容和网络错误', async () => {
  const remote = { ledger: pkg };
  assert.equal(await fetchUpdate(base, manifest), null);
  assert.equal(await fetchUpdate({ ...base, version: 99 }, manifest), null);
  await assert.rejects(fetchUpdate({ ...base, sha256: 'bad' }, manifest));
  await assert.rejects(fetchUpdate(base, {}));
  for (const change of [{ key: 'exam' }, { version: 99 }, { html: html + 'x' }]) {
    global.fetch = async () => ({ ok: true, json: async () => ({ key: 'ledger', ...pkg, ...change }) });
    await assert.rejects(fetchUpdate(base, remote));
  }
  global.fetch = async () => ({ ok: false, status: 503 });
  await assert.rejects(fetchUpdate(base, remote), /503/);
});

test('写入失败保留旧文件与清单', () => {
  const old = store.ensureBuiltinModule(base);
  for (const pattern of [/\.html$/, /index\.json$/, /\.bak$/]) {
    fail = pattern;
    assert.throws(() => store.updateModule(old.id, pkg), /磁盘已满/);
    assert.deepEqual(store.loadModules(), [old]);
    assert.equal(store.readModuleHtml(old), base.html);
  }
});

test('损坏的新版自动恢复到上一可用版本，清单损坏可读备份', () => {
  const old = store.ensureBuiltinModule(base);
  store.updateModule(old.id, pkg);
  const next = store.updateModule(old.id, { ...pkg, version: pkg.version + 1 });
  files.set(next.fileName, 'truncated');
  assert.equal(store.ensureBuiltinModule(base).version, pkg.version);
  store.markOpened(old.id);
  files.set(index, 'corrupt');
  assert.equal(store.loadModules()[0].id, old.id);
});
