// Who else is in which section of the live document: { [sectionId]: [{ name, color }] }.
// Read from each section's awareness (cursor) states (useSectionDocs().awarenessOf); empty
// without live editing.
import { useEffect, useState } from 'react';
import { editorsIn } from './docStatus';

export function useLiveEditors(awarenessOf = []) {
  const [bySection, setBySection] = useState({});
  // A section opened again (its write access changed) has a new awareness and client id.
  const key = awarenessOf.map((a) => `${a.id}:${a.awareness.clientID}`).join(',');
  useEffect(() => {
    if (!awarenessOf.length) {
      setBySection({});
      return undefined;
    }
    const update = () =>
      setBySection(Object.fromEntries(awarenessOf.map(({ id, awareness }) => [id, editorsIn(awareness.getStates(), awareness.clientID)])));
    update();
    for (const { awareness } of awarenessOf) awareness.on('change', update);
    return () => {
      for (const { awareness } of awarenessOf) awareness.off('change', update);
    };
    // `key` stands for the list of sections and their awareness.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return bySection;
}
