// Colleges and licences in Firestore, on the same colleges/{id} documents billing uses
// (docs/firestore-model.md). A college's licence history is kept: setting a licence adds one, and
// the one with the latest start date is copied to the college as `currentLicence`. Each write and
// its auditLog entry go in one transaction.
import { FieldValue, Timestamp } from 'firebase-admin/firestore';
import { toMillis } from '../../../src/utils/billing.js';
import { collegeIdsOf } from '../billing/auditColleges.js';

export class StoreError extends Error {
  constructor(code) {
    super(code);
    this.code = code;
  }
}

const isoOrNull = (value) => (value == null ? null : new Date(toMillis(value)).toISOString());
const licenceView = (l) => (l ? { ...l, createdAt: isoOrNull(l.createdAt) } : null);

/** @param {FirebaseFirestore.Firestore} db */
export function createAdminStore(db, { now = Date.now } = {}) {
  const colleges = db.collection('colleges');
  const audit = (tx, actorUid, action, target, details) =>
    tx.create(db.collection('auditLog').doc(), {
      at: FieldValue.serverTimestamp(),
      actorUid,
      actorName: actorUid,
      action,
      target,
      reason: '',
      details,
      collegeIds: collegeIdsOf(details?.collegeId), // PEER-36
    });

  return {
    async listColleges() {
      const snap = await colleges.orderBy('name').get();
      return snap.docs.map((d) => ({
        id: d.id,
        name: d.get('name'),
        slug: d.get('slug') ?? null, // colleges added from the billing screens have none
        createdAt: isoOrNull(d.get('createdAt')),
        licence: licenceView(d.get('currentLicence')),
      }));
    },

    async createCollege({ name, slug }, actorUid) {
      const ref = colleges.doc();
      const slugRef = db.collection('collegeSlugs').doc(slug);
      const createdAt = Timestamp.fromMillis(now());
      await db.runTransaction(async (tx) => {
        if ((await tx.get(slugRef)).exists) throw new StoreError('SLUG_TAKEN');
        tx.create(slugRef, { collegeId: ref.id });
        tx.create(ref, { name, slug, emailDomain: '', adminUids: [], createdAt, createdBy: actorUid });
        audit(tx, actorUid, 'college.created', name, { collegeId: ref.id, slug });
      });
      return { id: ref.id, name, slug, createdAt: isoOrNull(createdAt), licence: null };
    },

    async addLicence(collegeId, { plan, seats, monthlyAiBudgetUsd, startsOn, endsOn }, actorUid) {
      const ref = colleges.doc(collegeId);
      const licenceRef = ref.collection('licences').doc();
      const fields = { plan, seats, monthlyAiBudgetUsd, startsOn, endsOn };
      const createdAt = Timestamp.fromMillis(now());
      await db.runTransaction(async (tx) => {
        const college = await tx.get(ref);
        if (!college.exists) throw new StoreError('NOT_FOUND');
        tx.create(licenceRef, { ...fields, createdAt });
        const current = college.get('currentLicence');
        if (!current || startsOn >= current.startsOn) {
          tx.update(ref, { currentLicence: { id: licenceRef.id, ...fields, createdAt } });
        }
        audit(tx, actorUid, 'licence.created', college.get('name'), { collegeId, licenceId: licenceRef.id, ...fields });
      });
      return licenceView({ id: licenceRef.id, ...fields, createdAt });
    },
  };
}
