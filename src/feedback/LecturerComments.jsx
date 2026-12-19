// PEER-57: on a student's report, the comments their lecturer left on the handed-in text (step 4.6,
// groups/{g}/feedback), so they are read with the grade and not only inside the document.
// firestore.rules let the group read them; a click opens the document where they are highlighted.
import React, { useEffect, useState } from 'react';
import { subscribeGroupInlineFeedback } from '../firebase/firestoreService';
import { formatDateTime } from '../utils/workspaceHelpers';
import { toMillis } from '../utils/billing.js';
import { commentsByNewest, shortQuote } from './feedback.js';

export default function LecturerComments({ groupId, darkMode, onOpen }) {
  const [items, setItems] = useState(null);
  useEffect(() => {
    if (!groupId) return undefined;
    setItems(null);
    return subscribeGroupInlineFeedback(groupId, setItems);
  }, [groupId]);
  if (!items?.length) return null;
  const sub = darkMode ? '#9a9a9a' : '#5f6b66';
  return (
    <section
      aria-labelledby="lc-title"
      style={{ border: `1px solid ${darkMode ? '#333' : '#dfe5e2'}`, borderRadius: 12, padding: '16px 20px', marginBottom: 20, background: darkMode ? '#1a1a1a' : '#fff' }}
    >
      <h2 id="lc-title" style={{ margin: '0 0 4px', fontSize: 16, fontWeight: 700 }}>Your lecturer’s comments on your writing</h2>
      <p style={{ margin: '0 0 12px', fontSize: 12, color: sub }}>They are also highlighted in the document.</p>
      <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid', gap: 12 }}>
        {commentsByNewest(items).map((c) => {
          const when = toMillis(c.createdAt);
          return (
            <li key={c.id} style={{ borderLeft: '3px solid #1D9E75', paddingLeft: 12 }}>
              <blockquote style={{ margin: '0 0 4px', fontSize: 13, fontStyle: 'italic', color: sub }}>“{shortQuote(c.quote?.exact)}”</blockquote>
              <p style={{ margin: '0 0 4px', fontSize: 14, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{c.comment}</p>
              <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 10, fontSize: 12, color: sub }}>
                <span>{c.lecturerName || 'Lecturer'}{when ? ` · ${formatDateTime(when)}` : ''}</span>
                {onOpen && c.fileId && (
                  <button type="button" className="pe-text-btn" style={{ fontSize: 12, color: '#1D9E75', fontWeight: 600, textDecoration: 'underline' }} onClick={() => onOpen(c.fileId)}>
                    Show in the document
                  </button>
                )}
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
