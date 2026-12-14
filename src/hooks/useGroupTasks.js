// PEER-43: a group's tasks, live, for the Tasks part of the suggested grade. Off (empty) until
// `enabled`, for example before a lecturer may read the workspace.
import { useEffect, useState } from 'react';
import { subscribeTasks } from '../firebase/firestoreService';

export function useGroupTasks(groupId, enabled = true) {
  const [tasks, setTasks] = useState([]);
  useEffect(() => {
    setTasks([]);
    if (!groupId || !enabled) return undefined;
    return subscribeTasks(groupId, setTasks, () => setTasks([]));
  }, [groupId, enabled]);
  return tasks;
}
