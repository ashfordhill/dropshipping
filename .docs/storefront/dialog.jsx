import React, { useLayoutEffect, useRef } from "react";
import { Icon } from "./icons";

export function Dialog({ title, className, onClose, children }) {
  const ref = useRef(null);
  useLayoutEffect(() => {
    const dialog = ref.current;
    const opener = document.activeElement;
    dialog.showModal();
    return () => {
      dialog.close();
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus({ preventScroll: true });
    };
  }, []);

  return <dialog ref={ref} className={className} aria-labelledby="dialog-title"
    onCancel={event => { event.preventDefault(); onClose(); }}
    onClick={event => { if (event.target === ref.current) onClose(); }}>
    <div className="dialog-body">
      <div className="dialog-head">
        <h2 id="dialog-title">{title}</h2>
        <button className="small-key" type="button" onClick={onClose} aria-label="Close"><Icon name="close"/></button>
      </div>
      {children}
    </div>
  </dialog>;
}
