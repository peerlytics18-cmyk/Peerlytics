// Shown in a document when AI checking is off (the ai_checks_available flag): writing and handing in
// still work, and the lecturer grades by hand.
import React from 'react';

export const AI_OFF_TITLE = 'AI checking is not available right now';

export function AiOffNotice({ darkMode }) {
  return (
    <div role="status" className={`mb-4 rounded-lg border border-amber-500/50 bg-amber-400/10 p-3 text-[13px] leading-relaxed ${darkMode ? 'text-amber-200' : 'text-amber-900'}`}>
      <strong>{AI_OFF_TITLE}.</strong> You can still write. Work that can be submitted can still be submitted, and the lecturer grades it by hand.
    </div>
  );
}
