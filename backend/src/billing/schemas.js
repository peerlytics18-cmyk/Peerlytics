// Request bodies for the billing and college admin routes (routes.js). Strict: unknown fields
// are rejected.
import { z } from 'zod';
import { CHECK_PRICE, INSTITUTION_TYPES, MAX_GRACE_DAYS, PAYMENT_METHODS, REFERENCE_PATTERN, normalizeDomain } from '../../../src/utils/billing.js';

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

// "Register my institution" (registrations.js). The numbers help to choose a plan.
export const registrationBody = collegeBody.extend({
  position: z.string().trim().min(2).max(120),
  lecturers: z.number().int().min(1).max(10_000),
  students: z.number().int().min(1).max(1_000_000),
  note: z.string().trim().max(500).default(''),
});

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
    method: z.enum(PAYMENT_METHODS), // the app it was paid with
    paidOn: isoDay,
  })
  .strict();

// One AI check for one document (singleChecks.js): a plan payment without the plan.
const fileId = z.string().regex(/^[A-Za-z0-9_-]{1,200}$/);
export const checkPaymentBody = paymentBody.omit({ planId: true }).extend({ fileId });
export const checkInfoQuery = z.object({ fileId }).strict();
