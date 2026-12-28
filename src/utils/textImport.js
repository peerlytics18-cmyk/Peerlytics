export const MAX_TEXT_IMPORT_BYTES = 200_000;

export function textDocument(name, text) {
  const escaped = text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  return {
    name: name.replace(/\.txt$/i, '').trim() || 'Document',
    content: text,
    contentHtml: `<p>${escaped.replace(/\r\n?/g, '\n').replace(/\n\n/g, '</p><p>').replace(/\n/g, '<br>')}</p>`,
  };
}
