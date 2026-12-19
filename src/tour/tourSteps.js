// PEER-57: the short tour shown the first time someone signs in with a role (tour_enabled).
// Plain text only, one card at a time; it points at screens by the names in the menus.
// Seen tours are kept on the person's own profile (users/{uid}.toursSeen.<role>), so it does not
// come back on another computer; Settings can show it again.

export const TOUR_ROLES = ['student', 'lecturer', 'collegeAdmin', 'superAdmin'];

export const TOUR_STEPS = Object.freeze({
  student: [
    { title: 'Welcome to Peerlytics', body: 'You write group assignments here, together with your group. This tour shows where things are. It takes about a minute.' },
    { title: 'Join your class', body: 'Open Modules and type the code your lecturer gave you. A class code shows your modules and deadlines; an assignment code puts you in a group.' },
    { title: 'Write together', body: 'Open your group’s workspace from Workspaces or from the assignment. Your writing saves as you type, and everyone in the group can see the changes.' },
    { title: 'What is recorded', body: 'Peerlytics counts your writing time, your edits and your pastes. It never records the keys you press. Your lecturer sees this after you hand in. AI detection is a signal, not proof.' },
    { title: 'Hand in and see your grade', body: 'Hand in from the workspace before the deadline. Your report, your grade and your lecturer’s comments are under AI Report, and My progress shows your own numbers across all modules.' },
  ],
  lecturer: [
    { title: 'Welcome to Peerlytics', body: 'Your students write their group work here, and you grade it. This tour shows where things are. It takes about a minute.' },
    { title: 'Classes and modules', body: 'In Modules, make a class and its modules, then set assignments. Each assignment gets its groups and one code that you give to students.' },
    { title: 'After they hand in', body: 'You see a group’s work only after they hand it in. Then open Submitted Work, read the text and leave comments on the parts you choose.' },
    { title: 'Grading', body: 'The suggested grade comes from time, edits, writing and tasks, with penalties only for the student responsible. AI detection is a signal, not proof. Your grade is final; give a reason when you change it.' },
    { title: 'Getting grades out', body: 'A module’s Grades tab downloads every grade as a CSV file for your college’s system.' },
  ],
  collegeAdmin: [
    { title: 'Welcome to Peerlytics', body: 'You look after your institution: its lecturers, its classes and its plan. This tour shows where things are.' },
    { title: 'Lecturers', body: 'Invite lecturers by email under Lecturers. Students join with the codes their lecturers give them.' },
    { title: 'Plan and seats', body: 'Plan shows what your institution has paid for. Give a seat to each lecturer who sets work.' },
    { title: 'What happened', body: 'Usage and the Activity log show what was done and by whom. You can filter them and download them as CSV.' },
  ],
  superAdmin: [
    { title: 'Welcome to Peerlytics', body: 'You run Peerlytics for every institution. This tour shows where things are.' },
    { title: 'Waiting for you', body: 'New institutions wait under Institutions, and payments under Verify payments, until you check them.' },
    { title: 'People and institutions', body: 'Users finds any account. You can change roles and edit or remove institutions; every change is written to the Audit log.' },
    { title: 'Pilots and feedback', body: 'Start a pilot under Pilot testing, and read what people send under Feedback.' },
  ],
});

/** The steps for a role, or [] for none. */
export const tourFor = (role) => (TOUR_ROLES.includes(role) ? TOUR_STEPS[role] : []);

/** Whether to show the tour: the flag is on, the role has one, and this person hasn't seen it. */
export function shouldShowTour({ enabled, role, profile }) {
  if (!enabled || !tourFor(role).length || !profile) return false;
  return profile.toursSeen?.[role] !== true;
}
