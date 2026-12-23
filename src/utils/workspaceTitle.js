/** Assignment workspaces are identified by their class, module and topic. */
export function workspaceTitle(workspace) {
  if (!workspace) return 'Workspace';
  if (!workspace.assignmentId) return workspace.name || 'Workspace';
  return [workspace.className, workspace.courseCode, workspace.assignmentTitle].filter(Boolean).join(' · ') || workspace.name || 'Workspace';
}
