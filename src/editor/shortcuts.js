// PEER-60: the keyboard shortcuts list (Ctrl + /). Keys are written as in the editor's keymap
// (src/editor/plugins.js buildKeymap); a test checks every one of them is really bound there.

export const SHORTCUT_GROUPS = Object.freeze([
  {
    title: 'Text',
    items: [
      ['Mod-b', 'Bold'],
      ['Mod-i', 'Italic'],
      ['Mod-u', 'Underline'],
      ['Mod-Shift-x', 'Strikethrough'],
      ['Mod-e', 'Code'],
      ['Mod-k', 'Link'],
    ],
  },
  {
    title: 'Paragraphs',
    items: [
      ['Mod-Alt-0', 'Normal text'],
      ['Mod-Alt-1', 'Heading 1'],
      ['Mod-Alt-2', 'Heading 2'],
      ['Mod-Alt-3', 'Heading 3'],
      ['Mod-Shift-8', 'Bulleted list'],
      ['Mod-Shift-7', 'Numbered list'],
      ['Mod-Shift-9', 'Checklist'],
      ['Mod-Shift-b', 'Quote'],
      ['Mod-Alt-c', 'Code block'],
      ['Mod-]', 'Indent more'],
      ['Mod-[', 'Indent less'],
    ],
  },
  {
    title: 'Editing',
    items: [
      ['Mod-z', 'Undo'],
      ['Mod-y', 'Redo'],
      ['Shift-Enter', 'Line break'],
      ['Mod-Shift-Enter', 'Start on a new page'],
      ['Mod-f', 'Find and replace'],
      ['/', 'Insert menu (at the start of a line or after a space)'],
      ['Mod-/', 'This list'],
    ],
  },
]);

/** Typing shortcuts: what you type at the start of a line (buildInputRules). */
export const TYPING_SHORTCUTS = Object.freeze([
  ['# ', 'Heading 1 (## and ### for 2 and 3)'],
  ['- ', 'Bulleted list'],
  ['1. ', 'Numbered list'],
  ['[] ', 'Checklist'],
  ['> ', 'Quote'],
  ['```', 'Code block'],
  ['---', 'Divider line'],
]);

/** Keys bound outside the keymap: WorkspaceEditor's handleKeyDown and the slash menu. */
export const OTHER_KEYS = Object.freeze(['Mod-k', 'Mod-f', 'Mod-/', '/']);

export const isMacPlatform = (platform = typeof navigator !== 'undefined' ? navigator.platform || navigator.userAgent : '') => /Mac|iPhone|iPad/i.test(platform);

/** ['Ctrl', 'Shift', 'B'] or ['⌘', 'Shift', 'B'] for one keymap key. */
export function keyParts(key, mac = false) {
  if (key === '/') return ['/'];
  return key.split('-').map((part, i, all) => {
    if (part === '' && i === all.length - 1) return '-';
    if (part === 'Mod') return mac ? '⌘' : 'Ctrl';
    if (part === 'Alt') return mac ? 'Option' : 'Alt';
    return part.length === 1 ? part.toUpperCase() : part;
  });
}
