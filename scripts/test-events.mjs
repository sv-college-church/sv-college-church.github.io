import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import { ModuleKind, transpileModule } from 'typescript';

const source = readFileSync(new URL('../src/lib/events.ts', import.meta.url), 'utf8');
const { outputText } = transpileModule(source, {
  compilerOptions: { module: ModuleKind.CommonJS },
});
const now = new Date('2000-01-10T12:00:00Z');

function fixture(id, campus, overrides = {}) {
  return {
    id,
    data: {
      title: 'Synthetic event fixture',
      date: new Date('2000-01-11'),
      tier: 'featured',
      campus,
      ...overrides,
    },
  };
}

function loadEvents(events) {
  const exports = {};
  runInNewContext(outputText, {
    exports,
    require(name) {
      assert.equal(name, 'astro:content');
      return {
        async getCollection(collection) {
          assert.equal(collection, 'events');
          return events;
        },
      };
    },
  });
  return exports;
}

function ids(events) {
  return Array.from(events, (event) => event.id);
}

test('unscoped upcoming events retain all campuses, sorting and expiration', async () => {
  const events = loadEvents([
    fixture('later', 'deanza', { date: new Date('2000-01-12') }),
    fixture('past', 'all', { date: new Date('2000-01-09') }),
    fixture('sooner', 'svc'),
  ]);
  assert.deepEqual(ids(await events.getUpcomingEvents(now)), ['sooner', 'later']);
});

test('Gather highlights only church-wide events, not campus or listed events', async () => {
  const events = loadEvents([
    fixture('campus', 'deanza'),
    fixture('church', 'all'),
    fixture('svc', 'svc', { tier: 'banner' }),
    fixture('listed', 'all', { tier: 'listed' }),
  ]);
  assert.deepEqual(ids(await events.getHighlightedEvents(now)), ['church', 'svc']);
});

test('each campus selects only its own highlighted events', async () => {
  const campuses = ['sjsu', 'stanford', 'ucsc', 'deanza', 'scu'];
  const events = loadEvents([
    ...campuses.map((campus) => fixture(campus, campus)),
    fixture('church', 'all'),
    fixture('svc', 'svc'),
  ]);
  for (const campus of campuses) {
    assert.deepEqual(ids(await events.getHighlightedEvents(now, campus)), [campus]);
  }
});

test('a campus with no matching upcoming events has no cards', async () => {
  const events = loadEvents([fixture('church', 'all'), fixture('other', 'ucsc')]);
  assert.deepEqual(ids(await events.getHighlightedEvents(now, 'deanza')), []);
  const campusOnly = loadEvents([
    fixture('campus', 'deanza', {
      tier: 'banner',
      banner: { text: 'Synthetic banner fixture', shortText: 'Fixture' },
    }),
  ]);
  assert.deepEqual(ids(await campusOnly.getHighlightedEvents(now)), []);
  assert.equal(await campusOnly.getActiveBannerEvent(now), null);
});

test('campus events remain on their end date and expire the following day', async () => {
  const events = loadEvents([
    fixture('single-day', 'deanza', { date: new Date('2000-01-10') }),
    fixture('multi-day', 'deanza', {
      date: new Date('2000-01-08'),
      endDate: new Date('2000-01-10'),
    }),
  ]);
  assert.deepEqual(ids(await events.getHighlightedEvents(now, 'deanza')), [
    'multi-day',
    'single-day',
  ]);
  assert.deepEqual(
    ids(await events.getHighlightedEvents(new Date('2000-01-11T12:00:00Z'), 'deanza')),
    []
  );
});

test('sitewide banner excludes campus events and preserves lead dates', async () => {
  const banner = { text: 'Synthetic banner fixture', shortText: 'Fixture' };
  const events = loadEvents([
    fixture('campus', 'deanza', { tier: 'banner', banner }),
    fixture('not-yet', 'all', {
      tier: 'banner',
      banner,
      bannerStartsAt: new Date('2000-01-11'),
    }),
    fixture('church', 'svc', { tier: 'banner', banner }),
  ]);
  assert.equal((await events.getActiveBannerEvent(now)).id, 'church');
  assert.equal(await events.getActiveBannerEvent(new Date('2000-01-12T12:00:00Z')), null);
});

test('separate SJSU sessions expire independently without church-wide placement', async () => {
  const events = loadEvents([
    fixture('first-session', 'sjsu', { date: new Date('2000-01-11') }),
    fixture('second-session', 'sjsu', { date: new Date('2000-01-18') }),
  ]);
  assert.deepEqual(
    ids(await events.getHighlightedEvents(new Date('2000-01-11T12:00:00Z'), 'sjsu')),
    ['first-session', 'second-session']
  );
  assert.deepEqual(
    ids(await events.getHighlightedEvents(new Date('2000-01-12T12:00:00Z'), 'sjsu')),
    ['second-session']
  );
  assert.deepEqual(
    ids(await events.getHighlightedEvents(new Date('2000-01-18T12:00:00Z'), 'sjsu')),
    ['second-session']
  );
  assert.deepEqual(
    ids(await events.getHighlightedEvents(new Date('2000-01-19T12:00:00Z'), 'sjsu')),
    []
  );
  assert.deepEqual(ids(await events.getHighlightedEvents(now)), []);
  assert.equal(await events.getActiveBannerEvent(now), null);
});

test('UCSC Sunday cards expire without appearing on Gather, other campuses or the banner', async () => {
  const events = loadEvents([fixture('ucsc-sunday', 'ucsc')]);
  assert.deepEqual(ids(await events.getHighlightedEvents(now, 'ucsc')), ['ucsc-sunday']);
  for (const campus of ['all', 'svc', 'sjsu', 'stanford', 'deanza', 'scu']) {
    assert.deepEqual(ids(await events.getHighlightedEvents(now, campus)), []);
  }
  assert.equal(await events.getActiveBannerEvent(now), null);
  assert.deepEqual(
    ids(await events.getHighlightedEvents(new Date('2000-01-12T12:00:00Z'), 'ucsc')),
    []
  );
});

test('an explicit ride pause is campus-specific and expires after the service', async () => {
  const events = loadEvents([
    fixture('offsite-service', 'svc', { rideTimes: { sjsu: null } }),
    fixture('campus-event', 'sjsu', { rideTimes: { ucsc: null } }),
  ]);
  const day = new Date('2000-01-11T12:00:00Z');
  const changes = await events.getRideChanges(day, 'sjsu');
  assert.deepEqual(changes.map((c) => c.text), ['Tuesday, January 11: no regular rides to Santa Clara.']);
  assert.deepEqual(await events.getRideChanges(day, 'ucsc'), []);
  assert.deepEqual(await events.getRideChanges(new Date('2000-01-12T12:00:00Z'), 'sjsu'), []);
});

test('ride time changes come only from upcoming church-wide events and expire with them', async () => {
  const events = loadEvents([
    fixture('changed-sunday', 'svc', { rideTimes: { sjsu: '3:30 PM' } }),
    fixture('past-sunday', 'svc', { date: new Date('2000-01-09'), rideTimes: { sjsu: '1 PM' } }),
    fixture('usual-sunday', 'svc', { date: new Date('2000-01-12') }),
    fixture('campus-event', 'ucsc', { rideTimes: { sjsu: '9 AM', ucsc: '9 AM' } }),
  ]);
  const changes = await events.getRideChanges(now, 'sjsu');
  assert.deepEqual(changes.map((c) => [c.event.id, c.text]), [
    ['changed-sunday', 'Tuesday, January 11: rides leave at 3:30 PM.'],
  ]);
  assert.deepEqual(await events.getRideChanges(now, 'ucsc'), []);
  assert.deepEqual(await events.getRideChanges(new Date('2000-01-12T12:00:00Z'), 'sjsu'), []);
});

test('Sunday schedule notices and multi-day retreats retain church-wide placement and expiration', async () => {
  const events = loadEvents([
    fixture('sunday-notice', 'svc'),
    fixture('retreat', 'all', {
      date: new Date('2000-01-14'),
      endDate: new Date('2000-01-16'),
    }),
  ]);
  assert.deepEqual(ids(await events.getHighlightedEvents(now)), ['sunday-notice', 'retreat']);
  assert.deepEqual(
    ids(await events.getHighlightedEvents(new Date('2000-01-12T12:00:00Z'))),
    ['retreat']
  );
  assert.deepEqual(
    ids(await events.getHighlightedEvents(new Date('2000-01-16T12:00:00Z'))),
    ['retreat']
  );
  assert.deepEqual(
    ids(await events.getHighlightedEvents(new Date('2000-01-17T12:00:00Z'))),
    []
  );
  assert.deepEqual(ids(await events.getHighlightedEvents(now, 'ucsc')), []);
  assert.equal(await events.getActiveBannerEvent(now), null);
});
