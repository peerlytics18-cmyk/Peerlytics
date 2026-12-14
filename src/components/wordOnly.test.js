// New files are Word-style documents only, and a document can be downloaded as .docx
// when the docx_export_enabled flag is on. Old spreadsheets and presentations still open.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const read = (name) => readFileSync(new URL(name, import.meta.url), 'utf8');
const drive = read('./WorkspaceDrive.jsx');
const panel = read('./WorkspacePanel.jsx');

test('New file asks only for a name and always makes a document', () => {
  assert.doesNotMatch(drive, /label: 'Spreadsheet'|label: 'Presentation'/);
  assert.match(drive, /type: 'document', \/\/ new files are always documents/);
  assert.doesNotMatch(drive, /setCreateFile\(\{ type: '(spreadsheet|presentation)' \}\)/);
});

test('the workspace has no + PPT or + Excel buttons', () => {
  assert.doesNotMatch(panel, /createFile\('(presentation|spreadsheet)'\)/);
  assert.doesNotMatch(panel, />\s*\+ (PPT|Excel)\s*</);
});

test('spreadsheets and presentations made before still open', () => {
  assert.match(panel, /openFile\.type === 'spreadsheet' \?/);
  assert.match(panel, /openFile\.type === 'presentation' \?/);
});

test('Download Word shows only for documents with the flag on, and loads the converter lazily', () => {
  assert.match(panel, /useFlag\('docx_export_enabled'\)/);
  // The preview has its own Word button, so the action bar's hides while it is open.
  assert.match(panel, /\{isDoc && docxExportEnabled && docView !== 'preview' && \(/);
  assert.match(panel, /await import\('\.\.\/utils\/docxExport'\)/);
  assert.doesNotMatch(panel, /^import .*docxExport/m, 'not in the main bundle');
});
