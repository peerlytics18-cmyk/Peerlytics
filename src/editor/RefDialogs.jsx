// The boxes for citations, footnotes and equations (PEER-49).
import React, { useEffect, useRef, useState } from 'react';
import Dialog, { ConfirmDialog } from '../components/Dialog';
import { CITE_STYLES, MAX_LATEX, MAX_NOTE, MAX_SOURCES, SOURCE_FIELDS, SOURCE_TYPES, citeReading, citeStyleOf, citeTextIn, newRefId, normalizeSource, referencePartsIn, referenceTextIn, sortedSources } from '../utils/citations';
import { loadMath, renderMath } from './math';
import './refs.css';

function Reference({ source, style = 'apa' }) {
  return referencePartsIn(source, style).map((p, i) => (p.italic ? <em key={i}>{p.text}</em> : <span key={i}>{p.text}</span>));
}

/** Add or correct one source. */
function SourceForm({ initial, style, onSave, onCancel, cancelLabel }) {
  const [source, setSource] = useState(initial || { type: 'article' });
  const clean = normalizeSource(source);
  const set = (name, value) => setSource((s) => ({ ...s, [name]: value }));
  const submit = (e) => {
    e.preventDefault();
    if (clean) onSave(clean);
  };
  return (
    <form className="rf" onSubmit={submit}>
      <div className="rf-field">
        <label htmlFor="rf-type">What it is</label>
        <select id="rf-type" className="st-in" data-autofocus value={source.type} onChange={(e) => set('type', e.target.value)}>
          {Object.entries(SOURCE_TYPES).map(([id, t]) => <option key={id} value={id}>{t.label}</option>)}
        </select>
      </div>
      {SOURCE_TYPES[source.type].fields.map((name) => {
        const f = SOURCE_FIELDS[name];
        const props = {
          id: `rf-${name}`,
          className: 'st-in',
          value: source[name] || '',
          maxLength: f.max,
          'aria-describedby': f.hint ? `rf-${name}-hint` : undefined,
          onChange: (e) => set(name, e.target.value),
        };
        return (
          <div key={name} className="rf-field">
            <label htmlFor={props.id}>{f.label}{f.needed ? '' : ' (if known)'}</label>
            {f.many ? <textarea rows={2} {...props} /> : <input required={f.needed} {...props} />}
            {f.hint && <small id={`rf-${name}-hint`}>{f.hint}</small>}
          </div>
        );
      })}
      {clean && <p className="rf-preview"><strong>In the reference list</strong><Reference source={clean} style={style} /></p>}
      <div className="rf-actions">
        <button type="button" className="pd-btn" onClick={onCancel}>{cancelLabel}</button>
        <button type="submit" className="pd-btn is-main" disabled={!clean}>Save source</button>
      </div>
    </form>
  );
}

/**
 * Choose what to cite, and keep the group's list of sources.
 * range: the citation being changed, or null. onInsert(ids, text), onSave(id, source), onDelete(id).
 * style: the document's reference style (PEER-57); numbering() gives number(id), a source's IEEE
 * number in this text, worked out again each time the box is drawn.
 */
export function CiteDialog({ sources, range, style: rawStyle = 'apa', numbering = null, darkMode, onInsert, onSave, onDelete, onClose }) {
  const style = citeStyleOf(rawStyle);
  const list = sortedSources(sources);
  const [picked, setPicked] = useState(() => (range?.ids || []).filter((id) => sources[id]));
  const [narrative, setNarrative] = useState(() => Boolean(range) && citeReading(range.text).narrative);
  const [page, setPage] = useState(() => (range ? citeReading(range.text).page : ''));
  const [filter, setFilter] = useState('');
  const [form, setForm] = useState(list.length ? null : { id: null });
  const [removing, setRemoving] = useState(null);
  const chosen = picked.filter((id) => sources[id]);
  const number = numbering ? numbering() : null;
  const text = chosen.length ? citeTextIn(style, chosen.map((id) => [id, sources[id]]), { narrative, page, number }) : '';
  const shown = list.filter(([, s]) => referenceTextIn(s, style).toLowerCase().includes(filter.trim().toLowerCase()));
  const full = list.length >= MAX_SOURCES;

  if (form) {
    const back = () => (list.length ? setForm(null) : onClose());
    const save = (source) => {
      const id = form.id || newRefId();
      onSave(id, source);
      if (!form.id) setPicked((p) => [...p, id].slice(0, 10));
      setForm(null);
    };
    return (
      <Dialog key="form" title={form.id ? 'Correct the source' : 'Add a source'} size="medium" darkMode={darkMode} onClose={back}>
        <SourceForm initial={form.id ? sources[form.id] : null} style={style} cancelLabel={list.length ? 'Back' : 'Cancel'} onCancel={back} onSave={save} />
      </Dialog>
    );
  }
  return (
    <>
      <Dialog
        key="list"
        title={range ? 'Change the citation' : 'Cite a source'}
        size="medium"
        darkMode={darkMode}
        onClose={onClose}
        footer={
          <>
            <button type="button" className="pd-btn" onClick={onClose}>Cancel</button>
            <button type="button" className="pd-btn is-main" disabled={!text} onClick={() => onInsert(chosen, text)}>{range ? 'Update citation' : 'Insert citation'}</button>
          </>
        }
      >
        <div className="rf">
          <div className="rf-bar">
            {list.length > 5 && <input className="st-in" aria-label="Search sources" placeholder="Search sources" value={filter} onChange={(e) => setFilter(e.target.value)} />}
            <button type="button" className="pd-btn" disabled={full} title={full ? `A document can have ${MAX_SOURCES} sources` : undefined} onClick={() => setForm({ id: null })}>Add a source</button>
          </div>
          <ul className="rf-list" aria-label="Sources">
            {shown.map(([id, s]) => (
              <li key={id}>
                <label>
                  <input
                    type="checkbox"
                    checked={picked.includes(id)}
                    disabled={!picked.includes(id) && chosen.length >= 10}
                    onChange={(e) => setPicked((p) => (e.target.checked ? [...p, id] : p.filter((x) => x !== id)))}
                  />
                  <span><Reference source={s} style={style} /></span>
                </label>
                <button type="button" className="pe-text-btn" aria-label={`Edit ${s.title}`} onClick={() => setForm({ id })}>Edit</button>
                <button type="button" className="pe-text-btn" aria-label={`Delete ${s.title}`} onClick={() => setRemoving(id)}>Delete</button>
              </li>
            ))}
            {!shown.length && <li className="rf-none">{list.length ? 'No source matches.' : 'No sources yet.'}</li>}
          </ul>
          <fieldset className="rf-how">
            <legend>How it reads</legend>
            <label><input type="radio" name="rf-how" checked={!narrative} onChange={() => setNarrative(false)} /> In brackets</label>
            <label><input type="radio" name="rf-how" checked={narrative} onChange={() => setNarrative(true)} /> As part of the sentence</label>
            {chosen.length === 1 && (
              <span className="rf-page">
                <label htmlFor="rf-page">Page (if needed)</label>
                <input id="rf-page" className="st-in" value={page} maxLength={20} onChange={(e) => setPage(e.target.value)} />
              </span>
            )}
          </fieldset>
          <p className="rf-preview" role="status"><strong>In the text</strong>{text || 'Tick a source above.'}</p>
          <p className="ps-note">
            Everyone in the group shares these sources. The ones you cite are listed under References, in {CITE_STYLES[style]} style, in Merge & Preview, the Word file and the PDF; change the style in Page setup.
            {style === 'ieee' ? ' There the numbers follow the order in which sources are first cited.' : ''} Check each source against the original.
          </p>
        </div>
      </Dialog>
      {removing && sources[removing] && (
        <ConfirmDialog
          title="Delete this source?"
          confirmLabel="Delete source"
          danger
          darkMode={darkMode}
          onClose={() => setRemoving(null)}
          onConfirm={() => {
            onDelete(removing);
            setPicked((p) => p.filter((x) => x !== removing));
            setRemoving(null);
          }}
        >
          <p><strong>{sources[removing].title}</strong> leaves the group’s list and the references. Citations of it stay in the text as plain words.</p>
        </ConfirmDialog>
      )}
    </>
  );
}

/** Write or change a footnote. */
export function NoteDialog({ initial, darkMode, onSave, onRemove, onClose }) {
  const [text, setText] = useState(initial || '');
  return (
    <Dialog
      title={onRemove ? 'Footnote' : 'Add a footnote'}
      darkMode={darkMode}
      onClose={onClose}
      footer={
        <>
          {onRemove && <button type="button" className="pd-btn is-danger-line" onClick={onRemove}>Delete</button>}
          <button type="button" className="pd-btn" onClick={onClose}>Cancel</button>
          <button type="button" className="pd-btn is-main" disabled={!text.trim()} onClick={() => onSave(text)}>Save footnote</button>
        </>
      }
    >
      <div className="rf">
        <label htmlFor="rf-note">Text of the footnote</label>
        <textarea id="rf-note" className="st-in" data-autofocus rows={4} maxLength={MAX_NOTE} value={text} onChange={(e) => setText(e.target.value)} />
        <p className="ps-note">It shows as * while you write and gets its number in Merge & Preview, the Word file and the PDF. Footnotes are not counted as words or checked for AI; your lecturer sees them.</p>
      </div>
    </Dialog>
  );
}

const PIECES = [
  ['Fraction', '\\frac{a}{b}'], ['Power', 'x^{2}'], ['Index', 'x_{1}'], ['Root', '\\sqrt{x}'], ['Sum', '\\sum_{i=1}^{n} x_{i}'], ['Integral', '\\int_{a}^{b} f(x)\\,dx'],
  ['Mean', '\\bar{x}'], ['×', '\\times '], ['±', '\\pm '], ['≤', '\\leq '], ['≠', '\\neq '], ['α', '\\alpha '], ['β', '\\beta '], ['π', '\\pi '], ['σ', '\\sigma '], ['Words', '\\text{words}'],
];

/** Write or change an equation in LaTeX, with a drawing of it. */
export function EquationDialog({ initial, darkMode, onSave, onRemove, onClose }) {
  const [latex, setLatex] = useState(initial || '');
  const [ready, setReady] = useState(null); // null while loading, then whether it can be drawn
  const box = useRef(null);
  useEffect(() => {
    let on = true;
    loadMath().then(() => on && setReady(true), () => on && setReady(false));
    return () => {
      on = false;
    };
  }, []);
  const clean = latex.replace(/\s+/g, ' ').trim();
  const math = ready ? renderMath(clean, true) : null;
  const wrong = Boolean(ready && clean && !math);
  const add = (piece) => {
    const { selectionStart: from, selectionEnd: to } = box.current;
    setLatex((latex.slice(0, from) + piece + latex.slice(to)).slice(0, MAX_LATEX));
    box.current.focus();
    requestAnimationFrame(() => box.current?.setSelectionRange(from + piece.length, from + piece.length));
  };
  const instead = wrong
    ? 'This can’t be read yet. Check the brackets and the spelling of the commands.'
    : ready === false
      ? 'The drawing could not be loaded. You can still save the equation.'
      : 'The equation shows here.';
  return (
    <Dialog
      title={onRemove ? 'Equation' : 'Add an equation'}
      size="medium"
      darkMode={darkMode}
      onClose={onClose}
      footer={
        <>
          {onRemove && <button type="button" className="pd-btn is-danger-line" onClick={onRemove}>Delete</button>}
          <button type="button" className="pd-btn" onClick={onClose}>Cancel</button>
          <button type="button" className="pd-btn is-main" disabled={!clean || wrong} onClick={() => onSave(clean)}>{onRemove ? 'Save equation' : 'Insert equation'}</button>
        </>
      }
    >
      <div className="rf">
        <div className="rf-pieces" role="group" aria-label="Add a part">
          {PIECES.map(([label, piece]) => <button key={label} type="button" className="pe-text-btn" onClick={() => add(piece)}>{label}</button>)}
        </div>
        <label htmlFor="rf-eq">Equation (LaTeX)</label>
        <textarea id="rf-eq" ref={box} className="st-in rf-code" data-autofocus rows={3} spellCheck="false" maxLength={MAX_LATEX} value={latex} aria-invalid={wrong || undefined} onChange={(e) => setLatex(e.target.value)} />
        <div className="rf-drawn" role="status">
          {math ? <span dangerouslySetInnerHTML={{ __html: math }} /> : <span className="rf-none">{instead}</span>}
        </div>
        <p className="ps-note">On a line of its own it is centred. In the Word file it is a real Word equation; a matrix stays as LaTeX text.</p>
      </div>
    </Dialog>
  );
}
