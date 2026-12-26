/**
 * 不用開網站就能看的規則：
 * - 每一支介面都要在 endpoints.mjs 登記誰可以用
 * - 後台的每一個動作，第一行就要自己檢查（不能只靠 proxy）
 * - 小工具本身的規則
 */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { ADMIN, PUBLIC } from './endpoints.mjs';
import { PNG, ROOT } from './helpers.mjs';
import * as session from '../src/lib/admin-session.ts';
import { detectImageType } from '../src/lib/image-type.ts';
import { formatTaipeiTime, fromTaipeiInput, toTaipeiInput, todayInTaipei } from '../src/lib/datetime.ts';
import { cleanHref, cleanSrc } from '../src/lib/rich-text-rules.ts';

const API = path.join(ROOT, 'src/app/api');
const routes = fs
  .readdirSync(API, { recursive: true })
  .filter((f) => f.endsWith('route.ts'))
  .map((f) => ({ route: path.dirname(f), source: fs.readFileSync(path.join(API, f), 'utf8') }));

const EXPORTED = /export async function (GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)\([\s\S]*?\) \{\n([\s\S]*?)\n\}/g;

describe('每一支介面都有人看門', () => {
  for (const { route, source } of routes) {
    test(route, () => {
      const handlers = [...source.matchAll(EXPORTED)];
      assert.equal(handlers.length, source.match(/export (async )?(function|const) (GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)/g).length);
      for (const [, method, body] of handlers) {
        if (PUBLIC[route]?.includes(method)) continue;
        assert.match(body, /^\s*const denied = await requireAdmin\(\w+\);\n\s*if \(denied\) return denied;/, `${method} ${route} 沒有檢查登入`);
        const pattern = new RegExp(`^/api/${route.replace(/\[\w+\]/g, '[^/]+')}(\\?|$)`);
        assert.ok(ADMIN.some(([m, p]) => m === method && pattern.test(p)), `${method} ${route} 沒有寫進測試`);
      }
    });
  }

  test('登記的公開介面都還在', () => {
    for (const route of Object.keys(PUBLIC)) assert.ok(routes.some((r) => r.route === route), route);
  });

  test('舊的固定記號、把 HTML 原樣塞進頁面，都不可以再出現', () => {
    for (const file of fs.readdirSync(path.join(ROOT, 'src'), { recursive: true })) {
      if (!/\.tsx?$/.test(file)) continue;
      const source = fs.readFileSync(path.join(ROOT, 'src', file), 'utf8');
      assert.doesNotMatch(source, /internal_access|dangerouslySetInnerHTML/, file);
    }
  });
});

describe('小工具', () => {
  test('登入記號：對的才過，換密碼就失效', () => {
    const [a, b] = ['a'.repeat(16), 'b'.repeat(16)];
    const now = Date.now();
    const token = session.createSessionToken(a, now);
    assert.equal(session.verifySessionToken(token, a, now), true);
    assert.equal(session.verifySessionToken(token, b, now), false);
    assert.equal(session.verifySessionToken(token, null, now), false);
    assert.equal(session.verifySessionToken(token, a, now + (session.SESSION_SECONDS + 1) * 1000), false);
    assert.equal(session.verifySessionToken(session.createSessionToken(a, now + 3600_000), a, now), false);
    for (const bad of ['', 'true', `${token}0`, token.toUpperCase(), token.replace('v1', 'v2')]) {
      assert.equal(session.verifySessionToken(bad, a, now), false);
    }
  });

  test('時間照台灣，跟這台電腦在哪個時區無關', () => {
    const original = process.env.TZ;
    try {
      for (const zone of ['UTC', 'Asia/Taipei', 'America/Los_Angeles']) {
        process.env.TZ = zone;
        assert.equal(formatTaipeiTime('2026-12-31T16:00:15.000Z'), '2027/1/1 00:00:15', zone);
        assert.equal(todayInTaipei(new Date('2026-12-31T16:00:15.000Z')), '2027-01-01', zone);
        assert.equal(toTaipeiInput('2027-03-06T06:00:00.000Z'), '2027-03-06T14:00', zone);
        assert.equal(fromTaipeiInput('2027-03-06T14:00'), '2027-03-06T06:00:00.000Z', zone);
      }
      assert.deepEqual([toTaipeiInput(null), toTaipeiInput('不是時間'), fromTaipeiInput('')], ['', '', null]);
    } finally {
      if (original === undefined) delete process.env.TZ;
      else process.env.TZ = original;
    }
  });

  test('登入後只會去站內的後台頁', () => {
    assert.equal(session.safeAdminPath('/admin/orders?x=1'), '/admin/orders?x=1');
    for (const bad of ['https://evil.example/admin', '//evil.example/admin', '/\\evil.example/admin', 'javascript:1', '/administrator', '/home', undefined, ['/admin']]) {
      assert.equal(session.safeAdminPath(bad), '/admin');
    }
  });

  test('連結和圖片的網址', () => {
    assert.equal(cleanHref('https://example.test/a?b=1'), 'https://example.test/a?b=1');
    assert.equal(cleanHref('mailto:hi@example.test'), 'mailto:hi@example.test');
    assert.equal(cleanHref('/about'), '/about');
    assert.equal(cleanHref('#faq'), '#faq');
    for (const bad of ['javascript:1', ' JaVaScRiPt:1', 'java\tscript:1', '\u0001javascript:1', 'data:text/html,1', 'vbscript:1', 'blob:x', '', null]) {
      assert.equal(cleanHref(bad), null, String(bad));
      assert.equal(cleanSrc(bad), null, String(bad));
    }
  });

  test('看內容認圖片', () => {
    assert.equal(detectImageType(PNG)?.extension, 'png');
    assert.equal(detectImageType(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))?.extension, 'jpg');
    assert.equal(detectImageType(Buffer.from('GIF89a......'))?.extension, 'gif');
    assert.equal(detectImageType(Buffer.from('RIFF0000WEBPVP8 '))?.extension, 'webp');
    for (const bad of ['', '<svg/>', '<html>', 'RIFF0000WAVE', '%PDF-1.7']) {
      assert.equal(detectImageType(Buffer.from(bad)), null, bad);
    }
  });
});
