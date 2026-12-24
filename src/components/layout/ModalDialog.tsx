import React, { useEffect, useRef } from 'react';
import { usePos } from '../../context/PosContext';
import { DialogButton } from '../../types/pos';

export const ModalDialog: React.FC = () => {
  const { dialogConfig, closeDialog } = usePos();
  const bodyRef = useRef<HTMLDivElement>(null);
  const btnsRef = useRef<(HTMLButtonElement | null)[]>([]);

  useEffect(() => {
    if (!dialogConfig) return;
    const t = window.setTimeout(() => {
      if (dialogConfig.focus && bodyRef.current) {
        const f = bodyRef.current.querySelector<HTMLElement>(dialogConfig.focus);
        if (f) {
          f.focus();
          if ((f as HTMLInputElement).select) (f as HTMLInputElement).select();
          return;
        }
      }
      const cancelIdx = dialogConfig.buttons.findIndex((b) => b.cancel);
      const idx = cancelIdx >= 0 ? cancelIdx : 0;
      btnsRef.current[idx]?.focus();
    }, 0);
    return () => window.clearTimeout(t);
  }, [dialogConfig]);

  useEffect(() => {
    if (!dialogConfig) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        const cancelIdx = dialogConfig.buttons.findIndex((b) => b.cancel);
        if (cancelIdx >= 0 && btnsRef.current[cancelIdx]) {
          btnsRef.current[cancelIdx]!.click();
        } else {
          closeDialog();
        }
      } else if (
        e.key === 'Enter' &&
        (e.target as HTMLElement)?.tagName === 'INPUT'
      ) {
        e.preventDefault();
        const primIdx = dialogConfig.buttons.findIndex((b) => b.primary);
        if (primIdx >= 0 && btnsRef.current[primIdx]) {
          btnsRef.current[primIdx]!.click();
        }
      }
    };
    document.addEventListener('keydown', onKeyDown, true);
    return () => document.removeEventListener('keydown', onKeyDown, true);
  }, [dialogConfig, closeDialog]);

  if (!dialogConfig) return null;

  const handleClick = (b: DialogButton) => {
    if (b.onClick && b.onClick() === false) return;
    closeDialog();
  };

  return (
    <div className="modal-bg" id="dlg">
      <div
        className="modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="dlgTitle"
        style={dialogConfig.width ? { width: dialogConfig.width + 'px' } : undefined}
      >
        <div className="mt" id="dlgTitle">
          {dialogConfig.title}
        </div>
        <div className="mb" id="dlgBody" ref={bodyRef}>
          {dialogConfig.render ? (
            dialogConfig.render(closeDialog)
          ) : dialogConfig.body ? (
            dialogConfig.body
          ) : dialogConfig.text ? (
            <div>{dialogConfig.text}</div>
          ) : (
            <div dangerouslySetInnerHTML={{ __html: dialogConfig.html || '' }} />
          )}
        </div>
        <div className="mf" id="dlgBtns">
          {dialogConfig.buttons.map((b, idx) => (
            <button
              key={idx}
              type="button"
              ref={(el) => {
                btnsRef.current[idx] = el;
              }}
              className={b.danger ? 'rz-go' : undefined}
              onClick={() => handleClick(b)}
            >
              {b.label}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
};
