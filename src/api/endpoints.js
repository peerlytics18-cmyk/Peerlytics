// Backend endpoints, built on a client from createApiClient (src/api/client.js).
// Kept free of Firebase imports so they can be tested with a stubbed client.

const seg = encodeURIComponent;

// What the admin screens may call (src/api/index.js builds billingApi and collegeApi from these).
// client.test.js checks that each name exists and that every call in src/admin is listed.
export const BILLING_API_METHODS = [
  'createPlan',
  'updatePlan',
  'archivePlan',
  'deletePlan',
  'createSubscription',
  'renewSubscription',
  'topUpSubscription',
  'addSubscriptionSeats',
  'suspendSubscription',
  'resumeSubscription',
  'cancelSubscription',
  'payInvoice',
  'voidInvoice',
  'savePaymentSettings',
  'addCollege',
  'approveCollegeRequest',
  'rejectCollegeRequest',
  'appointCollegeAdmin',
  'setUserSuspended',
  'setUserRole',
  'editCollege',
  'removeCollege',
  'editUser',
  'deleteUser',
  'resetTwoStep',
  'getPilots',
  'startPilot',
  'removePilot',
  'clearLegacyBilling',
  // PEER-74
  'adjustSubscriptionWords',
  'saveAiPricing',
  'setProviderBilled',
  'setFeedbackStatus',
  'sendTestEmail',
];
export const COLLEGE_API_METHODS = [
  'getCollegeOverview',
  'getCollegeLecturers',
  'inviteLecturer',
  'getCollegeStudents',
  'inviteStudent',
  'inviteStudents',
  'removeStudent',
  'resendInvite',
  'withdrawInvite',
  'removeLecturer',
  'editLecturer',
  'deleteLecturer',
  'handOverFormer',
  'getCollegeCourses',
  'getCollegeClasses',
  'getCollegeActivity',
  'getCollegeUsage',
];

/** "?from=…&to=…" with only the ends that are set. */
function rangeQuery({ from, to } = {}) {
  const query = new URLSearchParams({ ...(from ? { from } : {}), ...(to ? { to } : {}) }).toString();
  return query ? `?${query}` : '';
}

export function createApi(client) {
  return {
    /** Give a new, verified account its role. The server decides. Returns { role, collegeId, collegeName }. */
    setupAccount: () => client.request('/api/auth/setup', { method: 'POST', body: {} }),

    /**
     * PEER-67: our branded password-reset email (no sign-in). Returns { handled }; handled:false
     * means the server didn't send it and Firebase should.
     */
    requestResetEmail: (email, continueUrl) =>
      client.request('/api/auth/password-reset', { method: 'POST', auth: false, body: continueUrl ? { email, continueUrl } : { email } }),

    /** PEER-67: our branded verify-your-email message to the signed-in address. Returns { handled }. */
    requestVerifyEmail: (continueUrl) =>
      client.request('/api/auth/send-verification', { method: 'POST', body: continueUrl ? { continueUrl } : {} }),

    /** The signed-in user as the backend sees them: { uid, email, role, collegeId, invite }. */
    getMe: () => client.request('/api/auth/me'),

    /** Accept a college admin's lecturer invitation (getMe().invite). */
    acceptInvite: () => client.request('/api/auth/accept-invite', { method: 'POST', body: {} }),

    /** PEER-45: change your own name, once in 30 days. Returns { name, nextChangeAt }. */
    changeMyName: (name) => client.request('/api/account/name', { method: 'PATCH', body: { name } }),

    /** PEER-45: a test notification to yourself, sent the way a real one is. */
    sendTestNotification: () => client.request('/api/account/test-notification', { method: 'POST', body: {} }),

    /** PEER-42: delete your own account (student or lecturer), right after typing the password again. */
    deleteOwnAccount: () => client.request('/api/account/delete', { method: 'POST', body: { confirm: 'DELETE' } }),

    /** A workspace of your own. deadline is an ISO string or null. Free accounts have a limit. */
    createWorkspace: ({ name, deadline = null }) => client.request('/api/workspaces', { method: 'POST', body: { name, deadline } }),
    /** Remove obsolete deadlines from a personal free workspace, restoring ordinary document editing. */
    clearPersonalWorkspaceDeadline: (id) => client.request(`/api/workspaces/${seg(id)}/clear-personal-deadline`, { method: 'POST', body: {} }),

    /** A free account asks to register its institution (utils/registration.js). */
    requestCollege: (form) => client.request('/api/college-requests', { method: 'POST', body: form }),

    /** PEER-54: anyone signed in. kind: problem | idea | other; page: the address path. */
    sendFeedback: ({ kind, message, page }) => client.request('/api/feedback', { method: 'POST', body: { kind, message, page } }),

    /** PEER-53: { uid, name } of the account with this email, for someone in the workspace. */
    findPerson: (groupId, email, role) => client.request(`/api/groups/${seg(groupId)}/find-person`, { method: 'POST', body: { email, role } }),

    /** PEER-38: tell someone they were added to a workspace (the server checks both are in it). */
    sendInviteNotice: (groupId, uid) => client.request(`/api/groups/${seg(groupId)}/invite-notice`, { method: 'POST', body: { uid } }),
    /** PEER-60: everything held about you, as JSON; and sign out on every device. */
    exportMyData: () => client.request('/api/account/export'),
    signOutEverywhere: () => client.request('/api/account/sign-out-everywhere', { method: 'POST', body: {} }),
    sendFeedbackNotice: (groupId, fileId) => client.request(`/api/groups/${seg(groupId)}/feedback-notice`, { method: 'POST', body: { fileId } }),

    // Classes (1IT, 4EE) and modules: backend/src/courses/routes.js.
    listClasses: async () => (await client.request('/api/classes')).classes,
    createClass: (body) => client.request('/api/classes', { method: 'POST', body }),
    /** Any code: { kind: 'class', ...class } once joined, or { kind: 'assignment', ...assignment, groups }. */
    useCode: (code) => client.request('/api/join', { method: 'POST', body: { code } }),
    updateClass: (id, body) => client.request(`/api/classes/${seg(id)}`, { method: 'PATCH', body }),
    deleteClass: (id) => client.request(`/api/classes/${seg(id)}`, { method: 'DELETE' }),
    archiveClass: (id) => client.request(`/api/classes/${seg(id)}/archive`, { method: 'POST', body: {} }),
    restoreClass: (id) => client.request(`/api/classes/${seg(id)}/restore`, { method: 'POST', body: {} }),
    listClassMembers: async (id) => (await client.request(`/api/classes/${seg(id)}/members`)).members,
    removeClassMember: (id, uid) => client.request(`/api/classes/${seg(id)}/members/${seg(uid)}`, { method: 'DELETE' }),
    leaveClass: (id) => client.request(`/api/classes/${seg(id)}/leave`, { method: 'POST', body: {} }),
    listMyCourses: async () => (await client.request('/api/courses')).courses,
    /** PEER-74: a lecturer's own AI-check words this semester. */
    getMyAiWords: () => client.request('/api/lecturer/ai-words'),
    createCourse: (body) => client.request('/api/courses', { method: 'POST', body }),
    getCourse: (id) => client.request(`/api/courses/${seg(id)}`),
    postAnnouncement: (id, body) => client.request(`/api/courses/${seg(id)}/announcements`, { method: 'POST', body }),
    // PEER-37: edit and delete.
    updateCourse: (id, body) => client.request(`/api/courses/${seg(id)}`, { method: 'PATCH', body }),
    deleteCourse: (id) => client.request(`/api/courses/${seg(id)}`, { method: 'DELETE' }),
    archiveCourse: (id) => client.request(`/api/courses/${seg(id)}/archive`, { method: 'POST', body: {} }),
    restoreCourse: (id) => client.request(`/api/courses/${seg(id)}/restore`, { method: 'POST', body: {} }),
    editAnnouncement: (courseId, id, body) => client.request(`/api/courses/${seg(courseId)}/announcements/${seg(id)}`, { method: 'PATCH', body }),
    deleteAnnouncement: (courseId, id) => client.request(`/api/courses/${seg(courseId)}/announcements/${seg(id)}`, { method: 'DELETE' }),
    deleteAssignment: (id) => client.request(`/api/assignments/${seg(id)}`, { method: 'DELETE' }),
    deleteGroup: (assignmentId, groupId) => client.request(`/api/assignments/${seg(assignmentId)}/groups/${seg(groupId)}`, { method: 'DELETE' }),
    createAssignment: (id, body) => client.request(`/api/courses/${seg(id)}/assignments`, { method: 'POST', body }),
    updateAssignment: (id, body) => client.request(`/api/assignments/${seg(id)}`, { method: 'PATCH', body }),
    addGroup: (assignmentId) => client.request(`/api/assignments/${seg(assignmentId)}/groups`, { method: 'POST', body: {} }),
    joinGroup: (assignmentId, body) => client.request(`/api/assignments/${seg(assignmentId)}/join`, { method: 'POST', body }),
    moveStudent: (assignmentId, uid, groupId) =>
      client.request(`/api/assignments/${seg(assignmentId)}/students/${seg(uid)}`, { method: 'PUT', body: { groupId } }),
    // PEER-59: lecturers release grades (backend/src/grades) and see an assignment's progress in counts.
    releaseGrades: (groupId) => client.request(`/api/groups/${seg(groupId)}/release-grades`, { method: 'POST', body: {} }),
    releaseAssignmentGrades: (id) => client.request(`/api/assignments/${seg(id)}/release-grades`, { method: 'POST', body: {} }),
    assignmentOverview: (id) => client.request(`/api/assignments/${seg(id)}/overview`),

    /**
     * Student: hand in one file or folder of the group's workspace. The server reads the live
     * documents (or the saved text of files that never used live editing), so save before
     * calling. Returns { report }; report.documentContent is what was handed in.
     */
    submitWork: (groupId, { type, id }) =>
      client.request(`/api/groups/${seg(groupId)}/submission`, { method: 'POST', body: { type, id } }),
    /** Lecturer: have the AI check done again, once. Returns the new { report }. */
    recheckWork: (groupId, reportId) => client.request(`/api/groups/${seg(groupId)}/recheck`, { method: 'POST', body: { reportId } }),

    // Sections of a document (PEER-32): backend/src/sections/routes.js.
    /** Start the list once (the old tabs, or one section). Returns { sections }. */
    initSections: (groupId, fileId) =>
      client.request(`/api/groups/${seg(groupId)}/files/${seg(fileId)}/sections/init`, { method: 'POST', body: {} }),
    /** Student: a new section, owned by them. Returns { section }. */
    createSection: (groupId, fileId, { title, parentId = null }) =>
      client.request(`/api/groups/${seg(groupId)}/files/${seg(fileId)}/sections`, { method: 'POST', body: { title, parentId } }),
    /** Student: { title?, status?, move?: { parentId, index }, ownerId?, editorIds? }. Returns { section }. */
    updateSection: (groupId, fileId, sectionId, body) =>
      client.request(`/api/groups/${seg(groupId)}/files/${seg(fileId)}/sections/${seg(sectionId)}`, { method: 'PATCH', body }),
    /** Student: delete a section with its sub-sections. Returns { deleted }. */
    deleteSection: (groupId, fileId, sectionId) =>
      client.request(`/api/groups/${seg(groupId)}/files/${seg(fileId)}/sections/${seg(sectionId)}`, { method: 'DELETE' }),

    // Comments between students (PEER-50): backend/src/comments/routes.js.
    /** { quote, sectionId, text, mentions } starts a thread, { parentId, text, mentions } answers one. Returns { id }. */
    addComment: (groupId, fileId, body) =>
      client.request(`/api/groups/${seg(groupId)}/files/${seg(fileId)}/comments`, { method: 'POST', body }),
    /** { text } (its author) or { resolved } (any member). */
    updateComment: (groupId, fileId, commentId, body) =>
      client.request(`/api/groups/${seg(groupId)}/files/${seg(fileId)}/comments/${seg(commentId)}`, { method: 'PATCH', body }),
    deleteComment: (groupId, fileId, commentId) =>
      client.request(`/api/groups/${seg(groupId)}/files/${seg(fileId)}/comments/${seg(commentId)}`, { method: 'DELETE' }),

    /** Lecturer: give one group a new deadline (step 4.6). deadline is an ISO string. */
    grantExtension: (groupId, { deadline, reason }) =>
      client.request(`/api/groups/${encodeURIComponent(groupId)}/extension`, { method: 'POST', body: { deadline, reason } }),

    /**
     * superAdmin: set someone else's role. They are signed out and must sign in again.
     * A collegeAdmin needs a collegeId; the reason goes to the audit log.
     */
    setUserRole: (uid, role, { collegeId, reason, successorId } = {}) =>
      client.request(`/api/admin/users/${encodeURIComponent(uid)}/role`, {
        method: 'POST',
        body: { role, ...(collegeId ? { collegeId } : {}), ...(reason ? { reason } : {}), ...(successorId ? { successorId } : {}) },
      }),

    // ── superAdmin: billing (backend/src/billing/routes.js). Each writes an audit log entry. ──
    // PEER-73: plans, semester subscriptions and their invoices.
    createPlan: (plan) => client.request('/api/billing/plans', { method: 'POST', body: plan }),
    updatePlan: (planId, plan) => client.request(`/api/billing/plans/${seg(planId)}`, { method: 'PUT', body: plan }),
    archivePlan: (planId, archived) => client.request(`/api/billing/plans/${seg(planId)}/archive`, { method: 'POST', body: { archived } }),
    /** Only a plan no subscription used; otherwise PLAN_IN_USE (archive it instead). */
    deletePlan: (planId) => client.request(`/api/billing/plans/${seg(planId)}`, { method: 'DELETE' }),
    /** { collegeId, planId, seats, startOn, endOn, reason? }: a pending subscription and its invoice. */
    createSubscription: (body) => client.request('/api/billing/subscriptions', { method: 'POST', body }),
    /** The next semester: { startOn, endOn, seats?, reason? }. */
    renewSubscription: (id, body) => client.request(`/api/billing/subscriptions/${seg(id)}/renew`, { method: 'POST', body }),
    topUpSubscription: (id, { words, pricePer1000, reason }) =>
      client.request(`/api/billing/subscriptions/${seg(id)}/top-up`, { method: 'POST', body: { words, ...(pricePer1000 != null ? { pricePer1000 } : {}), ...(reason ? { reason } : {}) } }),
    addSubscriptionSeats: (id, { seats, reason }) =>
      client.request(`/api/billing/subscriptions/${seg(id)}/seats`, { method: 'POST', body: { seats, ...(reason ? { reason } : {}) } }),
    suspendSubscription: (id, reason) => client.request(`/api/billing/subscriptions/${seg(id)}/suspend`, { method: 'POST', body: { reason } }),
    resumeSubscription: (id, reason) => client.request(`/api/billing/subscriptions/${seg(id)}/resume`, { method: 'POST', body: { reason } }),
    cancelSubscription: (id, reason) => client.request(`/api/billing/subscriptions/${seg(id)}/cancel`, { method: 'POST', body: { reason } }),
    /** Record the bank transfer that pays an invoice: { amountNu, paidOn, bankRef }. */
    payInvoice: (number, payment) => client.request(`/api/billing/invoices/${seg(number)}/pay`, { method: 'POST', body: payment }),
    voidInvoice: (number, reason) => client.request(`/api/billing/invoices/${seg(number)}/void`, { method: 'POST', body: { reason } }),
    savePaymentSettings: (settings) => client.request('/api/billing/settings', { method: 'PUT', body: settings }),
    addCollege: ({ name, type, emailDomain }) => client.request('/api/billing/colleges', { method: 'POST', body: { name, type, emailDomain } }),
    approveCollegeRequest: (uid) => client.request(`/api/billing/college-requests/${seg(uid)}/approve`, { method: 'POST', body: {} }),
    rejectCollegeRequest: (uid, reason) => client.request(`/api/billing/college-requests/${seg(uid)}/reject`, { method: 'POST', body: { reason } }),
    appointCollegeAdmin: (collegeId, { email, reason }) =>
      client.request(`/api/billing/colleges/${encodeURIComponent(collegeId)}/admins`, { method: 'POST', body: { email, reason } }),
    setUserSuspended: (uid, { suspended, reason }) =>
      client.request(`/api/billing/users/${encodeURIComponent(uid)}/suspension`, { method: 'POST', body: { suspended, reason } }),
    /** Change someone's name (PEER-35). */
    /** PEER-36: change an institution's name, type or domain; remove one that nothing depends on. */
    editCollege: (collegeId, { name, type, emailDomain, reason }) =>
      client.request(`/api/billing/colleges/${encodeURIComponent(collegeId)}`, { method: 'PATCH', body: { name, type, emailDomain, ...(reason ? { reason } : {}) } }),
    removeCollege: (collegeId, { reason }) =>
      client.request(`/api/billing/colleges/${encodeURIComponent(collegeId)}/remove`, { method: 'POST', body: { reason } }),
    /** PEER-45: turn off two-step sign-in for someone who lost their phone. */
    resetTwoStep: (uid, { reason }) => client.request(`/api/billing/users/${encodeURIComponent(uid)}/reset-two-step`, { method: 'POST', body: { reason } }),
    editUser: (uid, { name }) => client.request(`/api/billing/users/${encodeURIComponent(uid)}`, { method: 'PATCH', body: { name } }),
    /** Delete an account for good, with the reason for the audit log (PEER-35). */
    deleteUser: (uid, { reason, successorId }) =>
      client.request(`/api/billing/users/${encodeURIComponent(uid)}/delete`, { method: 'POST', body: { reason, ...(successorId ? { successorId } : {}) } }),

    /** PEER-52: pilot testing. PEER-73: deleting the billing records of the old model. */
    getPilots: () => client.request('/api/billing/pilots'),
    startPilot: (pilot) => client.request('/api/billing/pilots', { method: 'POST', body: pilot }),
    removePilot: (collegeId, { reason, everyone = false }) =>
      client.request(`/api/billing/pilots/${encodeURIComponent(collegeId)}/remove`, { method: 'POST', body: { reason, everyone } }),
    // PEER-74: AI costs. words > 0 gives words back to a pool, < 0 takes them away.
    adjustSubscriptionWords: (id, { words, reason }) => client.request(`/api/billing/subscriptions/${seg(id)}/adjust`, { method: 'POST', body: { words, reason } }),
    saveAiPricing: (pricing) => client.request('/api/billing/ai-pricing', { method: 'PUT', body: pricing }),
    setProviderBilled: (month, { pangramUsd, openaiUsd, note = '' }) =>
      client.request(`/api/billing/ai-spend/${seg(month)}/billed`, { method: 'PUT', body: { pangramUsd, openaiUsd, note } }),
    clearLegacyBilling: ({ reason }) => client.request('/api/billing/legacy/clear', { method: 'POST', body: { confirm: 'DELETE', reason } }),
    // PEER-54
    setFeedbackStatus: (id, status) => client.request(`/api/billing/feedback/${seg(id)}`, { method: 'PATCH', body: { status } }),
    sendTestEmail: () => client.request('/api/billing/test-email', { method: 'POST', body: {} }),

    // ── collegeAdmin: their own college (the server takes the college from the token) ──
    getCollegeOverview: () => client.request('/api/college/overview'),
    getCollegeLecturers: () => client.request('/api/college/lecturers'),
    /** PEER-52: a pilot's students. Invitations are sent again and withdrawn like a lecturer's. */
    getCollegeStudents: () => client.request('/api/college/students'),
    inviteStudent: ({ email, classId }) => client.request('/api/college/student-invites', { method: 'POST', body: { email, classId } }),
    /** PEER-54: [{ email, classId }] from a CSV file, at most 100. */
    inviteStudents: (students) => client.request('/api/college/student-invites/batch', { method: 'POST', body: { students } }),
    removeStudent: (uid) => client.request(`/api/college/students/${encodeURIComponent(uid)}`, { method: 'DELETE' }),
    inviteLecturer: (email) => client.request('/api/college/invites', { method: 'POST', body: { email } }),
    /** PEER-36: email an open invitation again; the classes and modules; this college's activity. */
    resendInvite: (email) => client.request(`/api/college/invites/${encodeURIComponent(email)}/resend`, { method: 'POST' }),
    getCollegeClasses: () => client.request('/api/college/classes'),
    /** PEER-51: both can be narrowed: days ("2026-11-05") for the activity, months ("2026-11") for usage. */
    getCollegeActivity: (range) => client.request(`/api/college/activity${rangeQuery(range)}`),
    withdrawInvite: (email) => client.request(`/api/college/invites/${encodeURIComponent(email)}`, { method: 'DELETE' }),
    removeLecturer: (uid, { successorId } = {}) =>
      client.request(`/api/college/lecturers/${encodeURIComponent(uid)}`, { method: 'DELETE', ...(successorId ? { body: { successorId } } : {}) }),
    /** PEER-41: classes and modules of someone no longer a lecturer here go to another lecturer. */
    handOverFormer: (uid, { successorId, reason }) =>
      client.request(`/api/college/former-lecturers/${encodeURIComponent(uid)}/hand-over`, { method: 'POST', body: { successorId, reason } }),
    editLecturer: (uid, { name }) => client.request(`/api/college/lecturers/${encodeURIComponent(uid)}`, { method: 'PATCH', body: { name } }),
    deleteLecturer: (uid, { reason, successorId }) =>
      client.request(`/api/college/lecturers/${encodeURIComponent(uid)}/delete`, { method: 'POST', body: { reason, ...(successorId ? { successorId } : {}) } }),
    getCollegeCourses: () => client.request('/api/college/courses'),
    getCollegeUsage: (range) => client.request(`/api/college/usage${rangeQuery(range)}`),

    /** superAdmin, behind licensing_enabled: { colleges } with each one's current licence. */
    listColleges: () => client.request('/api/admin/colleges'),
    createCollege: ({ name, slug }) => client.request('/api/admin/colleges', { method: 'POST', body: { name, slug } }),
    addLicence: (collegeId, licence) =>
      client.request(`/api/admin/colleges/${encodeURIComponent(collegeId)}/licences`, { method: 'POST', body: licence }),

    /** The only call without an Authorization header. */
    healthCheck: () => client.request('/api/health', { auth: false }),
  };
}
