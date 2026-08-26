#!/usr/bin/env node
// tools/gen-icons.mjs
// 生成 BookmarkCanvas 扩展图标（蓝色底 + 白色书签图形），无外部依赖。
// 产出 public/icons/icon-{16,32,48,128}.png。可替换为正式品牌图标。
// 用法：node tools/gen-icons.mjs

import { writeFileSync, mkdirSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { deflateSync } from 'node:zlib'

const __dirname = dirname(fileURLToPath(import.meta.url))
const outDir = join(__dirname, '..', 'icons')

const BG = [0x25, 0x63, 0xeb] // #2563eb 品牌蓝
const FG = [0xff, 0xff, 0xff] // 白色书签图形

// CRC32（标准查表，与 pack.mjs 一致）
const CRC_TABLE = (() => {
  const t = new Uint32Array(256)
  for (let n = 0; n < 256; n++) {
    let c = n
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    t[n] = c >>> 0
  }
  return t
})()
function crc32(buf) {
  let c = 0xffffffff
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}

function chunk(type, data) {
  const typeBuf = Buffer.from(type, 'latin1')
  const len = Buffer.alloc(4)
  len.writeUInt32BE(data.length, 0)
  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0)
  return Buffer.concat([len, typeBuf, data, crc])
}

// 书签图形：竖向缎带，底部 V 形缺口（归一化坐标 0..1）
function isBookmark(nx, ny) {
  if (nx < 0.3 || nx > 0.7) return false
  if (ny < 0.22) return false
  // 底边：中心 0.62，两侧 0.78（V 缺口）
  const bottom = 0.62 + 0.16 * Math.min(Math.abs(nx - 0.5) / 0.2, 1)
  return ny <= bottom
}

function makePng(size) {
  const w = size
  const h = size
  // 每行：filter 字节 0 + w*3 字节 RGB
  const raw = Buffer.alloc((w * 3 + 1) * h)
  for (let y = 0; y < h; y++) {
    const rowOff = y * (w * 3 + 1)
    raw[rowOff] = 0 // filter: none
    for (let x = 0; x < w; x++) {
      const nx = (x + 0.5) / w
      const ny = (y + 0.5) / h
      const [r, g, b] = isBookmark(nx, ny) ? FG : BG
      const p = rowOff + 1 + x * 3
      raw[p] = r
      raw[p + 1] = g
      raw[p + 2] = b
    }
  }

  const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(w, 0)
  ihdr.writeUInt32BE(h, 4)
  ihdr[8] = 8 // bit depth
  ihdr[9] = 2 // color type: RGB
  ihdr[10] = 0 // compression
  ihdr[11] = 0 // filter
  ihdr[12] = 0 // interlace
  const idat = deflateSync(raw)
  return Buffer.concat([
    sig,
    chunk('IHDR', ihdr),
    chunk('IDAT', idat),
    chunk('IEND', Buffer.alloc(0)),
  ])
}

mkdirSync(outDir, { recursive: true })
for (const size of [16, 32, 48, 128]) {
  const buf = makePng(size)
  const path = join(outDir, `icon-${size}.png`)
  writeFileSync(path, buf)
  console.log(`[gen-icons] ${size}x${size} -> ${path} (${buf.length} bytes)`)
}
