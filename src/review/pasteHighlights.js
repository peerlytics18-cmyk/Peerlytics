const normalize = (value) => String(value || '').replace(/\s+/g, ' ').trim().toLowerCase();

// Highlight only an exact, unique recorded excerpt in the submitted paragraphs.
export function highlightRecordedPastes(root, events = []) {
  const blocks = [...root.querySelectorAll('p, h1, h2, h3, h4, h5, h6, pre')].map((el) => {
    const nodes = [];
    const walker = root.ownerDocument.createTreeWalker(el, 4);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) nodes.push(n);
    const raw = nodes.map((n) => n.data).join('');
    let text = '';
    const offsets = [];
    for (let i = 0; i < raw.length; i++) {
      const ch = raw[i];
      if (/\s/.test(ch)) {
        if (text.endsWith(' ')) continue;
        text += ' ';
      } else text += ch.toLowerCase();
      offsets.push(i);
    }
    return { nodes, text, offsets, ranges: [] };
  });
  events.forEach((event) => {
    const needle = normalize(event.contentSnippet);
    if (needle.length < 13) return;
    const matches = [];
    blocks.forEach((block) => {
      let from = 0;
      for (;;) {
        const index = block.text.indexOf(needle, from);
        if (index < 0) break;
        matches.push({ block, index });
        from = index + needle.length;
      }
    });
    if (matches.length !== 1) return;
    const { block, index } = matches[0];
    block.ranges.push({ start: block.offsets[index], end: block.offsets[index + needle.length - 1] + 1, event });
  });
  blocks.forEach(({ nodes, ranges }) => {
    let offset = 0;
    nodes.forEach((node) => {
      const start = offset;
      const end = start + node.data.length;
      offset = end;
      const pieces = ranges.map((r) => ({ ...r, start: Math.max(start, r.start) - start, end: Math.min(end, r.end) - start }))
        .filter((r) => r.end > r.start).sort((a, b) => b.start - a.start);
      let boundary = node.data.length;
      pieces.forEach((r) => {
        if (r.end > boundary) return;
        node.splitText(r.end);
        const part = node.splitText(r.start);
        const mark = root.ownerDocument.createElement('mark');
        mark.className = 'pl-paste-mark';
        mark.title = `Recorded paste · ${r.event.userName || 'Writer not recorded'}`;
        part.parentNode.replaceChild(mark, part);
        mark.appendChild(part);
        boundary = r.start;
      });
    });
  });
}
