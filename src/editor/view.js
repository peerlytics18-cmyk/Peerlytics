// Building an editor: its starting state and the custom node views.
import { EditorState } from 'prosemirror-state';
import { schema } from './schema.js';
import { htmlToDoc } from './html.js';
import { buildPlugins } from './plugins.js';
import { toggleTaskItem } from './commands.js';

/**
 * The first state of an editor.
 *   html: the saved text (ignored under live editing: the Yjs fragment is the content)
 *   live: { fragment, awareness } or null
 */
export function createEditorState({ html = '', live = null, placeholder = '', slashKeys, onOpenRef, dom } = {}) {
  const doc = live ? schema.topNodeType.createAndFill() : htmlToDoc(html || '<p></p>', { dom });
  return EditorState.create({ schema, doc, plugins: buildPlugins(schema, { live, placeholder, slashKeys, onOpenRef }) });
}

/** A checklist item with a real checkbox the writer can tick. */
class TaskItemView {
  constructor(node, view, getPos) {
    this.node = node;
    this.dom = document.createElement('li');
    this.dom.setAttribute('data-type', 'taskItem');
    const label = document.createElement('label');
    label.contentEditable = 'false';
    this.checkbox = document.createElement('input');
    this.checkbox.type = 'checkbox';
    this.checkbox.setAttribute('aria-label', 'Done');
    this.checkbox.addEventListener('mousedown', (e) => e.preventDefault());
    this.checkbox.addEventListener('change', () => {
      if (!view.editable) {
        this.checkbox.checked = this.node.attrs.checked;
        return;
      }
      toggleTaskItem(getPos())(view.state, view.dispatch);
    });
    label.appendChild(this.checkbox);
    this.contentDOM = document.createElement('div');
    this.dom.append(label, this.contentDOM);
    this.sync(node, view);
  }

  sync(node, view) {
    this.node = node;
    this.dom.setAttribute('data-checked', node.attrs.checked ? 'true' : 'false');
    this.checkbox.checked = node.attrs.checked;
    if (view) this.checkbox.disabled = !view.editable;
  }

  update(node) {
    if (node.type !== this.node.type) return false;
    this.sync(node);
    return true;
  }

  stopEvent(event) {
    return event.target === this.checkbox;
  }

  ignoreMutation(mutation) {
    return !this.contentDOM.contains(mutation.target);
  }
}

export const nodeViews = {
  taskItem: (node, view, getPos) => new TaskItemView(node, view, getPos),
};
