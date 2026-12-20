// PEER-73: the institution's semester subscriptions and invoices, live from Firestore. The rules
// let a college admin read only their own (the queries filter by collegeId).
import { useMemo } from 'react';
import { subscribeCollege, subscribeCollegeInvoices, subscribeCollegeSubscriptions } from '../../firebase/firestoreService';
import { toMillis } from '../../utils/billing.js';
import { currentSubscription, withState } from '../billingLogic';
import { useLive } from '../ui';

const none = (empty) => (cb) => (cb(empty), () => {});

export function useCollegePlan(collegeId) {
  const college = useLive((cb) => (collegeId ? subscribeCollege(collegeId, cb) : none(null)(cb)), [collegeId]);
  const subs = useLive((cb) => (collegeId ? subscribeCollegeSubscriptions(collegeId, cb) : none([])(cb)), [collegeId]);
  const invoices = useLive((cb) => (collegeId ? subscribeCollegeInvoices(collegeId, cb) : none([])(cb)), [collegeId]);

  const semesters = useMemo(() => (subs.data || []).filter((s) => s.kind === 'semester'), [subs.data]);
  const sortedInvoices = useMemo(
    () => (invoices.data || []).map((i) => ({ ...i, number: i.number || i.id })).sort((a, b) => (toMillis(b.issuedAt) ?? 0) - (toMillis(a.issuedAt) ?? 0)),
    [invoices.data]
  );
  return {
    loading: college.loading || subs.loading || invoices.loading,
    error: college.error || subs.error || invoices.error,
    college: college.data,
    subscriptions: semesters.map((s) => withState(s)),
    current: currentSubscription(semesters),
    invoices: sortedInvoices,
    unpaid: sortedInvoices.filter((i) => i.status === 'unpaid'),
  };
}
