'use client';
import { useState } from 'react';
import { FORMATS, PROFILE_FIELDS, REQ_KINDS, REQ_SCOPES, RESULTS, VISA_BADGE, type ReqDef, type RuleResult } from '@/lib/visa';
import { NumberField, SelectField, TextArea, TextField } from './Fields';
import { Modal } from './Modal';

export const resultBadge = (r: RuleResult | 'none', types: string[] = []) => {
  if (r === 'offered') return <span className="badge b-green">{types.map((t) => VISA_BADGE[t] ?? t).join(' · ') || 'Offered'}</span>;
  if (r === 'notNeeded') return <span className="badge">No visa needed</span>;
  if (r === 'contact') return <span className="badge b-amber">Contact us</span>;
  if (r === 'notOffered') return <span className="badge b-red">Not offered</span>;
  return <span className="muted">—</span>;
};
export const resultLabel = (r: string) => RESULTS.find(([k]) => k === r)?.[1] ?? 'No rule';

/** Name, kind and checks of one requirement: used for the library and for a product's own requirements. */
export function ReqDefFields({ f, set, idp }: { f: ReqDef; set: (x: ReqDef) => void; idp: string }) {
  const up = <K extends keyof ReqDef>(k: K, v: ReqDef[K]) => set({ ...f, [k]: v });
  return (
    <div className="grid">
      <TextField id={`${idp}-name`} label="Name" value={f.name} onChange={(v) => up('name', v)} />
      <SelectField id={`${idp}-kind`} label="Kind" value={f.kind} options={REQ_KINDS} onChange={(v) => set({ ...f, kind: v as ReqDef['kind'], formats: v === 'document' ? (f.formats.length ? f.formats : [...FORMATS]) : [] })} />
      <SelectField id={`${idp}-scope`} label="Asked" value={f.scope} options={REQ_SCOPES} onChange={(v) => up('scope', v as ReqDef['scope'])} />
      {f.kind !== 'document' && <SelectField id={`${idp}-pf`} label="Fills from the saved traveller" value={f.profileField} options={PROFILE_FIELDS} onChange={(v) => up('profileField', v)} />}
      <TextArea id={`${idp}-help`} label="Instructions shown to the agency" rows={2} value={f.help} onChange={(v) => up('help', v)} />
      {f.kind === 'document' && <>
        <div className="fld wide"><span>Accepted formats</span><div className="chips">{FORMATS.map((x) => (
          <label key={x} className="chk"><input type="checkbox" checked={f.formats.includes(x)} onChange={(e) => up('formats', e.target.checked ? [...f.formats, x] : f.formats.filter((y) => y !== x))} />{x.toUpperCase()}</label>))}</div></div>
        <NumberField id={`${idp}-mb`} label="Largest file (MB)" value={f.maxMb} onChange={(v) => up('maxMb', v)} />
        <NumberField id={`${idp}-nf`} label="Number of files allowed" value={f.maxFiles} onChange={(v) => up('maxFiles', v)} />
        <TextField id={`${idp}-sample`} label="Sample file or guide (link, optional)" wide value={f.sample} onChange={(v) => up('sample', v)} />
      </>}
      {f.kind === 'choice' && <TextArea id={`${idp}-opts`} label="Options, one per line" rows={4} value={f.options.join('\n')} onChange={(v) => up('options', v.split('\n').map((x) => x.trim()).filter(Boolean))} />}
      {f.kind === 'text' && <>
        <TextField id={`${idp}-min`} label="Fewest characters (optional)" value={f.min} onChange={(v) => up('min', v)} />
        <TextField id={`${idp}-max`} label="Most characters (optional)" value={f.max} onChange={(v) => up('max', v)} />
        <TextField id={`${idp}-pat`} label="Format pattern (optional, e.g. [A-Z0-9]{9})" value={f.pattern} onChange={(v) => up('pattern', v)} />
        <TextField id={`${idp}-ph`} label="Message when the format is wrong" value={f.patternHint} onChange={(v) => up('patternHint', v)} />
      </>}
      {(f.kind === 'number' || f.kind === 'date') && <>
        <TextField id={`${idp}-min`} label={f.kind === 'date' ? 'Earliest date (optional)' : 'Lowest (optional)'} type={f.kind === 'date' ? 'date' : 'text'} value={f.min} onChange={(v) => up('min', v)} />
        <TextField id={`${idp}-max`} label={f.kind === 'date' ? 'Latest date (optional)' : 'Highest (optional)'} type={f.kind === 'date' ? 'date' : 'text'} value={f.max} onChange={(v) => up('max', v)} />
      </>}
    </div>
  );
}

export function ReqDefModal({ title, initial, onClose, onSave, extra }: { title: string; initial: ReqDef; onClose: () => void; onSave: (r: ReqDef) => Promise<void>; extra?: React.ReactNode }) {
  const [f, setF] = useState(initial);
  const [busy, setBusy] = useState(false);
  return (
    <Modal title={title} onClose={onClose}>
      <ReqDefFields f={f} set={setF} idp="rq" />
      {extra}
      <div className="dlg-actions"><button className="btn" onClick={onClose}>Cancel</button>
        <button className="btn primary" disabled={busy} onClick={async () => { setBusy(true); try { await onSave(f); } finally { setBusy(false); } }}>{busy ? 'Saving…' : 'Save'}</button></div>
    </Modal>
  );
}
