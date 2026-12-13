// The app's API client: every backend call goes through here with the user's Firebase ID token.
import { signOut } from 'firebase/auth';
import { getFirebaseAuth } from '../firebase/config';
import { createApiClient } from './client';
import { createApi } from './endpoints';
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
export const { acceptInvite, addLicence, createCollege, createWorkspace, getAiCheck, getMe, grantExtension, listColleges, payAiCheck, runAiCheck, setupAccount, recheckWork, requestCollege, setUserRole, submitWork, healthCheck } = api;

// Admin screens (src/admin): billing for super admins, the college for college admins.
export const billingApi = {
  approvePayment: api.approvePayment,
  rejectPayment: api.rejectPayment,
  grantSubscription: api.grantSubscription,
  extendSubscription: api.extendSubscription,
  revokeSubscription: api.revokeSubscription,
  createPlan: api.createPlan,
  updatePlan: api.updatePlan,
  savePaymentSettings: api.savePaymentSettings,
  addCollege: api.addCollege,
  approveCollegeRequest: api.approveCollegeRequest,
  rejectCollegeRequest: api.rejectCollegeRequest,
  appointCollegeAdmin: api.appointCollegeAdmin,
  setUserSuspended: api.setUserSuspended,
  setUserRole: api.setUserRole,
  editUser: api.editUser,
  deleteUser: api.deleteUser,
};
export const collegeApi = {
  getCollegeOverview: api.getCollegeOverview,
  getCollegeLecturers: api.getCollegeLecturers,
  inviteLecturer: api.inviteLecturer,
  withdrawInvite: api.withdrawInvite,
  removeLecturer: api.removeLecturer,
  assignSeat: api.assignSeat,
  removeSeat: api.removeSeat,
  getCollegeCourses: api.getCollegeCourses,
  getCollegeUsage: api.getCollegeUsage,
  submitPayment: api.submitPayment,
  editLecturer: api.editLecturer,
  deleteLecturer: api.deleteLecturer,
};

// Sections of a document (src/collab/useSections.js).
export const sectionApi = {
  initSections: api.initSections,
  createSection: api.createSection,
  updateSection: api.updateSection,
  deleteSection: api.deleteSection,
};

// Classes and modules (src/courses). The methods are listed in src/courses/courseApi.js.
export const courseApi = Object.fromEntries(COURSE_API_METHODS.map((name) => [name, api[name]]));
