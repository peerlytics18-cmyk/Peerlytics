// The Peerlytics document editor (PEER-31): plain ProseMirror, no TipTap. Props and the ref
// handle are the same as before, so WorkspacePanel's saving, tracking, versions and
// submission code are unchanged. The engine is in src/editor/ (docs/editor.md).
import React, { forwardRef, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import { EditorView } from 'prosemirror-view';
import { schema } from '../editor/schema';
import { createEditorState, nodeViews } from '../editor/view';
import { docToText, fragmentToHtml, htmlToDoc, isDocEmpty } from '../editor/html';
import { applyFlags, insertImage, linkRange, selectedImage, setImage, setLink } from '../editor/commands';
import { setCommentsTr, setFeedbackTr } from '../editor/plugins';
import { compressImage, imageFitError } from '../editor/images';
import { TOOL } from '../editor/find';
import EditorToolbar, { CaptionForm, LinkForm } from '../editor/EditorToolbar';
import { citeAt, citeOrder, putInside, refreshCites, refsKey, removeInside, restyleCites } from '../editor/refs';
import { CiteDialog, EquationDialog, NoteDialog } from '../editor/RefDialogs';
import { MAX_NOTES, NOTE_MARK, citeHref, newRefId } from '../utils/citations';
import FindBar from '../editor/FindBar';
import ShortcutsDialog from '../editor/ShortcutsDialog';
import Outline from '../editor/Outline';
import FloatingFormat from '../editor/FloatingFormat';
import SlashMenu from '../editor/SlashMenu';
import { HeaderFooter, pageVars } from '../editor/PageFrame';
import PageSetupDialog from '../editor/PageSetupDialog';
import { CM_PX, normalizePageSetup, pageLines, pageSize } from '../utils/pageSetup';
import { COLLAB_FIELD, isRemoteTransaction } from '../collab/collab';
import SyncBadge from '../collab/SyncBadge';
import FeedbackPanel from '../feedback/FeedbackPanel';
import { createAnchor, resolveAnchor, textIndex } from '../feedback/anchors';
import CommentsPanel from '../comments/CommentsPanel';
import VersionsPanel from '../versions/VersionsPanel';
import { AUTO_EVERY_MS, imageIds, unpackHtml } from '../versions/snapshots';
import { restoreDoc } from '../versions/restore';
import { sanitizeHtml } from '../utils/sanitizeHtml';
import '../editor/editor.css';
import './workspace-editor.css';

const SAVE_DEBOUNCE_MS = 600;
// Transactions that load or mark text without anyone typing.
const SILENT = 'peer:silent';
const SEED = 'peer:seed';

const WorkspaceEditor = forwardRef(function WorkspaceEditor(
  {
    storageKey,
    initialHtml = '',
    readOnly = false,
    placeholder = 'Start typing your document…  Type / to insert a heading, list, table or picture.',
    flaggedContent = [],
    onChange,
    onPasteLarge,
    onTypingStart,
    onTypingStop,
    onPageChange,
    // Live editing (src/collab/useCollab): the Yjs document is the content, not initialHtml.
    collab = null,
    // The Yjs fragment on screen (a section's live document uses the default one).
    tabField = COLLAB_FIELD,
    // Sections (src/collab/useSectionDocs, PEER-32): () => the whole document, every section
    // with its title ({ html, text, tabs }), or null while some section is still loading.
    // Then saving and submitting cover every section, not only the one on screen.
    exportAll = null,
    // Inline feedback on a submitted document (step 4.6):
    // { items, canComment, currentUid, onAdd(quote, comment), onDelete(id) }
    feedback = null,
    // The full-screen document view (WorkspacePanel) puts its tabs and status strip under the
    // toolbar, and shows its own status instead of the footer.
    belowToolbar = null,
    tourActive = false,
    documentLayout = false,
    fileActions = [],
    sectionsPanel = null,
    hideFooter = false,
    // Paper, margins, header and footer (PEER-47); without onPageSetup they can't be changed.
    pageSetup = null,
    onPageSetup = null,
    coverDefaults = null,
    // { sources, notes } of the document (PEER-49) and onSaveRef('sources' | 'notes', id, value | null).
    refs = null,
    onSaveRef = null,
    // Beside the text (PEER-50): side = 'comments' | 'versions' | null.
    // comments: { items, actions, members, uid, canWrite, sectionId, sections, activeId, onActive(id, sectionId) }
    // versions: { groupId, fileId, sectionId, sectionTitle, uid, save(kind, { html, text }, name), images(ids) }
    side = null,
    onSide = null,
    comments = null,
    versions = null,
    darkMode = false,
  },
  ref
) {
  const mountRef = useRef(null);
  const canvasRef = useRef(null);
  const pageRef = useRef(null);
  const fileInputRef = useRef(null);
  const viewRef = useRef(null);
  const slashKeys = useRef(null);
  const onOpenRef = useRef(null);
  const saveTimer = useRef(null);
  const lastLenRef = useRef(0);
  const pendingPasteRef = useRef(null);
  const flagsAppliedRef = useRef(false);
  const loadedKeyRef = useRef(null);
  const touchedRef = useRef(false); // this person changed the text since it was opened
  const versionAtRef = useRef(0);
  const [editorState, setEditorState] = useState(null);
  const [linkOpen, setLinkOpen] = useState(false);
  const [notice, setNotice] = useState('');
  const [pages, setPages] = useState({ lines: [], breaks: [], pages: 1 });
  const [setupOpen, setSetupOpen] = useState(false);
  const [captionOpen, setCaptionOpen] = useState(false);
  const [findOpen, setFindOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [refOpen, setRefOpen] = useState(null); // { kind, range } of the citation, footnote or equation box
  const [outlineOpen, setOutlineOpen] = useState(false);
  const [sectionsOpen, setSectionsOpen] = useState(() => typeof window !== 'undefined' && window.innerWidth >= 1050);
  const setup = useMemo(() => normalizePageSetup(pageSetup), [pageSetup]);
  const pageCount = pages.pages;
  const [currentPage, setCurrentPage] = useState(1);

  // The props the long-lived view callbacks read, always current.
  const live = useRef({});
  live.current = { readOnly, collab, exportAll, onChange, onPasteLarge, onTypingStart, onTypingStop, onPageChange, storageKey, currentPage, setup, comments, versions };

  const canEdit = () => !live.current.readOnly && (!live.current.collab || live.current.collab.synced);

  // With sections, "the document" is every section with its title (null until all are
  // loaded, so a half-loaded document is never saved); otherwise the editor's content.
  const contentOf = useCallback((state) => {
    const { collab: c, exportAll: all } = live.current;
    if (c && all) return all();
    return { html: fragmentToHtml(state.doc), text: docToText(state.doc) };
  }, []);

  // Keep the text as a version. Automatic ones never interrupt the writer, also when they fail.
  const keepVersion = useCallback((kind, doc, name) => {
    const v = live.current.versions;
    if (!v) return Promise.resolve();
    const saved = v.save(kind, { html: fragmentToHtml(doc), text: docToText(doc) }, name);
    if (kind !== 'auto') return saved;
    versionAtRef.current = Date.now();
    return saved.catch(() => {});
  }, []);

  const measurePages = useCallback(() => {
    const dom = viewRef.current?.dom;
    if (!dom) return;
    const { margins, ...paper } = live.current.setup;
    const top = parseFloat(getComputedStyle(dom).paddingTop) || 0;
    const height = (pageSize(paper).h - margins.top - margins.bottom) * CM_PX;
    const breaks = [...dom.children].filter((el) => el.dataset.pageBreak === 'true').map((el) => el.offsetTop - top);
    const found = pageLines(dom.scrollHeight - 2 * top, breaks, height);
    const total = found.pages;
    setPages({ lines: found.lines.map((y) => y + top), breaks: breaks.filter((b) => b > 0).map((y) => y + top), pages: total });
    live.current.onPageChange?.(live.current.currentPage, total);
  }, []);

  useEffect(() => { measurePages(); }, [setup, measurePages]);

  const persistLocal = useCallback((html, text) => {
    const key = live.current.storageKey;
    if (!key) return;
    try {
      localStorage.setItem(key, JSON.stringify({ html, text, savedAt: Date.now() }));
    } catch {
      /* quota or private mode */
    }
  }, []);

  // ---- Create the view once per mount (the parent remounts for another file or tab) ----
  useEffect(() => {
    const c = live.current.collab;
    const liveOpts = c ? { fragment: c.ydoc.getXmlFragment(tabField), awareness: c.provider?.awareness } : null;
    if (c?.provider?.awareness && c.user) {
      c.provider.awareness.setLocalStateField('user', c.user);
    }

    const state = createEditorState({ html: c ? '' : initialHtml, live: liveOpts, placeholder: readOnly ? '' : placeholder, slashKeys, onOpenRef });
    const view = new EditorView(mountRef.current, {
      state,
      nodeViews,
      editable: canEdit,
      attributes: { class: 'ProseMirror pe-doc', spellcheck: 'true', 'aria-label': 'Document', role: 'textbox', 'aria-multiline': 'true' },
      handlePaste: (_v, event) => {
        try {
          const pasted = event.clipboardData?.getData('text/plain') || '';
          if (pasted.trim()) pendingPasteRef.current = pasted;
        } catch {
          /* ignore */
        }
        return false; // ProseMirror does the actual paste
      },
      handleKeyDown: (_v, event) => {
        if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k' && canEdit()) {
          event.preventDefault();
          setLinkOpen(true);
          return true;
        }
        // PEER-60: the shortcuts list, also in a read-only document.
        if ((event.ctrlKey || event.metaKey) && event.key === '/') {
          event.preventDefault();
          setShortcutsOpen(true);
          return true;
        }
        if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'f' && canEdit()) {
          event.preventDefault();
          setFindOpen(true);
          return true;
        }
        return false;
      },
      handleDOMEvents: {
        click: (_v, event) => {
          const id = event.target.closest?.('[data-comment-id]')?.dataset.commentId;
          if (id) live.current.comments?.onActive(id);
          return false;
        },
      },
      // ProseMirror calls this with the view as `this`. Live editing dispatches while the view
      // is still being built, before the `view` constant below exists.
      dispatchTransaction(tr) {
        const self = this;
        // y-prosemirror can still deliver a queued update after a tab switch destroyed this view.
        if (self.isDestroyed) return;
        const before = self.state.doc;
        const next = self.state.apply(tr);
        self.updateState(next);
        setEditorState(next);
        if (!tr.docChanged || tr.getMeta(SILENT)) return;
        const p = live.current;
        const content = contentOf(next);
        // Pastes and typing are measured on the text on screen only: other sections change
        // without passing through this editor.
        const ownLength = docToText(next.doc).length;
        // Another member's change (or the one-time seed) arriving through Yjs: keep the view
        // in step, but don't count it as this student's edit, paste or writing time.
        if (p.collab && (tr.getMeta(SEED) || isRemoteTransaction(tr))) {
          lastLenRef.current = ownLength;
          if (content) p.onChange?.({ ...content, remote: true });
          measurePages();
          return;
        }
        // How it was before this person's first change, so also that can be put back.
        if (!touchedRef.current) {
          touchedRef.current = true;
          keepVersion('auto', before);
        }
        // While other sections load, a paste is still recorded with the text on screen.
        const { html, text } = content || { html: fragmentToHtml(next.doc), text: docToText(next.doc) };
        const delta = ownLength - lastLenRef.current;
        const pastedText = pendingPasteRef.current;
        pendingPasteRef.current = null;
        // Replacing and other tools can add text at once without anything being pasted.
        const tool = tr.getMeta(TOOL);
        if (pastedText && p.onPasteLarge) p.onPasteLarge({ html, text, delta, pastedText });
        else if (delta >= 25 && !tool && p.onPasteLarge) p.onPasteLarge({ html, text, delta });
        lastLenRef.current = ownLength;
        if (content) p.onChange?.({ html, text });
        p.onTypingStart?.();
        measurePages();
        if (saveTimer.current) clearTimeout(saveTimer.current);
        saveTimer.current = setTimeout(() => {
          if (content) persistLocal(html, text);
          if (Date.now() - versionAtRef.current >= AUTO_EVERY_MS) keepVersion('auto', next.doc);
          live.current.onTypingStop?.();
        }, SAVE_DEBOUNCE_MS);
      },
    });
    viewRef.current = view;
    setEditorState(view.state);
    lastLenRef.current = docToText(view.state.doc).length;
    loadedKeyRef.current = c ? null : storageKey;
    measurePages();
    const onResize = () => measurePages();
    window.addEventListener('resize', onResize);
    return () => {
      window.removeEventListener('resize', onResize);
      if (saveTimer.current) clearTimeout(saveTimer.current);
      if (touchedRef.current) keepVersion('auto', view.state.doc);
      // Leaving this section: the others stop showing this person in it (useLiveEditors).
      if (c?.provider?.awareness && c.user) c.provider.awareness.setLocalStateField('user', null);
      view.destroy();
      viewRef.current = null;
    };
    // Created once; later prop changes are handled by the effects below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** Replace the whole document without it counting as typing. */
  const replaceSilently = useCallback((html) => {
    const view = viewRef.current;
    if (!view) return;
    const doc = htmlToDoc(html);
    const tr = view.state.tr.replaceWith(0, view.state.doc.content.size, doc.content).setMeta(SILENT, true).setMeta('addToHistory', false);
    view.dispatch(tr);
    lastLenRef.current = docToText(view.state.doc).length;
    flagsAppliedRef.current = false;
    measurePages();
  }, [measurePages]);

  // Editable follows readOnly and, under live editing, the first sync.
  useEffect(() => {
    viewRef.current?.setProps({ editable: canEdit });
  }, [readOnly, collab?.synced]);

  // Restore the device copy when Firestore had nothing yet (classic sync only).
  useEffect(() => {
    if (!viewRef.current || !storageKey || collab) return;
    try {
      const raw = localStorage.getItem(storageKey);
      if (!raw) return;
      const parsed = JSON.parse(raw);
      const hasSaved = initialHtml && initialHtml.replace(/<[^>]+>/g, '').trim().length > 0;
      if (parsed.html && !hasSaved) replaceSilently(parsed.html);
    } catch {
      /* ignore */
    }
  }, [storageKey, initialHtml, collab, replaceSilently]);

  // Load content once per document (keyed by storageKey). The parent echoes the editor's own
  // output back as initialHtml, and applying it again could overwrite fresh typing.
  useEffect(() => {
    const view = viewRef.current;
    if (!view || collab || loadedKeyRef.current === storageKey) return;
    loadedKeyRef.current = storageKey;
    if (initialHtml && fragmentToHtml(view.state.doc) !== initialHtml) replaceSilently(initialHtml);
  }, [storageKey, initialHtml, collab, replaceSilently]);

  // First open of a file under live editing: the collab server asks one client to copy the
  // text saved by the old sync into the new Yjs document.
  useEffect(() => {
    if (!collab) return undefined;
    return collab.onSeed(async () => {
      const html = await collab.loadSeedHtml?.().catch(() => '');
      const view = viewRef.current;
      if (!html || !view || !isDocEmpty(view.state.doc)) return;
      const doc = htmlToDoc(html);
      collab.announceSeed?.(); // so the server credits this copy to nobody (PEER-40)
      view.dispatch(view.state.tr.replaceWith(0, view.state.doc.content.size, doc.content).setMeta(SEED, true));
    });
  }, [collab]);

  // Analysis flags on a read-only view, applied once per loaded document.
  useEffect(() => {
    const view = viewRef.current;
    if (!view || !readOnly || !flaggedContent?.length || flagsAppliedRef.current) return;
    view.dispatch(applyFlags(view.state, flaggedContent).setMeta(SILENT, true).setMeta('addToHistory', false));
    flagsAppliedRef.current = true;
  }, [readOnly, flaggedContent, editorState]);

  useEffect(() => {
    const view = viewRef.current;
    if (view) view.dispatch(setFeedbackTr(view.state, feedback?.items || []));
  }, [feedback?.items]);

  // ---- Comments and versions (PEER-50) ----
  const threads = useMemo(
    () => (comments?.items || []).filter((c) => !c.parentId && (!comments.sectionId || !c.sectionId || c.sectionId === comments.sectionId)),
    [comments?.items, comments?.sectionId]
  );
  useEffect(() => {
    const view = viewRef.current;
    if (view && comments) view.dispatch(setCommentsTr(view.state, threads.filter((c) => !c.resolved).map((c) => ({ ...c, active: c.id === comments.activeId }))));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only what is drawn
  }, [threads, comments?.activeId]);
  const shownDoc = side === 'comments' ? editorState?.doc : null;
  // Where each thread's words are now: Map(id -> { from, to }).
  const found = useMemo(() => {
    const out = new Map();
    if (!shownDoc) return out;
    const index = textIndex(shownDoc);
    for (const c of threads) {
      const at = resolveAnchor(index.text, c.quote);
      const range = at && index.toPositions(at.start, at.end);
      if (range) out.set(c.id, range);
    }
    return out;
  }, [shownDoc, threads]);
  const showThread = (id) => {
    const range = found.get(id);
    if (!range) return;
    const { node } = viewRef.current.domAtPos(range.from);
    (node.nodeType === 3 ? node.parentElement : node).scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  };
  // A thread picked in the panel, also after its section opened.
  const activeFound = found.has(comments?.activeId);
  useEffect(() => {
    if (activeFound) showThread(comments.activeId);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per pick, not per keystroke
  }, [comments?.activeId, activeFound]);

  const restoreVersion = async (version) => {
    const before = viewRef.current;
    if (!before || !canEdit()) throw new Error('You can’t change this section.');
    await keepVersion('before', before.state.doc);
    const ids = imageIds(version.html);
    const { html, missing } = await unpackHtml(version.html, ids.length ? await versions.images(ids) : {});
    const view = viewRef.current;
    if (view !== before || !canEdit()) throw new Error('The section was closed meanwhile. Nothing was changed.');
    const ranges = restoreDoc(view, htmlToDoc(sanitizeHtml(html)), live.current.collab?.ydoc);
    // Text put back is nobody's new writing (collab/src/authors.js).
    if (ranges.length) live.current.collab?.announceRestored?.(ranges);
    return missing ? `Version restored, without ${missing} ${missing === 1 ? 'picture' : 'pictures'} that could not be found.` : 'Version restored.';
  };

  // ---- Citations, footnotes and equations (PEER-49) ----
  useEffect(() => {
    const view = viewRef.current;
    if (view) view.dispatch(view.state.tr.setMeta(refsKey, { refs, style: setup.citeStyle }).setMeta('addToHistory', false));
  }, [refs, setup.citeStyle]);

  // PEER-57: IEEE numbers in the cite box: sources already cited keep theirs, new ones come next.
  const citeNumbering = () => {
    const order = viewRef.current ? citeOrder(viewRef.current.state) : [];
    return (id) => {
      if (!order.includes(id)) order.push(id);
      return order.indexOf(id) + 1;
    };
  };
  /** Write this text's citations again in the document's style; IEEE numbers follow the text. */
  const restyleHere = (style) => {
    const view = viewRef.current;
    if (view && canEdit()) restyleCites(style, refs?.sources || {})(view.state, view.dispatch);
  };
  const savePageSetup = async (next) => {
    await onPageSetup(next);
    if (next.citeStyle === setup.citeStyle) return;
    restyleHere(next.citeStyle);
    if (exportAll) setNotice('Citations in this section now use the new style. Merge & Preview, the Word file and the PDF use it in every section.');
  };

  const openRef = (kind, range = null) => {
    if (!canEdit() || !onSaveRef) return false;
    if (kind === 'fn' && !range && Object.keys(refs?.notes || {}).length >= MAX_NOTES) {
      setNotice(`A document can have ${MAX_NOTES} footnotes.`);
      return true;
    }
    setRefOpen({ kind, range: range || (kind === 'cite' ? citeAt(viewRef.current.state) : null) });
    return true;
  };
  onOpenRef.current = (range) => openRef(range.kind, range);

  // Saved in the background: offline, Firestore keeps it and sends it later.
  const saveRef = (kind, id, value) => {
    onSaveRef(kind, id, value).catch(() => setNotice(`The ${kind === 'notes' ? 'footnote' : 'source'} could not be saved. Try again.`));
  };
  /** Close the box and run cmd(range) on the text; the range is found again, as others may have typed meanwhile. */
  const finishRef = (cmd) => {
    const view = viewRef.current;
    const { range } = refOpen;
    setRefOpen(null);
    if (!view || !canEdit()) return;
    const same = range ? refsKey.getState(view.state).ranges.filter((r) => r.href === range.href) : [];
    const now = same.sort((a, b) => Math.abs(a.from - range.from) - Math.abs(b.from - range.from))[0] || null;
    if (cmd && range && !now) setNotice('Someone else deleted it meanwhile.');
    else if (cmd && !cmd(now)(view.state, view.dispatch)) setNotice('It can’t go here. Put the cursor in a line of text first.');
    view.focus();
  };

  // ---- Pictures ----
  const pickImage = useCallback(() => {
    if (!canEdit()) return false;
    fileInputRef.current?.click();
    return true;
  }, []);

  const onImageChosen = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    const view = viewRef.current;
    if (!file || !view) return;
    setNotice('Adding picture…');
    try {
      const src = await compressImage(file);
      const problem = imageFitError(view.state.doc, src.length);
      if (problem) throw new Error(problem);
      const alt = file.name.replace(/\.[a-z0-9]+$/i, '').slice(0, 120);
      insertImage(src, alt)(view.state, view.dispatch);
      setNotice('');
      view.focus();
    } catch (err) {
      setNotice(err.message || 'The picture could not be added.');
    }
  };

  // The lecturer's current selection as a quote anchor, or null.
  const getSelectionAnchor = useCallback(() => {
    const view = viewRef.current;
    if (!view) return null;
    const { from, to } = view.state.selection;
    const index = textIndex(view.state.doc);
    const offsets = index.toOffsets(from, to);
    return offsets ? createAnchor(index.text, offsets.start, offsets.end) : null;
  }, []);

  useImperativeHandle(ref, () => ({
    // null while some section is still loading: callers keep their last saved copy.
    getHTML: () => (viewRef.current ? contentOf(viewRef.current.state)?.html ?? null : ''),
    getText: () => (viewRef.current ? contentOf(viewRef.current.state)?.text ?? null : ''),
    // Section titles and word counts for the analysis report, or null without sections.
    getEditor: () => viewRef.current,
    getPageInfo: () => ({ current: currentPage, total: pageCount }),
    // Under live editing Yjs owns the content, so stale Firestore copies are never applied.
    setContent: (html) => {
      if (html && !collab) replaceSilently(html);
    },
  }));

  const onScroll = () => {
    const canvas = canvasRef.current;
    const paper = pageRef.current;
    if (!canvas || !paper) return;
    const paperTop = paper.getBoundingClientRect().top - canvas.getBoundingClientRect().top + canvas.scrollTop;
    const page = Math.min(pageCount, 1 + [...pages.lines, ...pages.breaks].filter((top) => top <= canvas.scrollTop - paperTop + 24).length);
    setCurrentPage(page);
    onPageChange?.(page, pageCount);
  };
  const goToPage = (number) => {
    const canvas = canvasRef.current;
    const page = pageRef.current;
    if (!canvas || !page || number < 1 || number > pageCount) return;
    const offsets = [...pages.lines, ...pages.breaks].sort((a, b) => a - b);
    const pageTop = page.getBoundingClientRect().top - canvas.getBoundingClientRect().top + canvas.scrollTop;
    const top = number === 1 ? 0 : Math.max(0, pageTop + (offsets[number - 2] || 0) - 16);
    canvas.scrollTo({ top, behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  };

  const view = viewRef.current;
  const editable = !!view && canEdit();
  const charCount = editorState ? docToText(editorState.doc).length : 0;
  const anchor = useMemo(
    () => (side === 'comments' && editorState && !editorState.selection.empty ? getSelectionAnchor() : null),
    [side, editorState, getSelectionAnchor]
  );
  const toolbarEditor = view && editorState ? { view, state: editorState, live: !!collab } : null;

  return (
    <div className="workspace-editor-root pe-root">
      {!readOnly && (
        <EditorToolbar editor={toolbarEditor} documentLayout={documentLayout} fileActions={fileActions} onSections={sectionsPanel ? () => setSectionsOpen((v) => !v) : undefined} sectionsOpen={sectionsOpen} tourActive={tourActive} disabled={!editable} onPickImage={pickImage} onLink={() => setLinkOpen(true)} onPageSetup={onPageSetup ? () => setSetupOpen(true) : undefined} onCaption={() => setCaptionOpen(true)} onRef={onSaveRef ? openRef : undefined} onFind={() => setFindOpen((v) => !v)} onOutline={() => setOutlineOpen((v) => !v)} outlineOpen={outlineOpen} onShortcuts={() => setShortcutsOpen(true)} />
      )}
      {readOnly && documentLayout && (
        <nav className="pe-menus" aria-label="Document navigation">
          {sectionsPanel && <button type="button" aria-pressed={sectionsOpen} onClick={() => setSectionsOpen((v) => !v)}>Sections</button>}
          <button type="button" aria-pressed={outlineOpen} onClick={() => setOutlineOpen((v) => !v)}>Outline</button>
        </nav>
      )}
      {editable && findOpen && (
        <FindBar
          view={view}
          state={editorState}
          oneSection={Boolean(exportAll)}
          onClose={() => {
            setFindOpen(false);
            view.focus();
          }}
        />
      )}
      {editable && captionOpen && selectedImage(editorState) && (
        <CaptionForm
          initial={selectedImage(editorState).attrs.caption}
          onApply={(caption) => {
            setImage({ caption })(view.state, view.dispatch);
            setCaptionOpen(false);
            view.focus();
          }}
          onClose={() => {
            setCaptionOpen(false);
            view.focus();
          }}
        />
      )}
      {!readOnly && linkOpen && view && (
        <LinkForm
          initial={linkRange(view.state)?.href || ''}
          onApply={(href) => {
            const ok = setLink(href)(view.state, view.dispatch);
            if (ok) {
              setLinkOpen(false);
              view.focus();
            }
            return ok;
          }}
          onRemove={() => {
            setLink('')(view.state, view.dispatch);
            setLinkOpen(false);
            view.focus();
          }}
          onClose={() => {
            setLinkOpen(false);
            view.focus();
          }}
        />
      )}
      {notice && (
        <div className="pe-notice" role="status" aria-live="polite">
          <span>{notice}</span>
          <button type="button" className="pe-text-btn" onClick={() => setNotice('')} aria-label="Dismiss">
            ×
          </button>
        </div>
      )}
      {belowToolbar}
      {shortcutsOpen && <ShortcutsDialog darkMode={darkMode} onClose={() => { setShortcutsOpen(false); view?.focus(); }} />}
      {setupOpen && onPageSetup && <PageSetupDialog setup={setup} coverDefaults={coverDefaults} darkMode={darkMode} onSave={savePageSetup} onClose={() => setSetupOpen(false)} />}
      {refOpen?.kind === 'cite' && (
        <CiteDialog
          sources={refs?.sources || {}}
          range={refOpen.range}
          style={setup.citeStyle}
          numbering={setup.citeStyle === 'ieee' ? citeNumbering : null}
          darkMode={darkMode}
          onInsert={(ids, text) => {
            finishRef((range) => putInside(citeHref(ids), text, range));
            if (setup.citeStyle === 'ieee') restyleHere('ieee'); // a citation put earlier moves the numbers
          }}
          onSave={(id, source) => {
            const before = refs?.sources[id];
            saveRef('sources', id, source);
            if (!before) return;
            refreshCites(id, before, source, setup.citeStyle, refs?.sources || {})(view.state, view.dispatch);
            if (exportAll) setNotice('Citations in this section follow the correction. Check the ones in other sections.');
          }}
          onDelete={(id) => saveRef('sources', id, null)}
          onClose={() => finishRef()}
        />
      )}
      {refOpen?.kind === 'fn' && (
        <NoteDialog
          initial={refOpen.range ? refs?.notes[refOpen.range.ids[0]] : ''}
          darkMode={darkMode}
          onSave={(text) => {
            const id = refOpen.range?.ids[0] || newRefId();
            saveRef('notes', id, text);
            finishRef(refOpen.range ? undefined : () => putInside(`#fn-${id}`, NOTE_MARK));
          }}
          onRemove={refOpen.range ? () => finishRef((range) => removeInside(range)) : null}
          onClose={() => finishRef()}
        />
      )}
      {refOpen?.kind === 'eq' && (
        <EquationDialog
          initial={refOpen.range?.text}
          darkMode={darkMode}
          onSave={(latex) => finishRef((range) => putInside(range?.href || `#eq-${newRefId()}`, latex, range))}
          onRemove={refOpen.range ? () => finishRef((range) => removeInside(range)) : null}
          onClose={() => finishRef()}
        />
      )}
      <input ref={fileInputRef} type="file" accept="image/png,image/jpeg,image/webp,image/gif" hidden onChange={onImageChosen} />
      <div className="pe-work">
      {documentLayout && ((sectionsPanel && (sectionsOpen || tourActive)) || (outlineOpen && view && editorState)) && (
        <aside className="pe-navigation-sidebar" aria-label="Document navigation">
          {sectionsPanel && (sectionsOpen || tourActive) && <>
            <div className="pe-sections-heading"><strong>Sections</strong><button type="button" onClick={() => setSectionsOpen(false)} aria-label="Close sections">×</button></div>
            {sectionsPanel}
          </>}
          {outlineOpen && view && editorState && <Outline view={view} state={editorState} onClose={() => setOutlineOpen(false)} />}
        </aside>
      )}
      {!documentLayout && outlineOpen && editable && <Outline view={view} state={editorState} onClose={() => setOutlineOpen(false)} />}
      {/* PEER-61: the page scrolls here, so keyboard users can reach and scroll it. */}
      <div className="workspace-editor-canvas" ref={canvasRef} onScroll={onScroll} tabIndex={0} role="region" aria-label="Document pages">
        <div className="workspace-editor-gdoc-column" style={pageVars(setup)}>
          <div className={`workspace-editor-gdoc-page pe-page${readOnly ? ' read-only' : ''}${setup.style === 'apa' ? ' pe-apa' : ''}`} ref={pageRef}>
            <HeaderFooter setup={setup} where="header" onEdit={editable && onPageSetup ? () => setSetupOpen(true) : undefined} />
            <div ref={mountRef} data-tour="doc-page" />
            {pages.lines.map((top) => <div key={top} className="pe-pageline" style={{ top }} aria-hidden="true" />)}
            {pages.breaks.map((top) => <div key={top} className="pe-breakline" style={{ top }} aria-hidden="true"><span>New page</span></div>)}
            <HeaderFooter setup={setup} where="footer" onEdit={editable && onPageSetup ? () => setSetupOpen(true) : undefined} />
            {!readOnly && <SlashMenu view={view} state={editorState} keys={slashKeys} container={pageRef.current} ctx={{ pickImage, openRef }} />}
          </div>
        </div>
      </div>
      {documentLayout && pageCount > 1 && (
        <nav className="pe-page-nav" aria-label="Document pages">
          <button type="button" disabled={currentPage <= 1} onClick={() => goToPage(currentPage - 1)} aria-label="Previous page">‹</button>
          <span>Page {Math.min(currentPage, pageCount)} of {pageCount}</span>
          <button type="button" disabled={currentPage >= pageCount} onClick={() => goToPage(currentPage + 1)} aria-label="Next page">›</button>
        </nav>
      )}
      {documentLayout && editable && <FloatingFormat view={view} state={editorState} onLink={() => setLinkOpen(true)} />}
      {side === 'comments' && comments && (
        <CommentsPanel
          {...comments}
          anchor={anchor}
          found={found}
          onActive={(id, sectionId) => {
            comments.onActive(id, sectionId);
            showThread(id);
          }}
          onClose={() => onSide(null)}
          darkMode={darkMode}
        />
      )}
      {side === 'versions' && versions && (
        <VersionsPanel
          groupId={versions.groupId}
          fileId={versions.fileId}
          sectionId={versions.sectionId}
          sectionTitle={versions.sectionTitle}
          getText={() => docToText(viewRef.current.state.doc)}
          onSave={editable ? (name) => keepVersion('named', viewRef.current.state.doc, name) : null}
          onRestore={editable ? restoreVersion : null}
          blocked={!editable ? 'Only people who can write here now can restore it.' : collab && collab.online === false ? 'You are offline. Restoring needs a connection.' : ''}
          onClose={() => onSide(null)}
          darkMode={darkMode}
        />
      )}
      </div>
      {readOnly && feedback && (
        <FeedbackPanel
          items={feedback.items}
          canComment={feedback.canComment}
          currentUid={feedback.currentUid}
          getSelectionAnchor={getSelectionAnchor}
          onAdd={feedback.onAdd}
          onDelete={feedback.onDelete}
        />
      )}
      {!hideFooter && (
      <div className="workspace-editor-status">
        <span>{readOnly ? 'View only' : collab ? <SyncBadge collab={collab} /> : 'Auto-save enabled'}</span>
        <span>
          Page {currentPage}
          {pageCount > 1 ? ` of ${pageCount}` : ''}
          {' · '}
          {charCount} characters
        </span>
      </div>
      )}
    </div>
  );
});

export default WorkspaceEditor;
