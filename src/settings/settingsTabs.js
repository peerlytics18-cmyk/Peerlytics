// PEER-45: the sections of Settings. Everyone gets the same ones; only students and lecturers
// can delete their own account (an admin's is deleted by another admin, docs/crud.md).
export const settingsTabs = (role) => [
  { id: 'profile', label: 'Profile' },
  { id: 'security', label: 'Security' },
  { id: 'notifications', label: 'Notifications' },
  { id: 'appearance', label: 'Appearance' },
  ...(role === 'student' || role === 'lecturer' ? [{ id: 'account', label: 'Delete account' }] : []),
];
