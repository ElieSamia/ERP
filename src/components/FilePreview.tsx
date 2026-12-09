'use client';
import { useEffect, useState } from 'react';

type F = { id: string; name: string; type: string; size: number };
/** An uploaded file as a small preview: photos as a thumbnail, PDFs as a tile; click to view it large on the page, open in a new tab or download. */
export function FilePreview({ file, url, onRemove }: { file: F; url: string; onRemove?: () => void }) {
  const [open, setOpen] = useState(false);
  const img = file.type.startsWith('image/');
  const pdf = file.type === 'application/pdf';
  const dl = `${url}${url.includes('?') ? '&' : '?'}dl=1`;
  useEffect(() => {
    if (!open) return;
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [open]);
  return (
    <div className="fprev">
      <button type="button" className="fprev-thumb" onClick={() => setOpen(true)} title="View">
        {img ? <img src={url} alt={file.name} loading="lazy" /> : <span className="fprev-tile">{pdf ? 'PDF' : 'FILE'}</span>}
      </button>
      <div className="fprev-meta">
        <span className="fprev-name" title={file.name}>{file.name}</span>
        <span className="muted" style={{ fontSize: 12 }}>{Math.max(1, Math.round(file.size / 1024))} KB</span>
        <span className="fprev-acts">
          <button type="button" className="linkbtn" onClick={() => setOpen(true)}>View</button>
          <a className="linkbtn" href={url} target="_blank" rel="noreferrer">Open in new tab</a>
          <a className="linkbtn" href={dl}>Download</a>
          {onRemove && <button type="button" className="linkbtn danger" onClick={onRemove}>Remove</button>}
        </span>
      </div>
      {open && (
        <div className="lightbox" role="dialog" aria-modal="true" aria-label={file.name} onClick={() => setOpen(false)}>
          <div className="lightbox-bar" onClick={(e) => e.stopPropagation()}>
            <b>{file.name}</b>
            <span><a className="btn" href={url} target="_blank" rel="noreferrer">Open in new tab</a> <a className="btn" href={dl}>Download</a> <button className="btn" onClick={() => setOpen(false)}>Close</button></span>
          </div>
          <div className="lightbox-body" onClick={(e) => e.stopPropagation()}>
            {img ? <img src={url} alt={file.name} /> : pdf ? <iframe src={url} title={file.name} /> : <p>No preview for this file type. Open or download it.</p>}
          </div>
        </div>
      )}
    </div>
  );
}
