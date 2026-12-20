import { useState } from 'react';
import { ConfirmDialog } from '../components/Dialog';
import { releaseGrades } from '../api';

/**
 * PEER-59: students see their grades only after the lecturer presses "Release grades".
 * The server (backend/src/grades) sets groups/{id}.gradesReleased and tells each student.
 */
export default function ReleaseGradesBar({ groupId, released, gradedCount, studentCount, darkMode, pushToast }) {
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const missing = Math.max(0, studentCount - gradedCount);

  const release = async () => {
    setBusy(true);
    try {
      await releaseGrades(groupId);
      pushToast?.('Grades released. The students were told.');
      setAsking(false);
    } catch (err) {
      pushToast?.(err?.message || 'Could not release the grades');
    } finally {
      setBusy(false);
    }
  };

  const box = {
    display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap',
    border: `1px solid ${darkMode ? '#2e2e2e' : '#e0e0e0'}`, borderRadius: 12, padding: '14px 18px', marginBottom: 20,
    background: darkMode ? 'rgba(28,28,28,0.6)' : 'rgba(255,255,255,0.8)',
  };
  const sub = { fontSize: 12, color: darkMode ? '#b5b5b5' : '#555', marginTop: 2 };

  if (released) {
    return (
      <div style={box} role="status" data-testid="grades-released">
        <div>
          <div style={{ fontSize: 13, fontWeight: 600 }}>Grades released</div>
          <div style={sub}>Students see their grade and your notes. A grade you change now shows to them straight away.</div>
        </div>
      </div>
    );
  }
  return (
    <div style={box} data-tour="grade-release">
      <div>
        <div style={{ fontSize: 13, fontWeight: 600 }}>Students can’t see these grades yet</div>
        <div style={sub}>
          {gradedCount} of {studentCount} graded. Release them when you’re ready, and every student sees theirs at the same time.
        </div>
      </div>
      <button type="button" onClick={() => setAsking(true)}
        style={{ padding: '8px 16px', borderRadius: 8, border: 'none', background: 'linear-gradient(135deg, #1D9E75 0%, #0F6E56 100%)', color: '#fff', fontSize: 13, fontWeight: 600, cursor: 'pointer' }}>
        Release grades
      </button>
      {asking && (
        <ConfirmDialog title="Release grades?" confirmLabel={busy ? 'Releasing…' : 'Release grades'} busy={busy} darkMode={darkMode}
          onConfirm={release} onClose={() => !busy && setAsking(false)}>
          <p style={{ margin: 0 }}>
            Every student in this group will see their grade and your notes, and gets a notification.
            {missing > 0 && ` ${missing} ${missing === 1 ? 'student has' : 'students have'} no saved grade yet; they will see “No grade yet” until you set one.`}
            {' '}You can’t hide them again.
          </p>
        </ConfirmDialog>
      )}
    </div>
  );
}
