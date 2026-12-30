import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { randomUUID } from 'node:crypto';
import { openDatabase, studioMigrations } from '../src/runtime/database.mjs';
import { startLocalApplication } from '../src/runtime/local-app.mjs';

test('catalog-only requires a valid teacher profile as well as an explicit current terms receipt', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'planeja-qa-profile-readiness-'));
  let app;
  t.after(async () => { await app?.close(); await rm(dir, { recursive: true, force: true }); });
  const launch = async (catalogOnly = false) => {
    await app?.close();
    app = await startLocalApplication({ dataDirectory: dir, catalogOnly });
    const h = { Origin: app.address, 'Content-Type': 'application/json' };
    const response = await fetch(app.address + '/session', { method: 'POST', headers: h,
      body: JSON.stringify({ token: new URL(app.launchUrl).hash.slice(1) }) });
    assert.equal(response.status, 200);
    const { sessionToken, csrfToken } = await response.json();
    return (path, body) => fetch(app.address + path, {
      method: body === undefined ? 'GET' : 'POST',
      headers: { Authorization: 'Bearer ' + sessionToken,
        ...(body === undefined ? {} : { ...h, 'X-CSRF-Token': csrfToken }) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) })
    });
  };
  const profile = extra => ({ operationId: randomUUID(), expectedRevision: 0,
    fullName: 'Docente Fictício QA', displayName: 'QA', role: 'Docente',
    registration: '', includeRegistration: false, ...extra });
  let request = await launch();
  const privacy = await (await request('/api/privacy')).json();
  const acceptance = { accepted: true, version: privacy.terms.version, sha256: privacy.terms.sha256 };
  assert.equal((await request('/api/profile', profile({ acceptance }))).status, 200);
  // Positive control: accepted, valid fictional teacher can inspect both fixture catalogs.
  request = await launch(true);
  for (const [path, body] of [
    ['/api/modelcatalog', { action: 'inspect', provider: 'openai' }],
    ['/api/chatgptplan', { action: 'inspect' }]
  ]) {
    const response = await request(path, body);
    assert.equal(response.status, 200);
    assert.equal((await response.json()).mode, 'fixture');
  }
  // Corrupted local profile is not a valid profile. The receipt itself remains
  // intact: the fault must not be misclassified as absent legal acceptance.
  const db = openDatabase(dir, { migrations: studioMigrations });
  try {
    db.prepare("UPDATE teacher_profile SET full_name='' WHERE singleton=1").run();
    assert.equal(db.prepare('SELECT count(*) AS n FROM terms_acceptances').get().n, 1);
  } finally { db.close(); }
  const blocked = await (await request('/api/privacy')).json();
  assert.equal(blocked.status, 'accepted');
  assert.equal(blocked.invalidProfileRevision, 1);
  for (const [path, body] of [
    ['/api/modelcatalog', { action: 'inspect', provider: 'openai' }],
    ['/api/chatgptplan', { action: 'inspect' }]
  ]) {
    const response = await request(path, body);
    assert.equal(response.status, 428, path);
    assert.deepEqual(await response.json(), { error: 'profile_required' });
  }
  assert.equal((await request('/api/profile', profile({ expectedRevision: 1 }))).status, 403);
  request = await launch();
  assert.equal((await request('/api/classes')).status, 428);
  assert.equal((await request('/api/profile', profile({ expectedRevision: 1 }))).status, 200);
  request = await launch(true);
  for (const [path, body] of [
    ['/api/modelcatalog', { action: 'inspect', provider: 'openai' }],
    ['/api/chatgptplan', { action: 'inspect' }]
  ]) {
    const response = await request(path, body);
    assert.equal(response.status, 200);
    assert.equal((await response.json()).mode, 'fixture');
  }
  const after = openDatabase(dir, { migrations: studioMigrations });
  try { assert.equal(after.prepare('SELECT count(*) AS n FROM terms_acceptances').get().n, 1); }
  finally { after.close(); }
});
