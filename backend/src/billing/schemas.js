// Request bodies for the billing and college admin routes (routes.js). Strict: unknown fields
// are rejected.
import { z } from 'zod';
import { CHECK_PRICE, INSTITUTION_TYPES, MAX_GRACE_DAYS, MAX_PAYMENT_APPS, PAYMENT_APP_MAX, PAYMENT_METHODS, REFERENCE_PATTERN, monthsBetween, normalizeDomain } from '../../../src/utils/billing.js';

const reason = z.string().trim().min(3, 'Give a reason.').max(500);
const optionalReason = z.string().trim().max(500).optional();
const name = z.string().trim().min(2).max(120);
const money = z.number().int().min(0).max(10_000_000);
const isoDay = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Use the format YYYY-MM-DD.')
  .refine((v) => !Number.isNaN(Date.parse(`${v}T00:00:00Z`)), 'This is not a real date.');

export const idParam = z.string().trim().min(1).max(128).regex(/^[A-Za-z0-9_-]+$/);
// The address is also a document id, and those can't contain a slash.
const email = z.string().trim().toLowerCase().email().max(254).refine((v) => !v.includes('/'), 'This address cannot be used.');
export const emailBody = z.object({ email }).strict();

export const reasonBody = z.object({ reason }).strict();
// PEER-41: who takes over a lecturer's classes and modules.
const successorId = z.string().trim().min(1).max(128).regex(/^[A-Za-z0-9_-]+$/);
export const deleteAccountBody = z.object({ reason, successorId: successorId.optional() }).strict();
export const removeLecturerBody = z.object({ successorId: successorId.optional() }).strict();
// PEER-42: deleting your own account; the word is typed by the person, as in the admin screens.
export const deleteOwnAccountBody = z.object({ confirm: z.literal('DELETE') }).strict();
export const handOverBody = z.object({ reason, successorId }).strict();
export const extendBody = z.object({ reason: optionalReason }).strict();

export const planBody = z
  .object({
    name,
    price: money,
    days: z.number().int().min(1).max(1_000),
    seats: z.number().int().min(1).max(10_000),
    students: z.number().int().min(1).max(1_000_000),
    aiPerMonth: z.number().int().min(0).max(10_000_000),
    hidden: z.boolean().default(false),
  })
  .strict();

export const settingsBody = z
  .object({
    accountName: z.string().trim().min(2).max(120),
    accountNumber: z.string().trim().regex(/^[0-9 -]{6,30}$/, 'Use digits, spaces or hyphens.'),
    bank: z.string().trim().min(2).max(120),
    verificationMessage: z.string().trim().min(3).max(300),
    checkPrice: z.number().int().min(1).max(100_000).default(CHECK_PRICE), // one AI check without a plan
    graceDays: z.number().int().min(0).max(MAX_GRACE_DAYS),
    refundPolicy: z.string().trim().min(3).max(2_000),
    // PEER-36: the apps payers can choose. Checked against on every payment.
    paymentApps: z
      .array(z.string().trim().min(2, 'Each app needs a name.').max(PAYMENT_APP_MAX))
      .min(1, 'Keep at least one app.')
      .max(MAX_PAYMENT_APPS)
      .refine((list) => new Set(list.map((a) => a.toLowerCase())).size === list.length, 'Each app can be listed once.')
      .default([...PAYMENT_METHODS]),
    reason: optionalReason,
  })
  .strict();

export const collegeBody = z
  .object({
    name: z.string().trim().min(2).max(200),
    type: z.enum(INSTITUTION_TYPES).default('college'),
    // Optional: many schools share a domain or have none. Invitations go to exact addresses, so
    // the domain is only an extra check against typing mistakes.
    emailDomain: z
      .string()
      .refine((v) => !v.trim() || Boolean(normalizeDomain(v)), 'Use a domain such as college.edu.bt, or leave it empty.')
      .transform((v) => normalizeDomain(v) || '')
      .default(''),
  })
  .strict();

// PEER-36: a super admin edits an institution; every field is sent, with an optional reason.
export const collegeEditBody = z
  .object({
    name: z.string().trim().min(2).max(200),
    type: z.enum(INSTITUTION_TYPES),
    emailDomain: collegeBody.shape.emailDomain,
    reason: optionalReason,
  })
  .strict();

// "Register my institution" (registrations.js). The numbers help to choose a plan.
export const registrationBody = collegeBody.extend({
  position: z.string().trim().min(2).max(120),
  lecturers: z.number().int().min(1).max(10_000),
  students: z.number().int().min(1).max(1_000_000),
  note: z.string().trim().max(500).default(''),
});

// Pilot testing (PEER-52, pilots.js).
export const pilotBody = z
  .object({
    name: z.string().trim().min(2).max(200),
    type: z.enum(INSTITUTION_TYPES).default('college'),
    email, // its admin
    seats: z.number().int().min(1).max(500),
    students: z.number().int().min(1).max(10_000),
    aiPerMonth: z.number().int().min(0).max(10_000),
    days: z.number().int().min(1).max(365),
  })
  .strict();
export const removePilotBody = z.object({ reason, everyone: z.boolean().default(false) }).strict();
export const clearPaymentsBody = z.object({ confirm: z.literal('DELETE'), count: z.number().int().min(1), reason }).strict();
export const studentInviteBody = z.object({ email, classId: idParam.nullable().optional() }).strict();
// PEER-54: a list of students from a CSV file, at most 100 at a time.
export const studentBatchBody = z.object({ students: z.array(studentInviteBody).min(1).max(100) }).strict();

export const appointBody = z
  .object({ email, reason })
  .strict();

export const grantBody = z
  .object({
    collegeId: idParam,
    planId: idParam,
    days: z.number().int().min(1).max(1_000),
    reason,
  })
  .strict();

export const suspendBody = z.object({ suspended: z.boolean(), reason }).strict();
// PEER-35: an admin edits an account's name (email and role change elsewhere).
export const accountEditBody = z.object({ name }).strict();

export const paymentBody = z
  .object({
    planId: idParam,
    reference: z.string().regex(REFERENCE_PATTERN, 'Use the reference shown on the payment step.'),
    journalNo: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z0-9-]{6,30}$/, "Use the journal number from your bank app's success screen."),
    amount: money,
    method: z.string().trim().min(2).max(PAYMENT_APP_MAX), // the app it was paid with; must be in Payment settings (PEER-36)
    paidOn: isoDay,
  })
  .strict();

// What the college admin's Usage and Activity log filter by (PEER-51).
export const MAX_USAGE_MONTHS = 12;
const month = z.string().regex(/^20\d{2}-(0[1-9]|1[0-2])$/, 'Use a month like 2026-11.');
/** One month, or every month from `from` to `to`; neither means this month. */
export const usageQuery = z
  .object({ month: month.optional(), from: month.optional(), to: month.optional() })
  .strict()
  .refine((q) => !q.from === !q.to, 'Give both the first and the last month.')
  .refine((q) => {
    if (!q.from || !q.to) return true;
    const count = monthsBetween(q.from, q.to).length;
    return count >= 1 && count <= MAX_USAGE_MONTHS;
  }, `Choose between 1 and ${MAX_USAGE_MONTHS} months.`);
export const activityQuery = z
  .object({ from: isoDay.optional(), to: isoDay.optional() })
  .strict()
  .refine((q) => !q.from || !q.to || q.from <= q.to, 'The start date is after the end date.');

// One AI check for one document (singleChecks.js): a plan payment without the plan.
const fileId = z.string().regex(/^[A-Za-z0-9_-]{1,200}$/);
export const checkPaymentBody = paymentBody.omit({ planId: true }).extend({ fileId });
export const checkInfoQuery = z.object({ fileId }).strict();
