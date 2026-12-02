import { useEffect, useId, useRef } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';

// Native modal dialog supplies focus containment and makes the background inert.
export default function Modal({ title, onClose, busy = false, children }) {
  const ref = useRef(null);
  const titleId = useId();
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    const dialog = ref.current;
    const previous = document.activeElement;
    const overflow = document.body.style.overflow;
    dialog.showModal();
    document.body.style.overflow = 'hidden';
    return () => {
      dialog.close();
      document.body.style.overflow = overflow;
      if (previous?.isConnected) previous.focus();
    };
  }, []);
  return createPortal(<dialog ref={ref} aria-labelledby={titleId} aria-modal="true" className="care-modal patient-workspace" onCancel={event => { event.preventDefault(); if (!busy) closeRef.current(); }} onClick={event => {
    if (event.target !== ref.current || busy) return;
    const rect = ref.current.getBoundingClientRect();
    if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) closeRef.current();
  }}>
    <header className="flex shrink-0 items-center justify-between gap-4 border-b border-stone-100 px-5 py-4 sm:px-6"><h2 id={titleId} className="text-lg font-semibold tracking-tight text-[#15573F]">{title}</h2><button type="button" autoFocus disabled={busy} className="modal-close" aria-label={`Close ${title}`} onClick={() => closeRef.current()}><X size={19}/></button></header>
    <div className="modal-content space-y-5 overflow-y-auto overscroll-contain px-5 py-5 sm:px-6">{children}</div>
  </dialog>, document.body);
}
