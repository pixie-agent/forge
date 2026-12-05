/**
 * 「折扣码被 Creem 拒绝」的判定测试(`node --test scripts/verify/creem-discount.test.ts`)。
 *
 * 这个判定决定结账路由要不要退回原价重试,所以只认 Creem 明确说出的两种折扣码错误;
 * 网络超时、5xx、鉴权失败都不能被当成「折扣被拒」。
 *
 * src/lib/creem.ts 还 import 了 Worker 专用的模块,Node 直接加载不了,这里把那两个 import 改写成桩
 * 后在临时目录里跑真实的函数体 —— 测的是仓库里的那份代码,不是复制品。
 */
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { fileURLToPath, pathToFileURL } from 'node:url'

const src = readFileSync(fileURLToPath(new URL('../../src/lib/creem.ts', import.meta.url)), 'utf8')
const dir = mkdtempSync(join(tmpdir(), 'forge-creem-test-'))
let mod: { isDiscountRejection: (body: string) => boolean }

test('load the real classifier with Worker-only imports stubbed', async () => {
  let code = src
    .replace("import type { Env } from '../types'", '')
    .replace("import { logEvent } from './events'", 'const logEvent = () => {}')
    // creem.ts 只用到 plans 的目录与优惠价函数;原样 import 真实的 plans.ts
    .replace("from './plans'", `from '${pathToFileURL(fileURLToPath(new URL('../../src/lib/plans.ts', import.meta.url))).href}'`)
  writeFileSync(join(dir, 'creem.ts'), code)
  mod = await import(pathToFileURL(join(dir, 'creem.ts')).href)
  assert.equal(typeof mod.isDiscountRejection, 'function')
})

// 下面是 2026-12-05 在 Creem 测试门店实际拿到的两个错误体(traceId 已删)
const NOT_FOUND = '{"error":{"type":"api","message":"Discount not found","status":404,"details":{"status":404,"error":"Bad Request","message":["Discount not found"]}}}'
const NOT_APPLICABLE = '{"error":{"type":"api","message":"Discount cannot be applied to the product.","status":400,"details":{"status":400,"error":"Bad Request","message":["Discount cannot be applied to the product."]}}}'

test('recognises both explicit discount rejections from Creem', () => {
  assert.equal(mod.isDiscountRejection(NOT_FOUND), true, 'unknown / expired code')
  assert.equal(mod.isDiscountRejection(NOT_APPLICABLE), true, 'code not valid for this product')
})

test('does not mistake other failures for a discount rejection', () => {
  assert.equal(mod.isDiscountRejection('{"error":{"message":"Internal Server Error","status":500}}'), false)
  assert.equal(mod.isDiscountRejection('{"error":{"message":"Invalid API key","status":401}}'), false)
  assert.equal(mod.isDiscountRejection('upstream connect error'), false)
  assert.equal(mod.isDiscountRejection(''), false)
})

test.after(() => rmSync(dir, { recursive: true, force: true }))
