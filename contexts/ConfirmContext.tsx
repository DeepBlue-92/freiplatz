import React, { createContext, useCallback, useContext, useRef, useState } from "react";
import { ConfirmDialog, ConfirmDialogOptions } from "../components/common/ConfirmDialog";

type ConfirmFn = (optionsOrMessage: string | ConfirmDialogOptions) => Promise<boolean>;

const ConfirmContext = createContext<ConfirmFn | null>(null);

export const ConfirmProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [dialogOptions, setDialogOptions] = useState<ConfirmDialogOptions | null>(null);
  const resolverRef = useRef<((confirmed: boolean) => void) | null>(null);

  const confirm = useCallback<ConfirmFn>((optionsOrMessage) => {
    const opts: ConfirmDialogOptions =
      typeof optionsOrMessage === "string"
        ? { message: optionsOrMessage }
        : optionsOrMessage;

    if (resolverRef.current) {
      resolverRef.current(false);
    }

    setDialogOptions(opts);
    return new Promise<boolean>((resolve) => {
      resolverRef.current = resolve;
    });
  }, []);

  const handleClose = useCallback((result: boolean) => {
    setDialogOptions(null);
    const resolve = resolverRef.current;
    resolverRef.current = null;
    if (resolve) resolve(result);
  }, []);

  return (
    <ConfirmContext.Provider value={confirm}>
      {children}
      <ConfirmDialog
        isOpen={dialogOptions !== null}
        title={dialogOptions?.title}
        message={dialogOptions?.message || ""}
        confirmLabel={dialogOptions?.confirmLabel}
        cancelLabel={dialogOptions?.cancelLabel}
        variant={dialogOptions?.variant}
        onConfirm={() => handleClose(true)}
        onCancel={() => handleClose(false)}
      />
    </ConfirmContext.Provider>
  );
};

export function useConfirm(): ConfirmFn {
  const ctx = useContext(ConfirmContext);
  if (!ctx) {
    throw new Error("useConfirm must be used within a ConfirmProvider");
  }
  return ctx;
}
