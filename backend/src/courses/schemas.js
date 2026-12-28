// Request bodies and codes for classes and modules.
import { randomInt } from 'node:crypto';
import { z } from 'zod';
import { MAX_GROUPS, MAX_GROUP_SIZE } from '../../../src/utils/billing.js';
import { MAX_WORD_GOAL } from '../../../src/utils/wordGoal.js';

// No 0/O, 1/I/L: codes are read aloud and copied from a board.
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const newCode = () => Array.from({ length: 8 }, () => ALPHABET[randomInt(ALPHABET.length)]).join('');

const clean = (v) => (typeof v === 'string' ? v.toUpperCase().replace(/\s+/g, '') : v);
const text = (min, max) => z.string().trim().min(min).max(max);

/** "1 it" and "1IT" are the same class. */
export const className = z.preprocess(clean, z.string().regex(/^[A-Z0-9][A-Z0-9-]{0,19}$/, 'Use letters and digits, for example 1IT.'));
export const classBody = z.object({ name: className }).strict();
export const joinBody = z
  .object({ code: z.preprocess((v) => (typeof v === 'string' ? clean(v).replace(/-/g, '') : v), z.string().min(1).max(64)) })
  .strict();
export const classPatch = z
  .object({ joinEnabled: z.boolean().optional(), newCodes: z.literal(true).optional() })
  .strict()
  .refine((b) => b.joinEnabled !== undefined || b.newCodes, 'Nothing to change.');

export const courseBody = z
  .object({ classId: z.string().uuid(), code: text(2, 20), title: text(2, 200), description: z.string().trim().max(5000).default('') })
  .strict();
/** PEER-37: change any of a module's code, title or description. */
export const coursePatch = z
  .object({ code: courseBody.shape.code.optional(), title: courseBody.shape.title.optional(), description: z.string().trim().max(5000).optional() })
  .strict()
  .refine((b) => Object.keys(b).length > 0, 'Nothing to change.');
export const announcementBody = z.object({ body: text(1, 10_000) }).strict();

/** PEER-50: how long the work should be, as a range of words. */
export const wordGoal = z
  .object({ min: z.number().int().min(1).max(MAX_WORD_GOAL), max: z.number().int().min(1).max(MAX_WORD_GOAL) })
  .strict()
  .refine((g) => g.min < g.max, 'The most words must be more than the fewest.');

const weight = z.number().min(0).max(1);
const hundredths = (r) => ['time', 'edits', 'writing', 'tasks'].map((k) => Math.round(r[k] * 100));
export const assignmentBody = z
  .object({
    title: text(2, 200),
    brief: text(1, 20_000),
    deadline: z.string().datetime({ offset: true }),
    // Individual: every student gets their own workspace when they start, so there are no groups to set.
    individual: z.boolean().default(false),
    groupCount: z.number().int().min(1).max(MAX_GROUPS).optional(),
    groupSize: z.number().int().min(1).max(MAX_GROUP_SIZE).optional(),
    wordGoal: wordGoal.optional(),
    // PEER-65: lecturers see "Student A" ... instead of names until they release the grades.
    anonymousMarking: z.boolean().default(true),
    rubric: z
      .object({ time: weight, edits: weight, writing: weight, tasks: weight })
      .strict()
      .refine((r) => hundredths(r).reduce((a, b) => a + b, 0) === 100, 'The weights must add up to 100%.'),
  })
  .strict()
  .refine((b) => b.individual || (b.groupCount && b.groupSize), { message: 'Give the number of groups and their size.', path: ['groupCount'] });

export const assignmentPatch = z
  .object({
    joinOpen: z.boolean().optional(),
    terminate: z.literal(true).optional(),
    newCode: z.literal(true).optional(),
    title: text(2, 200).optional(),
    brief: text(1, 20_000).optional(),
    wordGoal: wordGoal.nullable().optional(), // null takes it away
    anonymousMarking: z.boolean().optional(),
  })
  .strict()
  .refine((b) => Object.keys(b).length > 0, 'Nothing to change.')
  .refine((b) => !b.terminate || Object.keys(b).length === 1, 'End the assignment separately from other changes.');

export const groupId = z.string().regex(/^[A-Za-z0-9_-]{1,128}$/);
/** The code is for students who are not in the class. Classmates join from the module page.
 *  No groupId for an individual assignment: the student starts their own workspace. */
export const joinGroupBody = z.object({ groupId: groupId.optional(), code: joinBody.shape.code.optional() }).strict();
/** null takes the student out of their group. */
export const moveBody = z.object({ groupId: groupId.nullable() }).strict();

export const uuidParam = z.string().uuid();
export const uidParam = z.string().min(1).max(128).refine((v) => !v.includes('/'));
