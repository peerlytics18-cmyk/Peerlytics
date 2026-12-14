// PEER-43: the workspace page lists a person's own workspaces first, then each assignment's
// groups together under its module and title, in group order (Group 2 before Group 10).
// Before, they were one list in load order, so a lecturer saw "Group 12, Group 7, ...".

const byName = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

/** groups -> [{ key, title, subtitle, assignment, items }] */
export function workspaceSections(groups = []) {
  const own = [];
  const byAssignment = new Map();
  for (const g of groups) {
    if (!g?.assignmentId) { own.push(g); continue; }
    if (!byAssignment.has(g.assignmentId)) byAssignment.set(g.assignmentId, []);
    byAssignment.get(g.assignmentId).push(g);
  }
  const sections = [];
  if (own.length) {
    own.sort((a, b) => byName.compare(a.name || '', b.name || ''));
    sections.push({ key: 'own', title: 'Your workspaces', subtitle: '', assignment: false, items: own });
  }
  const assignments = [...byAssignment.entries()].map(([id, items]) => {
    const first = items[0];
    items.sort((a, b) => (a.groupNumber ?? Infinity) - (b.groupNumber ?? Infinity) || byName.compare(a.name || '', b.name || ''));
    const title = [first.courseCode, first.assignmentTitle].filter(Boolean).join(' · ') || 'Assignment';
    return { key: `a:${id}`, title, subtitle: first.className || '', assignment: true, items };
  });
  assignments.sort((a, b) => byName.compare(a.title, b.title));
  return [...sections, ...assignments];
}
