// Who else is in this live document, per tab: { [fragmentName]: [{ name, color }] }.
// Read from the collab provider's awareness (cursor) states; empty without live editing.
import { useEffect, useState } from 'react';
import { editorsByTab } from './docStatus';

export function useLiveEditors(collab) {
  const awareness = collab?.provider?.awareness || null;
  const [byTab, setByTab] = useState({});
  useEffect(() => {
    if (!awareness) {
      setByTab({});
      return undefined;
    }
    const update = () => setByTab(editorsByTab(awareness.getStates(), awareness.clientID));
    update();
    awareness.on('change', update);
    return () => awareness.off('change', update);
  }, [awareness]);
  return byTab;
}
