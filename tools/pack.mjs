#!/usr/bin/env node
// tools/pack.mjs
// BookmarkCanvas 打包脚本：校验 -> build -> 校验产物 -> 生成 Chrome Web Store 上传 zip
// 用法：npm run pack
// 校验项（任一失败以非零码退出）：
//   1) package.json 与 manifest.json 的 version 一致
//   2) manifest.json 的 icons 字段存在且含 16/32/48/128 四档路径
//   3) 构建产物 dist/chromium/manifest.json 存在

import { readFileSync, writeFileSync, readdirSync, existsSync, statSync } from 'node:fs';
import { join, relative, sep, dirname } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const root = join(__dirname, '..');

const pkgPath = join(root, 'package.json');
const manifestPath = join(root, 'manifest.json');
const distDir = join(root, 'dist', 'chromium');
const distManifest = join(distDir, 'manifest.json');

const REQUIRED_ICON_SIZES = ['16', '32', '48', '128'];

// ---- 通用输出 ----
function fail(msg) {
  console.error(`[pack] 错误：${msg}`);
  process.exit(1);
}

function info(msg) {
  console.log(`[pack] ${msg}`);
}

function readJson(p) {
  try {
    return JSON.parse(readFileSync(p, 'utf8'));
  } catch (e) {
    fail(`无法解析 ${relative(root, p)}：${e.message}`);
  }
}

// ---- 校验：源 manifest（build 前 early fail）----
function validateSourceManifest(pkg, manifest) {
  if (pkg.version !== manifest.version) {
    fail(`version 不一致：package.json=${pkg.version}，manifest.json=${manifest.version}`);
  }
  if (!manifest.icons || typeof manifest.icons !== 'object') {
    fail('manifest.json 缺少 icons 字段（发布到 Chrome Web Store 必须提供图标）');
  }
  const missing = REQUIRED_ICON_SIZES.filter(
    (s) => typeof manifest.icons[s] !== 'string' || manifest.icons[s].trim() === ''
  );
  if (missing.length > 0) {
    fail(`manifest.json 的 icons 缺少尺寸：${missing.join(', ')}（需要 16/32/48/128 四档路径）`);
  }
}

// ---- build ----
function runBuild() {
  info('执行 npm run build ...');
  // 用 shell 执行单条命令字符串（不传 args 数组，避开 DEP0190「args 未转义」告警）；
  // 命令为固定字面量，无注入面。Windows 下经 cmd.exe 解析 npm.cmd，
  // 避免 CreateProcess 直接执行 .cmd 批处理返回 EINVAL。
  const r = spawnSync('npm run build', [], { cwd: root, stdio: 'inherit', shell: true });
  if (r.status !== 0 || r.error) {
    fail(`npm run build 失败${r.error ? '：' + r.error.message : '，已中止打包'}`);
  }
}

// ---- 校验：构建产物 ----
function validateBuildOutput() {
  if (!existsSync(distManifest)) {
    fail(`构建产物 manifest 不存在：${relative(root, distManifest)}（请确认 extension build 产出 dist/chromium/）`);
  }
}

// ---- CRC32（标准查表实现）----
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

// ---- 递归收集目录下所有文件 ----
function collectFiles(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    const st = statSync(full);
    if (st.isDirectory()) collectFiles(full, out);
    else out.push(full);
  }
  return out;
}

// ---- 生成 store-mode ZIP（无外部依赖）----
// zip 内路径用正斜杠；manifest.json 位于 zip 根目录
function packZip(outPath) {
  const files = collectFiles(distDir);
  if (files.length === 0) fail(`${relative(root, distDir)} 为空，无文件可打包`);

  const locals = [];
  const entries = [];
  let offset = 0;

  for (const full of files) {
    const rel = relative(distDir, full).split(sep).join('/');
    const data = readFileSync(full);
    const crc = crc32(data);
    const nameBuf = Buffer.from(rel, 'latin1');

    // local file header（30 字节）+ 文件名 + 数据
    const lh = Buffer.alloc(30);
    lh.writeUInt32LE(0x04034b50, 0); // 签名
    lh.writeUInt16LE(20, 4); // 解压所需版本：2.0
    lh.writeUInt16LE(0, 6); // 通用位标记
    lh.writeUInt16LE(0, 8); // 压缩方法：store（不压缩）
    lh.writeUInt16LE(0, 10); // 最后修改时间
    lh.writeUInt16LE(0, 12); // 最后修改日期
    lh.writeUInt32LE(crc, 14); // CRC-32
    lh.writeUInt32LE(data.length, 18); // 压缩后大小
    lh.writeUInt32LE(data.length, 22); // 压缩前大小
    lh.writeUInt16LE(nameBuf.length, 26); // 文件名长度
    lh.writeUInt16LE(0, 28); // 扩展字段长度

    const local = Buffer.concat([lh, nameBuf, data]);
    locals.push(local);
    entries.push({ nameBuf, crc, size: data.length, offset });
    offset += local.length;
  }

  // central directory
  const cds = [];
  for (const e of entries) {
    const cd = Buffer.alloc(46);
    cd.writeUInt32LE(0x02014b50, 0); // 中央目录头签名
    cd.writeUInt16LE(20, 4); // 制作版本
    cd.writeUInt16LE(20, 6); // 解压所需版本
    cd.writeUInt16LE(0, 8); // 通用位标记
    cd.writeUInt16LE(0, 10); // 压缩方法：store
    cd.writeUInt16LE(0, 12); // 最后修改时间
    cd.writeUInt16LE(0, 14); // 最后修改日期
    cd.writeUInt32LE(e.crc, 16); // CRC-32
    cd.writeUInt32LE(e.size, 20); // 压缩后大小
    cd.writeUInt32LE(e.size, 24); // 压缩前大小
    cd.writeUInt16LE(e.nameBuf.length, 28); // 文件名长度
    cd.writeUInt16LE(0, 30); // 扩展字段长度
    cd.writeUInt16LE(0, 32); // 文件注释长度
    cd.writeUInt16LE(0, 34); // 起始磁盘号
    cd.writeUInt16LE(0, 36); // 内部文件属性
    cd.writeUInt32LE(0, 38); // 外部文件属性
    cd.writeUInt32LE(e.offset, 42); // 本地头偏移
    cds.push(Buffer.concat([cd, e.nameBuf]));
  }
  const cdBuf = Buffer.concat(cds);

  // end of central directory record（22 字节）
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0); // EOCD 签名
  eocd.writeUInt16LE(0, 4); // 起始磁盘号
  eocd.writeUInt16LE(0, 6); // 中央目录所在磁盘号
  eocd.writeUInt16LE(entries.length, 8); // 本磁盘上的条目数
  eocd.writeUInt16LE(entries.length, 10); // 总条目数
  eocd.writeUInt32LE(cdBuf.length, 12); // 中央目录大小
  eocd.writeUInt32LE(offset, 16); // 中央目录起始偏移
  eocd.writeUInt16LE(0, 20); // 注释长度

  const out = Buffer.concat([...locals, cdBuf, eocd]);
  writeFileSync(outPath, out);
  return { fileCount: entries.length, bytes: out.length };
}

// ---- 主流程 ----
const pkg = readJson(pkgPath);
const manifest = readJson(manifestPath);
info(`版本：${pkg.version}`);

info('校验源 manifest（version / icons）...');
validateSourceManifest(pkg, manifest);

runBuild();

info('校验构建产物...');
validateBuildOutput();

const outZip = join(root, `bookmarkcanvas-${pkg.version}.zip`);
info(`打包 -> ${relative(root, outZip)}`);
const { fileCount, bytes } = packZip(outZip);
info(`完成：${fileCount} 个文件，${(bytes / 1024).toFixed(1)} KB`);
