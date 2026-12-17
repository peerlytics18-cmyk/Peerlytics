// A document's comments (PEER-50): read live from Firestore, written through the backend.
import { useEffect, useMemo, useState } from 'react';
import { addComment, deleteComment, updateComment } from '../api';
import { subscribeComments } from '../firebase/firestoreService';

export function useComments({ enabled, groupId, fileId }) {
  const [items, setItems] = useState([]);
  useEffect(() => {
    setItems([]);
    if (!enabled || !groupId || !fileId) return undefined;
    return subscribeComments(groupId, fileId, setItems);
  }, [enabled, groupId, fileId]);
  const actions = useMemo(
    () => ({
      add: (body) => addComment(groupId, fileId, body),
      update: (id, body) => updateComment(groupId, fileId, id, body),
      remove: (id) => deleteComment(groupId, fileId, id),
    }),
    [groupId, fileId]
  );
  return { items, actions };
}
