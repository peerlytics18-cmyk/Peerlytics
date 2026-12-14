import test from 'node:test';
import assert from 'node:assert/strict';
import {
  changePasswordErrors,
  deleteAccountErrors,
  deleteAccountMessage,
  mapChangePasswordError,
  needsEmailVerification,
  passwordStrength,
  resendWaitSeconds,
  signupErrors,
} from './signupLogic.js';

test('password strength grows with length and variety', () => {
  assert.equal(passwordStrength('').score, 0);
  assert.equal(passwordStrength('abc').label, 'Too short');
  assert.equal(passwordStrength('password').label, 'Too common');
  assert.equal(passwordStrength('abcdef').label, 'Weak');
  assert.equal(passwordStrength('abcdef12').label, 'Fair');
  assert.equal(passwordStrength('Abcdefgh12').label, 'Good');
  assert.equal(passwordStrength('Abcdefgh12!x').label, 'Strong');
  assert.equal(passwordStrength('aaaaaaaaaaaaaa').label, 'Weak');
  assert.equal(passwordStrength('Abcdefgh12!x').tip, '');
});

test('sign-up form: name, email, password, and matching confirmation; no role to choose', () => {
  const ok = { name: 'Pema', email: 'pema@cst.edu.bt', password: 'Secret12', confirm: 'Secret12' };
  assert.deepEqual(signupErrors(ok), {});
  assert.deepEqual(Object.keys(signupErrors({ ...ok, name: ' ', email: 'x', confirm: 'nope' })).sort(), ['confirm', 'email', 'name']);
  assert.match(signupErrors({ ...ok, password: 'abc', confirm: 'abc' }).password, /at least 6/);
  assert.match(signupErrors({ ...ok, password: 'password', confirm: 'password' }).password, /easy to guess/);
});

test('only unverified email/password accounts of students, lecturers or no role are held', () => {
  assert.equal(needsEmailVerification(null), false);
  assert.equal(needsEmailVerification({ hasPassword: true, emailVerified: false, role: 'student' }), true);
  assert.equal(needsEmailVerification({ hasPassword: true, emailVerified: false, role: null }), true);
  assert.equal(needsEmailVerification({ hasPassword: true, emailVerified: true, role: 'student' }), false);
  assert.equal(needsEmailVerification({ hasPassword: false, emailVerified: false, role: 'lecturer' }), false);
  assert.equal(needsEmailVerification({ hasPassword: true, emailVerified: false, role: 'superAdmin' }), false);
  assert.equal(needsEmailVerification({ hasPassword: true, emailVerified: false, role: 'collegeAdmin' }), false);
});

test('resend cooldown', () => {
  assert.equal(resendWaitSeconds(null, 1000), 0);
  assert.equal(resendWaitSeconds(1000, 1000), 60);
  assert.equal(resendWaitSeconds(1000, 31_000), 30);
  assert.equal(resendWaitSeconds(1000, 70_000), 0);
});

test('change password form and errors', () => {
  assert.deepEqual(changePasswordErrors({ current: 'old123', next: 'New1234', confirm: 'New1234' }), {});
  assert.deepEqual(Object.keys(changePasswordErrors({ current: '', next: 'abc', confirm: 'x' })).sort(), ['confirm', 'current', 'next']);
  assert.match(changePasswordErrors({ current: 'same12', next: 'same12', confirm: 'same12' }).next, /different/);
  assert.match(mapChangePasswordError({ code: 'auth/invalid-credential' }), /current password/);
  assert.match(mapChangePasswordError({ code: 'auth/requires-recent-login' }), /sign in again/);
});

test('PEER-42: deleting your own account needs the password (when there is one) and the word DELETE', () => {
  assert.deepEqual(deleteAccountErrors({ password: '', confirm: 'delete', hasPassword: true }), { password: 'Type your password.', confirm: 'Type DELETE in capital letters.' });
  assert.deepEqual(deleteAccountErrors({ password: '', confirm: ' DELETE ', hasPassword: false }), {}, 'a Google account confirms with Google');
  assert.deepEqual(deleteAccountErrors({ password: 'x', confirm: 'DELETE', hasPassword: true }), {});
  assert.match(deleteAccountMessage({ code: 'HAND_OVER_REQUIRED' }), /institution admin/);
  assert.equal(deleteAccountMessage({ code: 'auth/invalid-credential' }), 'Your current password is not right.');
});
