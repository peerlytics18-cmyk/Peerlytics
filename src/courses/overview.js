// PEER-59: what a lecturer's assignment overview shows (GET /api/assignments/:id/overview).
// Only counts and yes/no per student, never what anyone wrote.

/** Totals for the top of the overview, and who hasn't started in groups not handed in yet. */
export function overviewSummary(overview) {
  const groups = Array.isArray(overview?.groups) ? overview.groups : [];
  let students = 0;
  let graded = 0;
  const notStarted = [];
  for (const g of groups) {
    for (const s of g.students || []) {
      students += 1;
      if (s.graded) graded += 1;
      if (!s.started && !g.handedIn) notStarted.push({ uid: s.uid, name: s.name, group: g.individual ? '' : g.name });
    }
  }
  return {
    groups: groups.length,
    students,
    handedIn: groups.filter((g) => g.handedIn).length,
    released: groups.filter((g) => g.released).length,
    // Handed in to this lecturer and not released yet: what "Release grades" would release.
    waitingRelease: groups.filter((g) => g.handedInToYou && !g.released).length,
    graded,
    notStarted: notStarted.sort((a, b) => a.name.localeCompare(b.name)),
  };
}

/** "1 h 05 min", "40 min", "0 min". */
export function minutesText(minutes) {
  const m = Math.max(0, Math.round(Number(minutes) || 0));
  if (m < 60) return `${m} min`;
  return `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')} min`;
}
