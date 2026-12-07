'use client';
import { useState } from 'react';
import { useToast } from './Toast';

/** The agency's own rule: visa requests prepared by colleagues wait for an approver before reaching us. */
export function VisaApprovalSetting({ endpoint, initial, canEdit, who }: { endpoint: string; initial: { on: boolean; above: number }; canEdit: boolean; who: 'staff' | 'portal' }) {
  const toast = useToast();
  const [s, setS] = useState(initial);
  const [saved, setSaved] = useState(initial);
  const [busy, setBusy] = useState(false);
  const dirty = s.on !== saved.on || s.above !== saved.above;
  async function save() {
    setBusy(true);
    try {
      const r = await fetch(endpoint, { method: who === 'staff' ? 'PATCH' : 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(s) });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.error || 'Something went wrong. Try again.');
      setSaved(d); setS(d); toast('Saved.');
    } catch (e) { toast((e as Error).message, 'err'); } finally { setBusy(false); }
  }
  return (
    <section className="sheet" style={{ marginTop: 16 }}>
      <h2>Visa requests: manager approval</h2>
      <p className="hint" style={{ marginTop: 0 }}>{who === 'staff'
        ? 'When on, visa requests prepared by this agency’s staff wait for an approver at the agency (a portal role that approves visa requests) before reaching your visa desk. Approvers’ own requests go straight through.'
        : 'When on, visa requests prepared by your colleagues wait for an approver on your account before they are sent. Approvers’ own requests go straight through.'}</p>
      <div className="grid">
        <label className="tgl"><input type="checkbox" checked={s.on} disabled={!canEdit} onChange={(e) => setS({ ...s, on: e.target.checked })} /> <span><b>Requests need approval</b></span></label>
        {s.on && <label className="fld"><span>Only above this total (USD, 0 = every request)</span><input type="number" min={0} value={s.above} disabled={!canEdit} onChange={(e) => setS({ ...s, above: Number(e.target.value) || 0 })} /></label>}
      </div>
      {canEdit && <div className="dlg-actions"><button className="btn primary" disabled={!dirty || busy} onClick={save}>{busy ? 'Saving…' : 'Save'}</button></div>}
    </section>
  );
}
