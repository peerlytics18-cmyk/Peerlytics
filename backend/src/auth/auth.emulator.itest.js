// Integration test against the Firebase Auth and Firestore emulators with real ID tokens.
// Run from the repo root: npm run test:auth  (firebase emulators:exec sets the *_EMULATOR_HOST vars).
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import express from 'express';
import { initializeApp as initClient, deleteApp } from 'firebase/app';
import {
  connectAuthEmulator,
  createUserWithEmailAndPassword,
  getAuth as getClientAuth,
  GoogleAuthProvider,
  signInWithCredential,
} from 'firebase/auth';
import { createAuthRouter } from './routes.js';
import { getAdmin } from './firebaseAdmin.js';

const host = process.env.FIREBASE_AUTH_EMULATOR_HOST;
if (!host || !process.env.FIRESTORE_EMULATOR_HOST) {
  throw new Error('Run this through `npm run test:auth` so the Auth and Firestore emulators are up.');
}
const projectId = process.env.GCLOUD_PROJECT || 'demo-peerlytics';

let server;
let baseUrl;
let clientApp;
let clientAuth;
let admin;

before(async () => {
  admin = getAdmin();
  assert.ok(admin, 'Admin SDK should start against the emulator');
  const app = express();
  app.use(express.json());
  app.use('/api', createAuthRouter());
  await new Promise((resolve) => {
    server = app.listen(0, resolve);
  });
  baseUrl = `http://127.0.0.1:${server.address().port}`;

  clientApp = initClient({ apiKey: 'demo-key', projectId, authDomain: `${projectId}.firebaseapp.com` }, 'itest');
  clientAuth = getClientAuth(clientApp);
  connectAuthEmulator(clientAuth, `http://${host}`, { disableWarnings: true });

  // Start from an empty emulator so reruns are independent.
  await fetch(`http://${host}/emulator/v1/projects/${projectId}/accounts`, { method: 'DELETE' });
});

after(async () => {
  await new Promise((resolve) => server.close(resolve));
  await deleteApp(clientApp);
});

async function call(method, path, token, body) {
  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status, body: await res.json() };
}

let counter = 0;
async function emailUser() {
  counter += 1;
  const cred = await createUserWithEmailAndPassword(clientAuth, `user${counter}@example.com`, 'secret123');
  return cred.user;
}

async function googleUser(email) {
  const credential = GoogleAuthProvider.credential(
    JSON.stringify({ sub: `google-${email}`, email, email_verified: true, name: 'Google User' })
  );
  const cred = await signInWithCredential(clientAuth, credential);
  return cred.user;
}

const tick = () => new Promise((resolve) => setTimeout(resolve, 1100)); // revocation has 1 s granularity

/** What clicking the link in the verification email does. */
async function verify(user) {
  await admin.auth.updateUser(user.uid, { emailVerified: true });
  return user.getIdToken(true);
}

test('email sign-up: nothing until verified, then a student whose token carries the claim', async () => {
  const user = await emailUser();
  const early = await call('POST', '/api/auth/setup', await user.getIdToken(), {});
  assert.deepEqual([early.status, early.body.code], [403, 'EMAIL_NOT_VERIFIED']);

  const done = await call('POST', '/api/auth/setup', await verify(user), {});
  assert.deepEqual([done.status, done.body.role, done.body.collegeId], [200, 'student', null]);
  const token = await user.getIdToken(true);
  const { claims } = await user.getIdTokenResult();
  assert.deepEqual([claims.role, claims.collegeId], ['student', null]);
  assert.equal((await call('GET', '/api/auth/me', token)).body.role, 'student');
  assert.equal((await admin.db.collection('users').doc(user.uid).get()).get('role'), 'student');
});

test('a Google account at an invited address becomes a lecturer and uses up the invitation', async () => {
  const invite = admin.db.collection('lecturerInvites').doc('lect@example.com');
  await invite.set({ email: 'lect@example.com', collegeId: 'cst', collegeName: 'CST' });
  const user = await googleUser('lect@example.com');
  const token = await user.getIdToken();
  assert.deepEqual((await call('GET', '/api/auth/me', token)).body.invite, { collegeName: 'CST', role: 'lecturer' });
  assert.deepEqual((await call('POST', '/api/auth/setup', token, {})).body, { role: 'lecturer', collegeId: 'cst', collegeName: 'CST' });
  assert.equal((await invite.get()).exists, false);
});

test('a pilot invitation makes its admin, or a student in the chosen class (PEER-52)', async () => {
  const { db } = admin;
  await db.doc('colleges/pilot1').set({ name: 'Pilot College', pilot: true, adminUids: [] });
  await db.doc('classes/pc').set({ name: '1IT', collegeId: 'pilot1', studentCount: 4, lecturerIds: [] });
  const invite = (email, extra) => db.doc(`lecturerInvites/${email}`).set({ email, collegeId: 'pilot1', collegeName: 'Pilot College', ...extra });
  await invite('head@example.com', { role: 'collegeAdmin' });
  await invite('stud@example.com', { role: 'student', classId: 'pc' });

  const head = await googleUser('head@example.com');
  assert.deepEqual((await call('POST', '/api/auth/setup', await head.getIdToken(), {})).body, { role: 'collegeAdmin', collegeId: 'pilot1', collegeName: 'Pilot College' });
  assert.deepEqual((await db.doc('colleges/pilot1').get()).get('adminUids'), [head.uid]);

  const stud = await googleUser('stud@example.com');
  assert.deepEqual((await call('GET', '/api/auth/me', await stud.getIdToken())).body.invite, { collegeName: 'Pilot College', role: 'student' });
  assert.deepEqual((await call('POST', '/api/auth/setup', await stud.getIdToken(), {})).body, { role: 'student', collegeId: null, collegeName: 'Pilot College' });
  assert.equal((await db.doc(`studentClasses/${stud.uid}`).get()).get('classId'), 'pc');
  assert.equal((await db.doc('classes/pc').get()).get('studentCount'), 5);
  assert.ok((await db.doc(`colleges/pilot1/students/${stud.uid}`).get()).exists);
  assert.ok((await db.doc(`classes/pc/members/${stud.uid}`).get()).exists);
  assert.equal((await db.doc('lecturerInvites/stud@example.com').get()).exists, false);
});

test('nobody can choose a role for themselves', async () => {
  const user = await emailUser();
  const token = await verify(user);
  for (const role of ['lecturer', 'collegeAdmin', 'superAdmin']) {
    const r = await call('POST', '/api/auth/setup', token, { role });
    assert.deepEqual([r.status, r.body.code], [400, 'INVALID_BODY']);
  }
  assert.equal((await admin.auth.getUser(user.uid)).customClaims?.role, undefined);
});

test('superAdmin route: students are refused; a superAdmin can promote others but not change itself', async () => {
  const stu = await emailUser();
  await call('POST', '/api/auth/setup', await verify(stu), {});
  const stuToken = await stu.getIdToken(true);

  const self = await call('POST', `/api/admin/users/${stu.uid}/role`, stuToken, { role: 'superAdmin' });
  assert.deepEqual([self.status, self.body.code], [403, 'FORBIDDEN']);

  // First superAdmin is made outside HTTP, as set-role.js does.
  const sa = await emailUser();
  await admin.auth.setCustomUserClaims(sa.uid, { role: 'superAdmin', collegeId: null });
  const saToken = await sa.getIdToken(true);

  const own = await call('POST', `/api/admin/users/${sa.uid}/role`, saToken, { role: 'student' });
  assert.deepEqual([own.status, own.body.code], [403, 'CANNOT_CHANGE_OWN_ROLE']);

  const missing = await call('POST', '/api/admin/users/no-such-uid/role', saToken, { role: 'student' });
  assert.deepEqual([missing.status, missing.body.code], [404, 'USER_NOT_FOUND']);

  // A role in a college needs a college that exists (PEER-35).
  const noCollege = await call('POST', `/api/admin/users/${stu.uid}/role`, saToken, { role: 'collegeAdmin', collegeId: 'cst' });
  assert.deepEqual([noCollege.status, noCollege.body.code], [404, 'COLLEGE_NOT_FOUND']);
  await admin.db.collection('colleges').doc('cst').set({ name: 'CST' });

  await tick();
  const promote = await call('POST', `/api/admin/users/${stu.uid}/role`, saToken, { role: 'collegeAdmin', collegeId: 'cst' });
  assert.deepEqual(promote.body, { uid: stu.uid, role: 'collegeAdmin', collegeId: 'cst' });
  const record = await admin.auth.getUser(stu.uid);
  assert.deepEqual(record.customClaims, { role: 'collegeAdmin', collegeId: 'cst' });

  // The student's old token was revoked by the role change.
  const stale = await call('GET', '/api/auth/me', stuToken);
  assert.deepEqual([stale.status, stale.body.code], [401, 'TOKEN_REVOKED']);
});

test('no token and a forged token are refused', async () => {
  assert.equal((await call('GET', '/api/auth/me')).body.code, 'NO_TOKEN');
  assert.equal((await call('GET', '/api/auth/me', 'not-a-jwt')).body.code, 'TOKEN_INVALID');
});
