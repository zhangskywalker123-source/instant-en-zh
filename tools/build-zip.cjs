/*
 * 打包可加载的扩展 ZIP：manifest.json 位于 ZIP 根目录，src/ 内置 models/catalog.json 与 light/vendor 运行时。
 * 用法：node tools/build-zip.cjs [输出路径]
 */
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'manifest.json'), 'utf8'));
const outPath = process.argv[2] || path.join(ROOT, 'dist', '即时英译中_v' + manifest.version + '.zip');

const INCLUDE = ['manifest.json', 'src', 'icons', 'README.md', 'INSTALL.html', 'LICENSE'];
for (const item of INCLUDE) {
  if (!fs.existsSync(path.join(ROOT, item))) throw new Error('缺少打包文件：' + item);
}

const stage = fs.mkdtempSync(path.join(os.tmpdir(), 'ut-build-'));
try {
  for (const item of INCLUDE) {
    fs.cpSync(path.join(ROOT, item), path.join(stage, item), {
      recursive: true,
      filter: (src) => {
        const base = path.basename(src);
        if (base === '.DS_Store' || base === 'Thumbs.db' || base.endsWith('.map')) return false;
        return true;
      }
    });
  }
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  if (fs.existsSync(outPath)) fs.rmSync(outPath);
  /* bsdtar 会把盘符路径当远程主机，这里改用相对路径 + 输出目录作为 cwd */
  const outDir = path.dirname(outPath);
  const relStage = path.relative(outDir, stage) || '.';
  /* 必须用系统自带的 bsdtar（支持 -a 生成 zip）；Git Bash 的 /usr/bin/tar 是 GNU tar，不支持 zip */
  const sysTar = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe');
  const tarExe = fs.existsSync(sysTar) ? sysTar : 'tar.exe';
  /* 显式列出顶层条目，避免生成 "./manifest.json" 这种带前缀的路径（要求 manifest.json 严格位于 ZIP 根目录） */
  const r = spawnSync(tarExe, ['-a', '-c', '-f', path.basename(outPath), '-C', relStage, ...INCLUDE], { cwd: outDir, stdio: 'inherit' });
  if (r.status !== 0) throw new Error('tar.exe 打包失败，退出码 ' + r.status);
  if (!fs.existsSync(outPath)) throw new Error('未生成 ZIP');
  const size = fs.statSync(outPath).size;
  console.log('BUILD_ZIP ' + JSON.stringify({ zip: outPath, bytes: size, version: manifest.version }));
} finally {
  fs.rmSync(stage, { recursive: true, force: true });
}
