import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isFreeMail } from './freeMail.js';

test('free addresses are told apart from a domain of your own', () => {
  for (const a of ['admin@gmail.com', 'x@yahoo.co.uk', 'x@outlook.com', 'x@hotmail.com', 'x@icloud.com']) assert.equal(isFreeMail(a), true, a);
  for (const a of ['noreply@cst.edu.bt', 'admin@peerlytics.example', 'gmail.com@college.bt', '', null]) assert.equal(isFreeMail(a), false, String(a));
});
