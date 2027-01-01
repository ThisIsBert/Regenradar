const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { refresh, serve } = require('../worker/index.mjs');

const slot = Date.parse('2026-09-13T14:20:00Z');
const now = slot + 8 * 60_000;
const key = 'hd-v1/' + slot;
const image = new Request('https://example.test/radar/' + slot + '.png');

// Minimal header and trailer for the Worker's structural checks.
function mapResponse(reference = '14:20:00', width = 640) {
  const png = Buffer.alloc(60);
  png.write('89504e470d0a1a0a', 0, 'hex');
  png.write('IHDR', 12);
  png.writeUInt32BE(width, 16);
  png.writeUInt32BE(800, 20);
  png.write('IEND', png.length - 8);
  return new Response(png, { headers: {
    'content-type': 'image/png',
    warning: '99 Default value used: REFERENCE_TIME=[2026-09-13 ' + reference + '.0] ISO8601'
  } });
}

test('the deployment has a five-minute schedule and one automatically provisioned KV binding', () => {
  const config = JSON.parse(fs.readFileSync(require.resolve('../wrangler.jsonc'), 'utf8'));
  assert.deepEqual(config.kv_namespaces, [{ binding: 'RADAR' }]);
  assert.deepEqual(config.triggers.crons, ['3,8,13,18,23,28,33,38,43,48,53,58 * * * *']);
});

test('one slot per scheduled run is written with an expiry and read back by timestamp', async () => {
  const writes = [];
  await refresh({ put: (...args) => writes.push(args) }, now, url => {
    const target = new URL(url);
    assert.equal(target.origin, 'https://maps.dwd.de');
    assert.equal(target.searchParams.get('TIME'), '2026-09-13T14:20:00Z');
    assert.equal(target.searchParams.get('SRS'), 'EPSG:3857');
    return mapResponse();
  });
  assert.equal(writes.length, 1);
  const [[name, data, options]] = writes;
  assert.equal(name, key);
  assert.equal(options.expirationTtl, 5400);
  const response = await serve(image, { get: k => k === name && data }, now);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('x-radar-time'), new Date(slot).toISOString());
  assert.equal(response.headers.get('content-type'), 'image/png');
  assert.deepEqual(await response.arrayBuffer(), data);
});

test('a late DWD run falls back to the actual older time instead of archiving a prediction', async () => {
  const writes = [];
  const times = [];
  await refresh({ put: k => writes.push(k) }, now, url => {
    times.push(new URL(url).searchParams.get('TIME'));
    return mapResponse('14:15:00');
  });
  assert.deepEqual(times, ['2026-09-13T14:20:00Z', '2026-09-13T14:15:00Z']);
  assert.deepEqual(writes, ['hd-v1/' + (slot - 300000)]);
});

test('incomplete or undated results, WMS errors and stale runs cannot replace a cached image', async () => {
  let writes = 0;
  for (const get of [
    () => new Response('<ServiceException/>'),
    () => mapResponse('14:20:00', 200),
    () => mapResponse('14:00:00'),
    () => mapResponse('invalid'),
    () => { const result = mapResponse(); result.headers.delete('warning'); return result; }
  ]) {
    await assert.rejects(refresh({ put() { writes++; } }, now, get));
  }
  assert.equal(writes, 0);
});

test('only recent five-minute slots can read KV and a miss is never cached', async () => {
  for (const path of ['status', 'refresh', 'arbitrary.png', (slot + 1)+'.png', (now + 120000)+'.png', (slot - 5400000)+'.png']) {
    assert.equal((await serve(new Request('https://example.test/radar/' + path), {}, now)).status, 404);
  }
  assert.equal((await serve(new Request(image, { method: 'POST' }), {}, now)).status, 405);
  const miss = await serve(image, { get: () => null }, now);
  assert.equal(miss.status, 404);
  assert.equal(miss.headers.get('cache-control'), 'no-store');
});
