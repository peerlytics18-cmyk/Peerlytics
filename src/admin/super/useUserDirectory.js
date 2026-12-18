// PEER-56: the Users screen's accounts, read in pages of 100 instead of every account live.
// Searching asks the server for names and emails that start with the text; choosing an
// institution loads all of its accounts. After a change the screen reloads that one account.
import { useCallback, useEffect, useRef, useState } from 'react';
import { countUsers, getAllLecturers, getUserById, getUsersOfCollege, getUsersPage, searchUsers } from '../../firebase/firestoreService';
import { directoryList, mergeUsers, withoutUser } from './userDirectory';

export function useUserDirectory({ search, collegeId }) {
  const [map, setMap] = useState(() => new Map());
  const [page, setPage] = useState({ last: null, done: false, loading: true });
  const [total, setTotal] = useState(null);
  const [lecturers, setLecturers] = useState([]);
  const [error, setError] = useState(null);
  const loadedColleges = useRef(new Set());

  const fail = (err) => setError(err);
  const loadMore = useCallback(async (after = null) => {
    setPage((p) => ({ ...p, loading: true }));
    try {
      const out = await getUsersPage({ after });
      setMap((m) => mergeUsers(m, out.users));
      setPage({ last: out.last, done: out.done, loading: false });
    } catch (err) {
      fail(err);
      setPage((p) => ({ ...p, loading: false }));
    }
  }, []);

  useEffect(() => {
    loadMore(null);
    countUsers().then(setTotal, () => setTotal(null));
    getAllLecturers().then(setLecturers, fail);
  }, [loadMore]);

  // Search on the server, a moment after typing stops.
  useEffect(() => {
    const q = String(search || '').trim();
    if (q.length < 2) return undefined;
    const t = setTimeout(() => { searchUsers(q).then((list) => setMap((m) => mergeUsers(m, list)), fail); }, 300);
    return () => clearTimeout(t);
  }, [search]);

  // One institution: all of its accounts, once.
  useEffect(() => {
    if (collegeId === 'all' || collegeId === 'none' || loadedColleges.current.has(collegeId)) return;
    loadedColleges.current.add(collegeId);
    getUsersOfCollege(collegeId).then((list) => setMap((m) => mergeUsers(m, list)), fail);
  }, [collegeId]);

  /** Read one account again after a change (null when it was deleted). */
  const refresh = useCallback(async (uid) => {
    const u = await getUserById(uid).catch(() => null);
    setMap((m) => (u ? mergeUsers(m, [u]) : withoutUser(m, uid)));
    if (u?.role === 'lecturer') setLecturers((l) => [...l.filter((x) => x.id !== uid), u]);
    else setLecturers((l) => l.filter((x) => x.id !== uid));
  }, []);

  return {
    list: directoryList(map, { collegeId }),
    loaded: map.size,
    total,
    lecturers,
    loading: page.loading && map.size === 0,
    loadingMore: page.loading && map.size > 0,
    canLoadMore: !page.done && collegeId === 'all',
    loadMore: () => loadMore(page.last),
    refresh,
    error,
  };
}
