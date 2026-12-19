import assert from 'node:assert/strict';
import { test } from 'node:test';
import { TOUR_ROLES, TOUR_STEPS, shouldShowTour, tourFor } from './tourSteps.js';

test('PEER-57: every role has a short tour of plain cards', () => {
  for (const role of TOUR_ROLES) {
    const steps = tourFor(role);
    assert.ok(steps.length >= 3 && steps.length <= 6, role);
    for (const s of steps) {
      assert.ok(s.title.length <= 40 && s.body.length <= 260, `${role}: ${s.title}`);
      assert.doesNotMatch(s.body, /<|>/, 'text, never HTML');
    }
  }
  assert.deepEqual(tourFor('nobody'), []);
  assert.deepEqual(Object.keys(TOUR_STEPS).sort(), [...TOUR_ROLES].sort());
});

test('PEER-57: the tours keep the rules the app must say', () => {
  const all = (role) => tourFor(role).map((s) => s.body).join(' ');
  assert.match(all('student'), /never records the keys/);
  assert.match(all('student'), /signal, not proof/);
  assert.match(all('lecturer'), /signal, not proof/);
  assert.match(all('lecturer'), /only after they hand it in/);
});

test('PEER-57: shown once per role, only with the flag on and a profile loaded', () => {
  assert.equal(shouldShowTour({ enabled: true, role: 'student', profile: {} }), true);
  assert.equal(shouldShowTour({ enabled: true, role: 'student', profile: { toursSeen: { student: true } } }), false);
  assert.equal(shouldShowTour({ enabled: true, role: 'lecturer', profile: { toursSeen: { student: true } } }), true, 'a new role gets its own tour');
  assert.equal(shouldShowTour({ enabled: false, role: 'student', profile: {} }), false);
  assert.equal(shouldShowTour({ enabled: true, role: 'student', profile: null }), false);
  assert.equal(shouldShowTour({ enabled: true, role: 'guest', profile: {} }), false);
});
