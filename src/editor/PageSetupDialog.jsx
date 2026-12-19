// Page setup (PEER-47): paper, margins, header, footer and page numbers for the whole document.
import React, { useState } from 'react';
import Dialog from '../components/Dialog';
import {
  COVER_FIELDS, MARGIN_PRESETS, MAX_COVER_TEXT, MAX_HEADER_TEXT, MAX_MARGIN, MIN_MARGIN, NUMBER_FORMATS, PAPER, PLACES, headerFooterSlots, normalizePageSetup, pageSize, presetOf,
} from '../utils/pageSetup';
import { CITE_STYLES } from '../utils/citations';
import './page-setup.css';

const PLACE_LABEL = { left: 'Left', center: 'Centre', right: 'Right' };
const COVER_LABEL = { title: 'Title', module: 'Module', members: 'Written by', date: 'Date' };
const SIDES = [['top', 'Top'], ['bottom', 'Bottom'], ['left', 'Left'], ['right', 'Right']];

/** A small drawing of the page with these settings. */
function Sketch({ setup }) {
  const { w, h } = pageSize(setup);
  const { top, right, bottom, left } = setup.margins;
  const slots = headerFooterSlots(setup);
  const text = (parts) => parts.map((p) => (typeof p === 'string' ? p : p.field === 'page' ? '1' : '5')).join('');
  const x = { left, center: w / 2, right: w - right };
  const anchor = { left: 'start', center: 'middle', right: 'end' };
  const lines = [];
  for (let y = top + 0.5; y < h - bottom; y += 1) lines.push(y);
  return (
    <svg className="ps-sketch" viewBox={`0 0 ${w} ${h}`} role="img" aria-label="How the page will look">
      <rect width={w} height={h} fill="#fff" />
      <rect x={left} y={top} width={w - left - right} height={h - top - bottom} fill="none" stroke="#9cc9b6" strokeWidth="0.06" strokeDasharray="0.3 0.2" />
      {lines.map((y, i) => (
        <line key={y} x1={left} x2={w - right - (i % 4 === 3 ? (w - left - right) / 3 : 0)} y1={y} y2={y} stroke="#d4dcd8" strokeWidth="0.22" />
      ))}
      {[['header', top / 2], ['footer', h - bottom / 2]].map(([where, y]) =>
        PLACES.map((p) => (
          <text key={where + p} x={x[p]} y={y} textAnchor={anchor[p]} dominantBaseline="middle" fontSize="0.75" fill="#33433b">
            {text(slots[where][p]).slice(0, 36)}
          </text>
        ))
      )}
    </svg>
  );
}

/** coverDefaults: { title, module, members, date }, filled in when the cover page is first added. */
export default function PageSetupDialog({ setup: saved, coverDefaults = null, darkMode, onSave, onClose }) {
  const [setup, setSetup] = useState(() => normalizePageSetup(saved));
  // What is typed in the margin boxes, which may be half a number for a moment.
  const [typed, setTyped] = useState(() => ({ ...normalizePageSetup(saved).margins }));
  const [custom, setCustom] = useState(() => presetOf(normalizePageSetup(saved)) === 'custom');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const change = (patch) => setSetup((s) => ({ ...s, ...patch }));
  const badSide = SIDES.find(([side]) => !(String(typed[side]).trim() !== '' && Number(typed[side]) >= MIN_MARGIN && Number(typed[side]) <= MAX_MARGIN));

  const setMargins = (margins) => {
    setTyped({ ...margins });
    change({ margins });
  };
  const typeMargin = (side, value) => {
    setTyped((t) => ({ ...t, [side]: value }));
    const n = Number(value);
    if (value !== '' && n >= MIN_MARGIN && n <= MAX_MARGIN) setSetup((s) => ({ ...s, margins: { ...s.margins, [side]: n } }));
  };
  const submit = async (e) => {
    e.preventDefault();
    if (badSide) return;
    setBusy(true);
    setError('');
    try {
      await onSave(normalizePageSetup(setup));
      onClose();
    } catch {
      setError('The page setup could not be saved. Try again.');
      setBusy(false);
    }
  };

  const select = (id, label, value, onChange, options) => (
    <div className="ps-field">
      <label htmlFor={id}>{label}</label>
      <select id={id} className="st-in" value={value} onChange={(e) => onChange(e.target.value)}>
        {options.map(([v, text]) => <option key={v} value={v}>{text}</option>)}
      </select>
    </div>
  );
  const places = PLACES.map((p) => [p, PLACE_LABEL[p]]);
  const textRow = (where, label) => (
    <div className="ps-row ps-text">
      <div className="ps-field">
        <label htmlFor={`ps-${where}`}>{label}</label>
        <input id={`ps-${where}`} className="st-in" value={setup[where]} maxLength={MAX_HEADER_TEXT} placeholder="Nothing" onChange={(e) => change({ [where]: e.target.value })} />
      </div>
      {select(`ps-${where}-align`, 'Place', setup[`${where}Align`], (v) => change({ [`${where}Align`]: v }), places)}
    </div>
  );

  return (
    <Dialog
      title="Page setup"
      size="medium"
      darkMode={darkMode}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="pd-btn" onClick={onClose}>Cancel</button>
          <button type="submit" form="page-setup" className="pd-btn is-main" disabled={busy || Boolean(badSide)}>{busy ? 'Saving…' : 'Save'}</button>
        </>
      }
    >
      <form id="page-setup" className="ps" onSubmit={submit} noValidate>
        <div>
          <div className="ps-row">
            {select('ps-paper', 'Paper', setup.paper, (v) => change({ paper: v }), Object.entries(PAPER).map(([id, p]) => [id, p.label]))}
            {select('ps-turn', 'Direction', setup.landscape ? 'landscape' : 'portrait', (v) => change({ landscape: v === 'landscape' }), [['portrait', 'Upright'], ['landscape', 'Sideways']])}
          </div>
          {select(
            'ps-margins',
            'Margins',
            custom ? 'custom' : presetOf(setup),
            (v) => {
              setCustom(v === 'custom');
              const preset = MARGIN_PRESETS.find((p) => p.id === v);
              if (preset) setMargins({ ...preset.margins });
            },
            [...MARGIN_PRESETS.map((p) => [p.id, p.label]), ['custom', 'Custom']]
          )}
          {custom && (
            <div className="ps-sides" role="group" aria-label="Margins in centimetres">
              {SIDES.map(([side, label]) => (
                <div key={side} className="ps-field">
                  <label htmlFor={`ps-m-${side}`}>{label} (cm)</label>
                  <input id={`ps-m-${side}`} className="st-in" type="number" min={MIN_MARGIN} max={MAX_MARGIN} step="0.1" value={typed[side]} aria-invalid={badSide?.[0] === side || undefined} onChange={(e) => typeMargin(side, e.target.value)} />
                </div>
              ))}
            </div>
          )}
          {badSide && <p className="pd-err" role="alert">Margins can be {MIN_MARGIN} to {MAX_MARGIN} cm.</p>}
          {textRow('header', 'Header')}
          {textRow('footer', 'Footer')}
          <div className="ps-row ps-three">
            {select('ps-numbers', 'Page numbers', setup.numbers, (v) => change({ numbers: v }), [['none', 'None'], ['header', 'At the top'], ['footer', 'At the bottom']])}
            {setup.numbers !== 'none' && select('ps-number-align', 'Place', setup.numberAlign, (v) => change({ numberAlign: v }), places)}
            {setup.numbers !== 'none' && select('ps-number-format', 'Style', setup.numberFormat, (v) => change({ numberFormat: v }), Object.entries(NUMBER_FORMATS))}
          </div>
          <label className="st-check ps-first">
            <input type="checkbox" checked={setup.skipFirst} onChange={(e) => change({ skipFirst: e.target.checked })} />
            Leave them off the first page
          </label>
          {select('ps-cite-style', 'Reference style', setup.citeStyle, (v) => change({ citeStyle: v }), Object.entries(CITE_STYLES))}
          <fieldset className="ps-extra">
            <legend>Extra pages</legend>
            <label className="st-check">
              <input
                type="checkbox"
                checked={setup.cover.on}
                onChange={(e) => {
                  const on = e.target.checked;
                  const empty = COVER_FIELDS.every((f) => !setup.cover[f]);
                  change({ cover: { ...setup.cover, ...(on && empty ? coverDefaults : {}), on } });
                }}
              />
              Cover page
            </label>
            {setup.cover.on && (
              <div className="ps-cover">
                {COVER_FIELDS.map((f) => (
                  <div key={f} className="ps-field">
                    <label htmlFor={`ps-cover-${f}`}>{COVER_LABEL[f]}</label>
                    <input id={`ps-cover-${f}`} className="st-in" value={setup.cover[f] || ''} maxLength={MAX_COVER_TEXT} onChange={(e) => change({ cover: { ...setup.cover, [f]: e.target.value } })} />
                  </div>
                ))}
              </div>
            )}
            <label className="st-check">
              <input type="checkbox" checked={setup.toc} onChange={(e) => change({ toc: e.target.checked })} />
              Table of contents, made from your headings
            </label>
          </fieldset>
          <p className="ps-note">
            This is for the whole document and everyone in the group. The cover and contents show in Merge & Preview, the Word file and the PDF; page numbers in the contents are only in Word. The header and footer are on every page of the Word file, and of the PDF when you print from Chrome or Edge. They are not counted or checked as your writing.
          </p>
          {error && <p className="pd-err" role="alert">{error}</p>}
        </div>
        <Sketch setup={setup} />
      </form>
    </Dialog>
  );
}
