// Filtering, ordering and counting for the Modules tab. Pure, for node --test.

/** Modules of one class (or all) whose code, title or lecturer contains every search word. */
export function filterCourses(courses, { classId = '', search = '' } = {}) {
  const words = search.toLowerCase().split(/\s+/).filter(Boolean);
  return courses.filter((c) => {
    if (classId && c.classId !== classId) return false;
    const text = `${c.code} ${c.title} ${c.lecturerName} ${c.className}`.toLowerCase();
    return words.every((w) => text.includes(w));
  });
}

/** Modules with something due, soonest first. */
export function upcomingDeadlines(courses, limit = 5) {
  return courses
    .filter((c) => c.nextAssignment)
    .sort((a, b) => Date.parse(a.nextAssignment.deadline) - Date.parse(b.nextAssignment.deadline))
    .slice(0, limit);
}

/** Places taken and offered (null for individual work, which has no limit), and how many submitted. */
export function placesOf(assignment, groups) {
  return {
    taken: groups.reduce((n, g) => n + g.members.length, 0),
    places: assignment.individual ? null : groups.length * assignment.groupSize,
    submitted: groups.filter((g) => g.status === 'submitted').length,
  };
}

/** The group `uid` is in for this assignment, or null. */
export function groupOf(course, assignmentId, uid) {
  return (course.groups || []).find((g) => g.assignmentId === assignmentId && g.members.some((m) => m.uid === uid)) ?? null;
}

/**
 * PEER-37: the lecturer's home. Their classes with student counts (a student is in one class, so
 * the total counts nobody twice), work handed in that they have not opened yet, and the next
 * deadline of each module, soonest first.
 */
export function lecturerSummary({ classes = [], courses = [], submissions = [], max = 5 } = {}) {
  const list = classes
    .map((c) => ({ id: c.id, name: c.name, students: Number(c.studentCount) || 0 }))
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
  return {
    classes: list,
    students: list.reduce((n, c) => n + c.students, 0),
    waiting: submissions.filter((s) => !s.reviewedAt).length,
    deadlines: upcomingDeadlines(courses, max),
  };
}

/**
 * PEER-74: a lecturer's AI-check words this semester (GET /api/lecturer/ai-words), with each
 * module named by its code. null when there is nothing to show.
 */
export function aiWordsSummary(aiWords, courses = []) {
  if (!aiWords) return null;
  if (!aiWords.subscription) return { running: false };
  const names = new Map(courses.map((c) => [c.id, c.code || c.title || c.id]));
  const pool = aiWords.subscription.pool || { total: 0, used: 0, left: 0, share: 0 };
  return {
    running: true,
    words: Number(aiWords.words) || 0,
    checks: Number(aiWords.checks) || 0,
    left: pool.left,
    total: pool.total,
    percent: Math.round((pool.share || 0) * 100),
    low: pool.total > 0 && pool.share >= 0.8,
    modules: (aiWords.byCourse || []).slice(0, 4).map((c) => ({ id: c.courseId || 'none', name: c.courseId ? names.get(c.courseId) || 'A module' : 'Workspaces', words: c.words })),
  };
}
