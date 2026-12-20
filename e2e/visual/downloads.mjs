// PEER-68: pick Word, PDF or Print from a document's Download menu. The first PDF in a browser
// shows the "Saving as PDF" card; this presses its "Open print window".
export async function pickDownload(scope, page, kind) {
  await scope.getByRole('button', { name: 'Download', exact: true }).click();
  const names = { word: /Word document/, pdf: /PDF document/, print: /^Print/ };
  await page.getByRole('menuitem', { name: names[kind] }).click();
  if (kind !== 'pdf') return;
  const open = page.getByRole('button', { name: 'Open print window' });
  if (await open.waitFor({ timeout: 1500 }).then(() => true, () => false)) await open.click();
}
