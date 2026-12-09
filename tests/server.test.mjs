import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, rmdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApi } from '../server/api.mjs';
import { openSqliteDatabase } from '../server/sqlite.mjs';
import { agentDefinitions } from '../server/engine.mjs';

const ORIGIN = 'https://businessengine.test';
const INITIAL_TIME = Date.UTC(2026, 10, 29, 12, 0);
const durations = [1000, 1000, 1000, 1000];

function record(id = 'test-business') {
  return {
    id, version: 1, created: true, activeStep: 1, savedAt: 0,
    params: {
      name: 'Robot workshop', industry: 'Robotics and automation',
      capital: 150000, roi: 18, region: 'Serbia and DACH',
      advantages: 'A team of three engineers and customer contacts.',
      linkedin: '', website: '', notes: 'Pilot robotic cells for manufacturers.'
    },
    phases: durations.map(() => ({ status: 'idle', started: 0, elapsed: 0 })),
    meta: { kind: 'robot', status: 'planning', startedOn: null, preparedOn: '2026-11-29', earned: 0, profit: 0, orders: 0, customers: 0, monthlyRevenue: [], activity: [], assets: [] }
  };
}

function stageOutput(business, stage, generatedAt) {
  const idea = { id: 1, name: business.params.name + ' / validated idea', score: 80, gtmScore: 80, marketingAgentScore: 80, marketingScore: 80, metricScore: 80, salesScore: 80, price: 100, investment: 1000, monthlyCash: 100, preorders: 3 };
  return {
    stage, provider: 'simulation', generatedAt,
    ideas: [idea], selectedIds: [1],
    evaluations: { 1: agentDefinitions.map(agent => ({ ...agent, score: 80, reasoning: 'Review of the saved brief: ' + business.params.name, evidence: ['Stored input'], next: 'Validate with a customer.', provider: 'simulation', generatedAt })) }
  };
}

async function fixture(options = {}) {
  let time = options.time ?? INITIAL_TIME;
  const db = openSqliteDatabase(options.filename || ':memory:');
  let closed = false;
  const engine = options.engine || { generateStage: async (...args) => stageOutput(...args) };
  const api = createApi({ db, engine, now: () => time, durations });
  return {
    db, api, clock: () => time, advance: amount => { time += amount; },
    async request(path, method = 'GET', body, owner = 'owner-a', headers = {}) {
      const request = new Request(ORIGIN + path, {
        method,
        headers: { origin: ORIGIN, ...(body === undefined ? {} : { 'content-type': 'application/json' }), ...headers },
        ...(body === undefined ? {} : { body: JSON.stringify(body) })
      });
      const response = await api.fetch(request, owner);
      return { status: response.status, body: await response.json(), headers: response.headers };
    },
    close() { if (!closed) { closed = true; db.close(); } }
  };
}

const create = async (f, id = 'test-business', owner) => {
  const result = await f.request('/api/businesses', 'POST', { record: record(id) }, owner);
  assert.equal(result.status, 201, JSON.stringify(result.body));
  assert.equal(result.body.business.id, id);
  assert.ok(Number.isInteger(result.body.business.revision));
  return result.body.business;
};
const workspace = async (f, owner) => {
  const result = await f.request('/api/workspace', 'GET', undefined, owner);
  assert.equal(result.status, 200, JSON.stringify(result.body));
  return result.body.businesses;
};
const action = (f, id, stage, verb, owner) => f.request(`/api/businesses/${id}/stages/${stage}/${verb}`, 'POST', {}, owner);

test('authenticated owners get isolated businesses and persisted records', async () => {
  const f = await fixture();
  try {
    const unauthorized = await f.request('/api/workspace', 'GET', undefined, null);
    assert.equal(unauthorized.status, 401);
    assert.equal((await f.request('/api/config')).body.provider, 'simulation');
    await create(f, 'private-project');
    const duplicate = record('private-project');
    duplicate.params.name = 'A duplicate should not replace the first project';
    assert.equal((await f.request('/api/businesses', 'POST', { record: duplicate })).status, 409);
    assert.equal((await workspace(f))[0].params.name, 'Robot workshop');
    assert.deepEqual(await workspace(f, 'owner-b'), []);
    assert.equal((await action(f, 'private-project', 1, 'start', 'owner-b')).status, 404);
    assert.equal((await f.request('/api/businesses/private-project/evaluations/1/1', 'GET', undefined, 'owner-b')).status, 404);
    await create(f, 'private-project', 'owner-b');
    assert.equal((await workspace(f)).length, 1);
    assert.equal((await workspace(f, 'owner-b')).length, 1);
  } finally { f.close(); }
});

test('validation, same-origin checks and bounded JSON reject invalid writes', async () => {
  const f = await fixture();
  try {
    for (const edit of [
      b => { b.params.capital = -1; }, b => { b.params.capital = 100000001; },
      b => { b.params.roi = 0; }, b => { b.params.roi = 121; },
      b => { b.params.name = ' '; }, b => { b.id = '../other'; },
      b => { b.params.advantages = 'x'.repeat(20001); }
    ]) {
      const b = record(); edit(b);
      assert.equal((await f.request('/api/businesses', 'POST', { record: b })).status, 400);
    }
    const crossOrigin = await f.request('/api/businesses', 'POST', { record: record() }, 'owner-a', { origin: 'https://untrusted.test' });
    assert.equal(crossOrigin.status, 403);
    const malformed = await f.api.fetch(new Request(ORIGIN + '/api/businesses', { method: 'POST', headers: { origin: ORIGIN, 'content-type': 'application/json' }, body: '{' }), 'owner-a');
    assert.equal(malformed.status, 400);
    const oversized = await f.request('/api/businesses', 'POST', { extra: 'x'.repeat(2 * 1024 * 1024 + 20) });
    assert.equal(oversized.status, 413);
    assert.ok([404, 405].includes((await f.request('/api/businesses', 'DELETE')).status));
    assert.deepEqual(await workspace(f), []);
  } finally { f.close(); }
});

test('optimistic updates preserve a newer brief and reject client-supplied completion', async () => {
  const f = await fixture();
  try {
    const business = await create(f);
    const changed = structuredClone(business);
    changed.params.name = 'Updated robot workshop';
    changed.phases[0].status = 'complete';
    const update = await f.request('/api/businesses/' + business.id, 'PUT', { record: changed, expectedRevision: business.revision });
    assert.equal(update.status, 200);
    assert.equal(update.body.business.params.name, changed.params.name);
    assert.equal(update.body.business.phases[0].status, 'idle');
    const stale = await f.request('/api/businesses/' + business.id, 'PUT', { record: business, expectedRevision: business.revision });
    assert.equal(stale.status, 409);
    assert.equal((await workspace(f))[0].params.name, changed.params.name);
  } finally { f.close(); }
});

test('stage dependencies, pause and resume remain authoritative across a restart', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'businessengine-server-test-'));
  const filename = join(directory, 'workspace.sqlite');
  let f = await fixture({ filename });
  try {
    const business = await create(f, 'durable-project');
    assert.equal((await action(f, business.id, 2, 'start')).status, 409);
    assert.equal((await f.request(`/api/businesses/${business.id}/launch`, 'POST', {})).status, 409);
    const started = await action(f, business.id, 1, 'start');
    assert.equal(started.status, 200);
    assert.equal(started.body.business.phases[0].status, 'running');
    f.advance(400);
    const duplicate = await action(f, business.id, 1, 'start');
    assert.equal(duplicate.status, 200);
    const paused = await action(f, business.id, 1, 'pause');
    assert.equal(paused.body.business.phases[0].status, 'paused');
    assert.equal(paused.body.business.phases[0].elapsed, 400);
    f.advance(10000);
    assert.equal((await workspace(f))[0].phases[0].status, 'paused');
    f.close();
    f = await fixture({ filename });
    const loaded = (await workspace(f))[0];
    assert.equal(loaded.phases[0].status, 'paused');
    assert.equal(loaded.phases[0].elapsed, 400);
    assert.equal((await action(f, business.id, 1, 'start')).status, 200);
    f.advance(601);
    await f.api.processDue('owner-a');
    const complete = (await workspace(f))[0];
    assert.equal(complete.phases[0].status, 'complete');
    assert.equal(complete.phases[0].elapsed, durations[0]);
    assert.equal(complete.results[1].ideas[0].id, 1);
    const evaluation = await f.request(`/api/businesses/${business.id}/evaluations/1/1`);
    assert.equal(evaluation.status, 200);
    assert.equal(evaluation.body.ratings.length, agentDefinitions.length);
    const stored = structuredClone(evaluation.body);
    f.close();
    f = await fixture({ filename });
    assert.deepEqual((await f.request(`/api/businesses/${business.id}/evaluations/1/1`)).body, stored);
    assert.equal((await action(f, business.id, 2, 'start')).status, 200);
    const restartAt = f.clock() + 1001;
    f.close();
    f = await fixture({ filename, time: restartAt });
    await f.api.processDue('owner-a');
    assert.equal((await workspace(f))[0].phases[1].status, 'complete', 'a persisted running job must recover after process restart');
  } finally {
    f.close();
    for (const suffix of ['', '-wal', '-shm']) await rm(filename + suffix, { force: true });
    await rmdir(directory);
  }
});

test('a running job completes without any browser requests', async () => {
  let calls = 0;
  const f = await fixture({ engine: { generateStage: async (...args) => { calls++; return stageOutput(...args); } } });
  try {
    const b = await create(f, 'background-project');
    await action(f, b.id, 1, 'start');
    f.advance(1001);
    await f.api.processDue();
    assert.equal(calls, 1);
    await f.api.processDue();
    assert.equal(calls, 1, 'completion must be persisted and not rerun');
    const saved = (await workspace(f))[0];
    assert.equal(saved.phases[0].status, 'complete');
    assert.equal(saved.results[1].provider, 'simulation');
  } finally { f.close(); }
});

test('changed parameters in a different API instance fence an in-flight completion', { timeout: 10000 }, async () => {
  let release, entered;
  const enteredEngine = new Promise(resolve => { entered = resolve; });
  const generation = new Promise(resolve => { release = resolve; });
  const f = await fixture({ engine: { generateStage: async (...args) => { entered(); await generation; return stageOutput(...args); } } });
  try {
    const b = await create(f, 'changed-project');
    const started = (await action(f, b.id, 1, 'start')).body.business;
    f.advance(1001);
    const pending = f.api.processDue('owner-a');
    await enteredEngine;
    const changed = structuredClone(started);
    changed.params.region = 'United Kingdom';
    const peer = createApi({ db: f.db, engine: { generateStage: stageOutput }, now: f.clock, durations });
    const response = await peer.fetch(new Request(ORIGIN + `/api/businesses/${b.id}`, {
      method: 'PUT', headers: { origin: ORIGIN, 'content-type': 'application/json' },
      body: JSON.stringify({ record: changed, expectedRevision: started.revision })
    }), 'owner-a');
    const update = { status: response.status, body: await response.json() };
    release();
    await pending;
    assert.equal(update.status, 200, JSON.stringify(update.body));
    const saved = (await workspace(f))[0];
    assert.equal(saved.params.region, 'United Kingdom');
    assert.deepEqual(saved.phases.map(p => p.status), ['idle', 'idle', 'idle', 'idle']);
    assert.ok(!saved.results?.[1]);
    assert.equal((await f.request(`/api/businesses/${b.id}/evaluations/1/1`)).status, 404);
  } finally { release?.(); f.close(); }
});

test('a failed generation is paused without exposing partial evaluations and can be retried', async () => {
  let failing = true;
  const f = await fixture({ engine: { generateStage: async (...args) => {
    if (failing) throw new Error('Provider failed with private implementation details');
    return stageOutput(...args);
  } } });
  try {
    const b = await create(f, 'retry-project');
    await action(f, b.id, 1, 'start');
    f.advance(1001);
    await f.api.processDue('owner-a');
    const failed = (await workspace(f))[0];
    assert.equal(failed.phases[0].status, 'paused');
    assert.ok(!failed.results?.[1]);
    assert.equal((await f.request(`/api/businesses/${b.id}/evaluations/1/1`)).status, 404);
    assert.ok(!JSON.stringify(failed).includes('private implementation details'));
    failing = false;
    await action(f, b.id, 1, 'start');
    f.advance(1001);
    await f.api.processDue('owner-a');
    assert.equal((await workspace(f))[0].phases[0].status, 'complete');
  } finally { f.close(); }
});

test('stored stage outputs reset on a new brief and launch requires all four stages', async () => {
  const f = await fixture();
  try {
    const b = await create(f, 'launch-project');
    for (let stage = 1; stage <= 4; stage++) {
      assert.equal((await action(f, b.id, stage, 'start')).status, 200);
      f.advance(1001);
      await f.api.processDue('owner-a');
    }
    const launched = await f.request(`/api/businesses/${b.id}/launch`, 'POST', {});
    assert.equal(launched.status, 200);
    assert.ok(launched.body.business.meta.startedOn);
    assert.equal(launched.body.business.meta.earned, 0);
    const again = await f.request(`/api/businesses/${b.id}/launch`, 'POST', {});
    assert.equal(again.status, 200);
    assert.equal(again.body.business.meta.startedOn, launched.body.business.meta.startedOn);
    const edited = structuredClone(again.body.business);
    edited.params.capital += 1000;
    const update = await f.request(`/api/businesses/${b.id}`, 'PUT', { record: edited, expectedRevision: edited.revision });
    assert.equal(update.status, 200);
    assert.ok(!update.body.business.results?.[1]);
    assert.equal((await f.request(`/api/businesses/${b.id}/evaluations/1/1`)).status, 404);
  } finally { f.close(); }
});

test('browser migration imports once, preserves completed outputs and cannot overwrite server data', async () => {
  const f = await fixture();
  try {
    const sample = record('imported-project');
    sample.phases[0] = { status: 'complete', started: 0, elapsed: 1000 };
    const imported = await f.request('/api/import', 'POST', { businesses: [sample] });
    assert.ok([200, 201].includes(imported.status), JSON.stringify(imported.body));
    const saved = (await workspace(f))[0];
    assert.equal(saved.id, sample.id);
    assert.equal(saved.phases[0].status, 'complete');
    assert.equal((await f.request(`/api/businesses/${sample.id}/evaluations/1/1`)).body.ratings.length, agentDefinitions.length);
    sample.params.name = 'Overwrite attempt';
    assert.equal((await f.request('/api/import', 'POST', { businesses: [sample] })).status, 409);
    assert.equal((await workspace(f))[0].params.name, 'Robot workshop');
  } finally { f.close(); }
});

test('the simulation provider preserves the four-stage funnel and individual saved reasoning', async () => {
  const { generateStage } = await import('../server/engine.mjs');
  const business = record('engine-project');
  const original = structuredClone(business);
  const stages = [1, 2, 3, 4].map(stage => generateStage(business, stage, INITIAL_TIME));
  assert.deepEqual(stages.map(s => s.ideas.length), [100, 50, 25, 13]);
  assert.deepEqual(stages.map(s => s.selectedIds.length), [50, 25, 13, 13]);
  for (let index = 0; index < stages.length; index++) {
    const output = stages[index];
    assert.equal(output.provider, 'simulation');
    assert.equal(output.generatedAt, INITIAL_TIME);
    for (const idea of output.ideas) {
      const ratings = output.evaluations[idea.id];
      assert.equal(ratings.length, agentDefinitions.length);
      assert.equal(new Set(ratings.map(r => r.id)).size, agentDefinitions.length);
      assert.ok(ratings.every(r => !['robotics','government'].includes(r.id)));
      assert.ok(ratings.every(r => Number.isFinite(r.score) && r.score >= 0 && r.score <= 100 && r.reasoning && r.evidence.length && r.next && r.provider === 'simulation'));
      const mean = Math.round(ratings.reduce((sum, r) => sum + r.score, 0) / ratings.length * 10) / 10;
      assert.equal(mean, idea[['score', 'gtmScore', 'marketingAgentScore', 'salesScore'][index]]);
      if (index === 2) assert.equal(idea.marketingScore, Math.round((mean * .4 + idea.metricScore * .6) * 10) / 10);
      if (index === 3) assert.ok(idea.preorders >= 3);
      if (index > 0) assert.ok(stages[index - 1].selectedIds.includes(idea.id));
    }
  }
  assert.deepEqual(generateStage(business, 1, INITIAL_TIME), stages[0], 'saved results must have reproducible simulation inputs');
  assert.deepEqual(business, original, 'evaluation must not mutate the submitted brief');
});
