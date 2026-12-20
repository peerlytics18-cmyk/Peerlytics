// The app's API client: every backend call goes through here with the user's Firebase ID token.
import { signOut } from 'firebase/auth';
import { getFirebaseAuth } from '../firebase/config';
import { createApiClient } from './client';
import { BILLING_API_METHODS, COLLEGE_API_METHODS, createApi } from './endpoints';
import { COURSE_API_METHODS } from '../courses/courseApi';

export { ApiError } from './client';

const client = createApiClient({
  baseUrl: import.meta.env.VITE_API_URL || '',
  fetchImpl: (...args) => fetch(...args),
  getUser: () => getFirebaseAuth()?.currentUser ?? null,
  onRevoked: async () => {
    const auth = getFirebaseAuth();
    if (auth) await signOut(auth);
  },
});

export const { authHeaders, request } = client;
const api = createApi(client);
export const { acceptInvite, requestResetEmail, requestVerifyEmail, addComment, addLicence, changeMyName, sendTestNotification, createCollege, createWorkspace, deleteComment, deleteOwnAccount, getAiCheck, getMe, grantExtension, listColleges, payAiCheck, runAiCheck, setupAccount, recheckWork, requestCollege, findPerson, sendFeedback, sendFeedbackNotice, sendInviteNotice, releaseGrades, exportMyData, signOutEverywhere, setUserRole, submitWork, updateComment, healthCheck } = api;

// Admin screens (src/admin): billing for super admins, the college for college admins.
// The method names live in endpoints.js, where a test checks every admin screen's calls against them.
const pick = (names) => Object.fromEntries(names.map((name) => [name, api[name]]));
export const billingApi = pick(BILLING_API_METHODS);
export const collegeApi = pick(COLLEGE_API_METHODS);

// Sections of a document (src/collab/useSections.js).
export const sectionApi = {
  initSections: api.initSections,
  createSection: api.createSection,
  updateSection: api.updateSection,
  deleteSection: api.deleteSection,
};

// Classes and modules (src/courses). The methods are listed in src/courses/courseApi.js.
export const courseApi = Object.fromEntries(COURSE_API_METHODS.map((name) => [name, api[name]]));
