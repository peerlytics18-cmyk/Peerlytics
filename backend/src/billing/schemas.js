// Request bodies for the billing and college admin routes (routes.js). Strict: unknown fields
// are rejected.
import { z } from 'zod';
import { BANK_REF_PATTERN, INSTITUTION_TYPES, WORDS_UNIT, monthsBetween, normalizeDomain } from '../../../src/utils/billing.js';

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

// PEER-73: a plan is a price and words per student for a semester. Optional: the price of 1,000
// extra words, the semester's dates and the most students it may have.
const words = z.number().int().min(0).max(10_000_000);
const optionalDay = isoDay.nullable().default(null);
export const planBody = z
  .object({
    name,
    pricePerStudent: money,
    wordsPerStudent: words.min(WORDS_UNIT / 10, 'Give each student at least 100 words.'),
    extraPer1000: money.nullable().default(null),
    semesterStart: optionalDay,
    semesterEnd: optionalDay,
    maxStudents: z.number().int().min(1).max(1_000_000).nullable().default(null),
  })
  .strict()
  .refine((p) => Boolean(p.semesterStart) === Boolean(p.semesterEnd), { message: 'Give both semester dates, or neither.', path: ['semesterEnd'] })
  .refine((p) => !p.semesterStart || p.semesterEnd >= p.semesterStart, { message: 'The semester ends before it starts.', path: ['semesterEnd'] });
export const archiveBody = z.object({ archived: z.boolean() }).strict();

const dates = {
  startOn: isoDay,
  endOn: isoDay,
};
const datesInOrder = (b) => b.endOn >= b.startOn && Date.parse(b.endOn) - Date.parse(b.startOn) <= 2 * 366 * 86_400_000;
const seats = z.number().int().min(1).max(100_000);
export const subscriptionBody = z
  .object({ collegeId: z.string().trim().min(1).max(128).regex(/^[A-Za-z0-9_-]+$/), planId: z.string().trim().min(1).max(128).regex(/^[A-Za-z0-9_-]+$/), seats, ...dates, reason: optionalReason })
  .strict()
  .refine(datesInOrder, { message: 'The end must be after the start, within two years.', path: ['endOn'] });
export const renewBody = z
  .object({ seats: seats.optional(), ...dates, reason: optionalReason })
  .strict()
  .refine(datesInOrder, { message: 'The end must be after the start, within two years.', path: ['endOn'] });
export const topUpBody = z.object({ words: words.min(1), pricePer1000: money.optional(), reason: optionalReason }).strict();
export const seatsBody = z.object({ seats, reason: optionalReason }).strict();
// The bank transfer that pays an invoice. The bank reference is unique (journals.js).
export const invoicePaymentBody = z
  .object({
    amountNu: money,
    paidOn: isoDay,
    bankRef: z.string().trim().toUpperCase().regex(BANK_REF_PATTERN, 'Use the journal number or reference from the bank statement.'),
  })
  .strict();
// PEER-74: provider prices, the dated exchange rate and the monthly cap, all typed by a super admin.
const usd = z.number().finite().min(0).max(1_000_000);
export const aiPricingBody = z
  .object({
    pangramUsdPer1000Words: usd,
    openaiInputUsdPer1M: usd,
    openaiOutputUsdPer1M: usd,
    usdToNu: z.number().finite().gt(0).max(100_000),
    rateOn: isoDay,
    monthlyCapUsd: usd.nullable(),
  })
  .strict();
export const providerBilledBody = z.object({ pangramUsd: usd, openaiUsd: usd, note: z.string().trim().max(500).default('') }).strict();
export const monthParam = z.string().regex(/^20\d{2}-(0[1-9]|1[0-2])$/);
export const adjustWordsBody = z
  .object({ words: z.number().int().min(-10_000_000).max(10_000_000).refine((n) => n !== 0, 'Use a number of words other than 0.'), reason })
  .strict();
export const clearLegacyBody = z.object({ confirm: z.literal('DELETE'), reason }).strict();

export const settingsBody = z
  .object({
    accountName: z.string().trim().min(2).max(120),
    accountNumber: z.string().trim().regex(/^[0-9 -]{6,30}$/, 'Use digits, spaces or hyphens.'),
    bank: z.string().trim().min(2).max(120),
    dueDays: z.number().int().min(0).max(90).default(14), // an invoice is due this many days after it is issued
    invoiceNote: z.string().trim().max(1_000).default(''), // printed at the bottom of every invoice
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
    seats: z.number().int().min(1).max(10_000), // students
    wordsPerStudent: words,
    days: z.number().int().min(1).max(365),
  })
  .strict();
export const removePilotBody = z.object({ reason, everyone: z.boolean().default(false) }).strict();
export const studentInviteBody = z.object({ email, classId: idParam.nullable().optional() }).strict();
// PEER-54: a list of students from a CSV file, at most 100 at a time.
export const studentBatchBody = z.object({ students: z.array(studentInviteBody).min(1).max(100) }).strict();

export const appointBody = z
  .object({ email, reason })
  .strict();

export const suspendBody = z.object({ suspended: z.boolean(), reason }).strict();
// PEER-35: an admin edits an account's name (email and role change elsewhere).
export const accountEditBody = z.object({ name }).strict();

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

