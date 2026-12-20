// Run with: node baseball/tests/send.test.cjs
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { test } = require('node:test');
const Recorder = require('../record/recorder.js');
const RecordConvert = require('../record/convert.js');

test('recover setup on a finished draft, retry failure, and send the same record only once', async () => {
  const gameKey = 'baseball-record-v1:game';
  const hookKey = 'baseball-record-v1:webhook';
  let draft = Recorder.newGame({ date: '2026-12-01', venue: '공원' });
  for (let i = 0; i < 21; i++) draft = Recorder.apply(draft, { type: 'pa', result: '삼진' });
  const game = Recorder.apply(draft, { type: 'end' });
  const storage = new Map([[gameKey, JSON.stringify(game)]]);
  const elements = { 'setup-link': { value: '' }, 'send-box': {}, sync: {}, toast: { classList: { add() {} } } };
  let handleClick;
  elements.app = { addEventListener(type, fn) { if (type === 'click') handleClick = fn; } };
  const requests = [];
  const downloads = [];
  const anchor = { click() { downloads.push({ name: this.download, body: fetch(this.href) }); }, remove() {} };
  const context = vm.createContext({
    window: { Recorder, RecordConvert, addEventListener() {} },
    document: {
      getElementById: id => elements[id], body: { appendChild() {} },
      createElement(tag) { assert.equal(tag, 'a'); return anchor; }
    },
    location: new URL('https://example.org/baseball/record/'),
    localStorage: { getItem: k => storage.get(k), setItem: (k, v) => storage.set(k, v), removeItem: k => storage.delete(k) },
    navigator: { onLine: true }, URL, File, FormData, setTimeout() {}, clearTimeout() {},
    async fetch(url, options) {
      requests.push(options.body);
      if (requests.length === 1) return new Response(null, { status: 503 });
      const file = options.body.get('files[0]');
      const channel = new URL(url).searchParams.get('thread_id');
      assert.equal(channel, '1558042291300605962');
      return Response.json({
        id: '123', channel_id: requests.length === 3 ? 'wrong' : channel,
        attachments: requests.length === 2 ? [] : [{ filename: file.name, size: file.size }]
      });
    }
  });
  for (const file of ['data.js', 'record/app.js']) {
    vm.runInContext(fs.readFileSync(path.join(__dirname, '..', file), 'utf8'), context);
  }
  const click = key => handleClick({ target: { closest: () => ({ dataset: { [key]: '' } }) } });
  await click('send');
  assert.equal(requests.length, 0);
  const link = new URL('https://example.org/baseball/record/');
  const hook = ['https://discord.com', 'api', 'webhooks', '123', 'fixture'].join('/');
  link.hash = `setup=${encodeURIComponent(hook)}`;
  elements['setup-link'].value = link.href.replace('example.org', 'invalid.example');
  await click('setup');
  assert.equal(storage.has(hookKey), false);
  elements['setup-link'].value = link.href;
  await click('setup');
  assert.ok(storage.get(hookKey) === hook);
  assert.equal(requests.length, 0);
  await click('send');
  assert.deepEqual(JSON.parse(storage.get(gameKey)), game);
  assert.equal(requests.length, 1);
  await click('download');
  assert.equal(downloads.length, 1);
  assert.equal(downloads[0].name, 'game-2026-12-01.json');
  const file = await (await downloads[0].body).text();
  assert.ok(file.length > 2000);
  assert.ok(!file.includes('fixture'));
  assert.deepEqual(JSON.parse(file), Recorder.toRecord(game));
  assert.deepEqual(JSON.parse(storage.get(gameKey)), game);
  await click('send'); // No attachment in receipt.
  assert.deepEqual(JSON.parse(storage.get(gameKey)), game);
  await click('send'); // Wrong destination in receipt.
  assert.deepEqual(JSON.parse(storage.get(gameKey)), game);
  const retry = click('send');
  await click('send');
  await retry;
  assert.equal(JSON.parse(storage.get(gameKey)).sent.id, '123');
  await click('send');
  assert.equal(requests.length, 4);
  for (const body of requests) {
    assert.equal(await body.get('files[0]').text(), file);
    assert.deepEqual(JSON.parse(body.get('payload_json')).attachments, [{ id: 0, filename: downloads[0].name }]);
  }
});
