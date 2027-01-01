// 自动生成，请修改 modules/catalog.json 后运行 npm run build:modules。
const catalog = require('../../modules/catalog.json');
const manifest = require('../../release/manifest.json');
export const BUILTIN_MODULES = [
  { ...require('../../release/ledger.json'), ...manifest["ledger"], ...catalog[0] },
  { ...require('../../release/sudoku.json'), ...manifest["sudoku"], ...catalog[1] },
  { ...require('../../release/minesweeper.json'), ...manifest["minesweeper"], ...catalog[2] },
  { ...require('../../release/poetry.json'), ...manifest["poetry"], ...catalog[3] },
  { ...require('../../release/exam.json'), ...manifest["exam"], ...catalog[4] },
  { ...require('../../release/zongce.json'), ...manifest["zongce"], ...catalog[5] },
];
