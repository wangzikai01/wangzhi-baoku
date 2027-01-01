// 生成离线包与在线更新共用的文件。只编译脚本，不执行模块代码。
const fs = require('node:fs');
const vm = require('node:vm');
const { createHash } = require('node:crypto');
const assert = require('node:assert/strict');
const catalog = require('../modules/catalog.json');
const check = process.argv.includes('--check');
const read = path => fs.readFileSync(path, 'utf8').replace(/\r\n/g, '\n');
const manifest = {};
const outputs = new Map();
const imports = [];

for (const meta of catalog) {
  const { key, version } = meta;
  assert(/^[a-z][a-z0-9-]*$/.test(key) && !(key in manifest));
  assert(Number.isSafeInteger(version) && version > 0);
  const source = file => read('modules/' + key + '/' + file);
  let script = source('main.js');
  if (key === 'exam') {
    const raw = read('src/data/examBank.js').match(/export const EXAM_BANK = (".*");\s*$/s);
    const bank = JSON.parse(raw[1]);
    assert(bank.length && script.includes('/*EXAM_BANK*/null'));
    script = script.replace('/*EXAM_BANK*/null', () => JSON.stringify(bank).replace(/<\//g, '<\\/'));
  }
  const html = source('index.html')
    .replace('{{style.css}}', () => source('style.css'))
    .replace('{{main.js}}', () => script);
  assert(html.includes('<script>\n' + script + '</script>') && html.includes(source('style.css')));
  assert(!/<\/script/i.test(script) && /<\/html>\s*$/i.test(html));
  new vm.Script(script, { filename: key + '/main.js' });
  const sha256 = createHash('sha256').update(html).digest('hex');
  manifest[key] = { version, sha256 };
  outputs.set('release/' + key + '.json', JSON.stringify({ key, version, html }) + '\n');
  imports.push("  { ...require('../../release/" + key + ".json'), ...manifest[" + JSON.stringify(key) + "], ...catalog[" + imports.length + "] },");
}
outputs.set('release/manifest.json', JSON.stringify(manifest, null, 2) + '\n');
outputs.set('src/data/builtinModules.js', [
  '// 自动生成，请修改 modules/catalog.json 后运行 npm run build:modules。',
  "const catalog = require('../../modules/catalog.json');",
  "const manifest = require('../../release/manifest.json');",
  'export const BUILTIN_MODULES = [', ...imports, '];', '',
].join('\n'));
if (!check) fs.mkdirSync('release', { recursive: true });
for (const [file, content] of outputs) {
  if (check) assert(read(file) === content, file + ' 未同步，请运行 npm run build:modules');
  else fs.writeFileSync(file, content);
}
console.log('已验证 ' + catalog.length + ' 个模块');
