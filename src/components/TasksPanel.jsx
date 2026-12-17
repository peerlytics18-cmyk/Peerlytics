// PEER-43: a group's tasks, in the workspace's Tasks tab. Members add tasks for each other until
// the deadline; only the person a task is given to ticks it (firestore.rules). The share of your
// own tasks done by the deadline is the Tasks part of the suggested grade. Lecturers see the list
// and what happened when, after hand-in.
import React, { useEffect, useMemo, useState } from 'react';
import { ConfirmDialog } from './Dialog';
import { addTask, deleteTask, editTask, setTaskDone, subscribeTasks } from '../firebase/firestoreService';
import { MAX_TASK_TITLE, cleanTaskTitle, sortTasks, taskCounts, taskEvents, taskTitleError } from '../utils/tasks';
import { formatDateTime } from '../utils/workspaceHelpers';
import { DEFAULT_RUBRIC } from '../courses/rubric';

const when = (v) => {
  const ms = v?.toMillis ? v.toMillis() : v?.seconds ? v.seconds * 1000 : Date.parse(v || '');
  return Number.isFinite(ms) && ms > 0 ? formatDateTime(new Date(ms).toISOString()) : '';
};

export default function TasksPanel({ groupId, workspace, members = [], currentUser, darkMode = false, readOnly = false, pushToast }) {
  const [tasks, setTasks] = useState([]);
  const [failed, setFailed] = useState(false);
  const [title, setTitle] = useState('');
  const [assignee, setAssignee] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(null);
  const [deleting, setDeleting] = useState(null); // the task being asked about
  const [editing, setEditing] = useState(null); // { id, title, assigneeId }

  useEffect(() => {
    if (!groupId) return undefined;
    setFailed(false);
    return subscribeTasks(groupId, setTasks, () => setFailed(true));
  }, [groupId]);

  // The people a task can go to: the workspace's members, by name.
  const people = useMemo(() => {
    const names = { ...(workspace?.memberNames || {}) };
    for (const m of members) if (m.uid && m.name) names[m.uid] ??= m.name;
    return (workspace?.memberIds || []).map((uid) => ({ uid, name: names[uid] || (uid === currentUser?.uid ? currentUser?.name : '') || 'Member' }));
  }, [workspace, members, currentUser]);
  const nameOf = (uid) => people.find((p) => p.uid === uid)?.name || '';

  useEffect(() => {
    if (!assignee && currentUser?.uid && people.some((p) => p.uid === currentUser.uid)) setAssignee(currentUser.uid);
  }, [assignee, people, currentUser?.uid]);

  const weight = workspace?.rubric?.tasks ?? DEFAULT_RUBRIC.tasks;
  const mine = taskCounts(tasks, currentUser?.uid);
  const sorted = sortTasks(tasks);

  const run = async (key, action, done) => {
    setBusy(key);
    setError('');
    try {
      await action();
      done?.();
    } catch (err) {
      setError(err?.code === 'permission-denied' ? 'That change is not allowed (the deadline may have passed).' : 'It could not be saved. Check your connection and try again.');
    } finally {
      setBusy(null);
    }
  };

  const add = (e) => {
    e.preventDefault();
    const problem = taskTitleError(title) || (assignee ? null : 'Choose who does it.');
    if (problem) { setError(problem); return; }
    run('add', () => addTask(groupId, { title: cleanTaskTitle(title), assigneeId: assignee, assigneeName: nameOf(assignee), user: currentUser }), () => {
      setTitle('');
      pushToast?.('Task added');
    });
  };

  const saveEdit = () => {
    const problem = taskTitleError(editing.title);
    if (problem) { setError(problem); return; }
    run(editing.id, () => editTask(groupId, editing.id, { title: cleanTaskTitle(editing.title), assigneeId: editing.assigneeId, assigneeName: nameOf(editing.assigneeId) }), () => setEditing(null));
  };

  const txt = darkMode ? '#ededed' : '#1a1a1a';
  const sub = darkMode ? '#9a9a9a' : '#667069';
  const border = darkMode ? '#2e2e2e' : '#e0e6e2';
  const panel = darkMode ? '#161616' : '#fafcfb';
  const field = { padding: '8px 10px', borderRadius: 6, border: `1px solid ${border}`, background: darkMode ? '#121212' : '#fff', color: txt, fontSize: 13 };
  const btn = { background: 'linear-gradient(135deg, #1D9E75 0%, #0F6E56 100%)', color: '#fff', border: 'none', borderRadius: 6, fontSize: 12, fontWeight: 600, padding: '8px 16px', cursor: 'pointer' };
  const link = { background: 'none', border: 'none', padding: 0, color: '#1D9E75', fontSize: 12, fontWeight: 600, cursor: 'pointer' };

  return (
    <div style={{ flex: 1, overflowY: 'auto', padding: 22, color: txt }}>
      <p style={{ margin: '0 0 14px', fontSize: 13, color: sub, lineHeight: 1.6 }}>
        Split the work into tasks and give each one to a member. Only that member can tick it. The share of your own tasks done by the
        deadline is the Tasks part of the suggested grade ({Math.round(weight * 100)}%); with no tasks, the grade is the writing alone.
        Your lecturer can change any grade.
      </p>

      {!readOnly && currentUser?.uid && (
        <p style={{ margin: '0 0 14px', fontSize: 13, fontWeight: 600 }}>
          Your tasks: {mine.done} of {mine.assigned} done
        </p>
      )}

      {!readOnly && (
        <form onSubmit={add} aria-label="Add a task" style={{ display: 'flex', gap: 8, flexWrap: 'wrap', padding: 14, border: `1px solid ${border}`, borderRadius: 10, background: panel, marginBottom: 18 }}>
          <label style={{ flex: '2 1 220px', fontSize: 12, fontWeight: 600 }}>
            Task
            <input value={title} maxLength={MAX_TASK_TITLE} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Write the introduction" style={{ ...field, display: 'block', width: '100%', marginTop: 4, boxSizing: 'border-box' }} />
          </label>
          <label style={{ flex: '1 1 160px', fontSize: 12, fontWeight: 600 }}>
            Who does it
            <select value={assignee} onChange={(e) => setAssignee(e.target.value)} style={{ ...field, display: 'block', width: '100%', marginTop: 4 }}>
              <option value="">Choose…</option>
              {people.map((p) => <option key={p.uid} value={p.uid}>{p.uid === currentUser?.uid ? `${p.name} (you)` : p.name}</option>)}
            </select>
          </label>
          <button type="submit" disabled={busy === 'add'} style={{ ...btn, alignSelf: 'flex-end' }}>{busy === 'add' ? 'Adding…' : 'Add task'}</button>
        </form>
      )}

      {error && <p role="alert" style={{ margin: '0 0 12px', fontSize: 13, color: '#c0392b' }}>{error}</p>}
      {failed && <p role="alert" style={{ margin: '0 0 12px', fontSize: 13, color: '#c0392b' }}>The tasks could not be loaded.</p>}

      {sorted.length === 0 ? (
        <p style={{ color: sub, fontSize: 13, textAlign: 'center', padding: '32px 0' }}>{readOnly ? 'This group made no tasks.' : 'No tasks yet. Add the first one above.'}</p>
      ) : (
        <ul aria-label="Tasks" style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid', gap: 6 }}>
          {sorted.map((task) => {
            const mineToTick = !readOnly && task.assigneeId === currentUser?.uid;
            const isEditing = editing?.id === task.id;
            return (
              <li key={task.id} style={{ padding: '10px 14px', border: `1px solid ${border}`, borderRadius: 8, background: panel, display: 'flex', gap: 12, alignItems: 'flex-start' }}>
                <input
                  type="checkbox"
                  checked={Boolean(task.done)}
                  disabled={!mineToTick || busy === task.id}
                  onChange={(e) => run(task.id, () => setTaskDone(groupId, task.id, currentUser.uid, e.target.checked))}
                  aria-label={`${task.title}: ${task.done ? 'done' : 'not done'}`}
                  title={mineToTick ? '' : 'Only the person this task is given to can tick it.'}
                  style={{ marginTop: 3, width: 16, height: 16, accentColor: '#1D9E75' }}
                />
                <div style={{ flex: 1, minWidth: 0 }}>
                  {isEditing ? (
                    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                      <input aria-label="Task" value={editing.title} maxLength={MAX_TASK_TITLE} onChange={(e) => setEditing({ ...editing, title: e.target.value })} style={{ ...field, flex: '2 1 200px' }} />
                      <select aria-label="Who does it" value={editing.assigneeId} onChange={(e) => setEditing({ ...editing, assigneeId: e.target.value })} style={{ ...field, flex: '1 1 140px' }}>
                        {people.map((p) => <option key={p.uid} value={p.uid}>{p.name}</option>)}
                      </select>
                      <button type="button" onClick={saveEdit} disabled={busy === task.id} style={btn}>Save</button>
                      <button type="button" onClick={() => setEditing(null)} style={link}>Cancel</button>
                    </div>
                  ) : (
                    <>
                      <div style={{ fontSize: 13, fontWeight: 600, textDecoration: task.done ? 'line-through' : 'none', color: task.done ? sub : txt, overflowWrap: 'anywhere' }}>{task.title}</div>
                      <div style={{ fontSize: 12, color: sub, marginTop: 2 }}>
                        {task.assigneeName || nameOf(task.assigneeId) || 'Member'}
                        {task.done && when(task.doneAt) ? ` · done ${when(task.doneAt)}` : ''}
                        {` · added by ${task.createdByName || 'a member'}${when(task.createdAt) ? ` ${when(task.createdAt)}` : ''}`}
                      </div>
                    </>
                  )}
                </div>
                {!readOnly && !task.done && !isEditing && (
                  <div style={{ display: 'flex', gap: 10 }}>
                    <button type="button" onClick={() => setEditing({ id: task.id, title: task.title, assigneeId: task.assigneeId })} style={link}>Edit</button>
                    {task.createdBy === currentUser?.uid && (
                      <button type="button" onClick={() => setDeleting(task)} style={{ ...link, color: '#c0392b' }}>Delete</button>
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {deleting && (
        <ConfirmDialog
          title="Delete this task?"
          confirmLabel="Delete"
          danger
          darkMode={darkMode}
          onClose={() => setDeleting(null)}
          onConfirm={() => { setDeleting(null); run(deleting.id, () => deleteTask(groupId, deleting.id)); }}
        >
          <p>“{deleting.title}” is removed for the whole group. This can’t be undone.</p>
        </ConfirmDialog>
      )}

      {readOnly && tasks.length > 0 && (
        <section aria-label="What happened" style={{ marginTop: 22 }}>
          <h3 style={{ margin: '0 0 8px', fontSize: 14, fontWeight: 700 }}>What happened</h3>
          <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid', gap: 4, fontSize: 12, color: sub }}>
            {taskEvents(tasks).map((e, i) => (
              <li key={`${e.kind}-${e.at}-${i}`}>
                {formatDateTime(new Date(e.at).toISOString())}: {e.kind === 'done' ? `${e.who} marked “${e.title}” done` : `${e.who} added “${e.title}” for ${e.for || 'a member'}`}
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
