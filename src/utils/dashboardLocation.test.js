import { test } from 'node:test';
import assert from 'node:assert/strict';
import { backLabel, locationFromSearch, searchFor } from './dashboardLocation.js';

const place = (o) => ({ tab: null, courseId: null, workspaceId: null, fileId: null, ...o });

test('the open workspace and document come back from the address', () => {
  assert.deepEqual(locationFromSearch('?ws=g1&file=file-17'), place({ tab: 'editor', workspaceId: 'g1', fileId: 'file-17' }));
  assert.deepEqual(locationFromSearch('?ws=g1'), place({ tab: 'drive', workspaceId: 'g1' }));
  assert.deepEqual(locationFromSearch(''), place({}));
});

test('malformed ids are ignored, and a file needs its workspace', () => {
  assert.deepEqual(locationFromSearch('?ws=../etc&file=f1'), place({}));
  assert.deepEqual(locationFromSearch('?file=f1'), place({}));
  assert.deepEqual(locationFromSearch('?ws=g1&file=a%20b'), place({ tab: 'drive', workspaceId: 'g1' }));
});

test('PEER-42: the tab and the open module come back; unknown tabs and stray modules are dropped', () => {
  assert.deepEqual(locationFromSearch('?tab=calendar'), place({ tab: 'calendar' }));
  assert.deepEqual(locationFromSearch('?tab=courses&course=m-1'), place({ tab: 'courses', courseId: 'm-1' }));
  assert.deepEqual(locationFromSearch('?tab=calendar&course=m-1'), place({ tab: 'calendar' }));
  assert.deepEqual(locationFromSearch('?tab=admin'), place({}));
  assert.deepEqual(locationFromSearch('?tab=courses&course=../x'), place({ tab: 'courses' }));
  // A workspace in the address wins over a tab.
  assert.deepEqual(locationFromSearch('?tab=calendar&ws=g1'), place({ tab: 'drive', workspaceId: 'g1' }));
});

test('the address is written back, keeping other parameters', () => {
  assert.equal(searchFor({ workspaceId: 'g1', fileId: 'f1' }), '?ws=g1&file=f1');
  assert.equal(searchFor({ workspaceId: 'g1' }, '?ws=old&file=old&x=1'), '?x=1&ws=g1');
  assert.equal(searchFor({}, '?ws=g1&file=f1'), '');
  assert.equal(searchFor({ fileId: 'f1' }), '', 'no file without a workspace');
});

test('PEER-42: each tab has its own address, and reading it back gives the same place', () => {
  const places = [
    place({ tab: 'projects' }),
    place({ tab: 'courses' }),
    place({ tab: 'courses', courseId: 'm-1' }),
    place({ tab: 'calendar', workspaceId: 'g1' }), // a workspace still chosen elsewhere is not a place
    place({ tab: 'drive', workspaceId: 'g1', fileId: 'f1' }),
    place({ tab: 'editor', workspaceId: 'g1', fileId: 'f1' }),
    place({ tab: 'aiReport' }),
  ];
  const searches = places.map((p) => searchFor(p));
  assert.deepEqual(searches, ['', '?tab=courses', '?tab=courses&course=m-1', '?tab=calendar', '?ws=g1', '?ws=g1&file=f1', '?tab=aiReport']);
  assert.equal(new Set(searches).size, searches.length, 'different places, different addresses');
  assert.deepEqual(locationFromSearch(searches[2]), place({ tab: 'courses', courseId: 'm-1' }));
  assert.deepEqual(locationFromSearch(searches[5]), place({ tab: 'editor', workspaceId: 'g1', fileId: 'f1' }));
  assert.equal(searchFor({ tab: 'drive' }), '', 'a workspace tab without a workspace is home');
});

test('PEER-42: back labels name where you came from', () => {
  assert.equal(backLabel('courses', { courseId: 'm-1' }), 'Back to the module');
  assert.equal(backLabel('courses'), 'Back to Modules');
  assert.equal(backLabel('storage'), 'Back to Submitted Work');
  assert.equal(backLabel('drive'), null);
});
