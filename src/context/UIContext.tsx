import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Info,
  Loader2,
  RotateCcw,
  Trash2,
  X
} from "lucide-react";

export type ToastType = "success" | "error" | "info" | "warning";

export interface ToastOptions {
  title?: string;
  duration?: number;
}

export interface ToastItem {
  id: string;
  message: string;
  type: ToastType;
  title?: string;
}

export type ConfirmTone = "danger" | "warning" | "primary";

export interface ConfirmDeleteOptions {
  title: string;
  message: string;
  itemName?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  tone?: ConfirmTone;
  lang?: "en" | "bn";
  onConfirm?: () => Promise<boolean | void> | boolean | void;
}

interface InternalConfirmState extends ConfirmDeleteOptions {
  resolve: (value: boolean) => void;
}

interface UIContextValue {
  showToast: (message: string, type?: ToastType, options?: ToastOptions) => void;
  dismissToast: (id: string) => void;
  confirmDelete: (options: ConfirmDeleteOptions) => Promise<boolean>;
}

const UIContext = createContext<UIContextValue | null>(null);

export function UIProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [confirmState, setConfirmState] = useState<InternalConfirmState | null>(null);
  const [isBusy, setIsBusy] = useState(false);
  const timersRef = useRef<Map<string, number>>(new Map());
  const cancelBtnRef = useRef<HTMLButtonElement | null>(null);

  const dismissToast = useCallback((id: string) => {
    const existingTimer = timersRef.current.get(id);
    if (existingTimer) {
      window.clearTimeout(existingTimer);
      timersRef.current.delete(id);
    }
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const showToast = useCallback(
    (message: string, type: ToastType = "success", options?: ToastOptions) => {
      if (!message) return;
      const id = `toast_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      const duration = options?.duration ?? (type === "error" ? 5500 : 3800);

      setToasts((prev) => {
        const deduped = prev.filter((t) => t.message !== message || t.type !== type);
        return [...deduped.slice(-3), { id, message, type, title: options?.title }];
      });

      const timer = window.setTimeout(() => {
        timersRef.current.delete(id);
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, duration);
      timersRef.current.set(id, timer);
    },
    []
  );

  useEffect(() => {
    return () => {
      timersRef.current.forEach((timer) => window.clearTimeout(timer));
      timersRef.current.clear();
    };
  }, []);

  const confirmDelete = useCallback((options: ConfirmDeleteOptions): Promise<boolean> => {
    return new Promise((resolve) => {
      setIsBusy(false);
      setConfirmState((prev) => {
        if (prev) {
          prev.resolve(false);
        }
        return { ...options, resolve };
      });
    });
  }, []);

  const handleCloseConfirm = useCallback(
    (result: boolean) => {
      if (isBusy) return;
      setConfirmState((prev) => {
        if (prev) prev.resolve(result);
        return null;
      });
    },
    [isBusy]
  );

  const handleConfirmProceed = useCallback(async () => {
    if (!confirmState || isBusy) return;
    if (!confirmState.onConfirm) {
      const resolver = confirmState.resolve;
      setConfirmState(null);
      resolver(true);
      return;
    }

    setIsBusy(true);
    try {
      const outcome = await confirmState.onConfirm();
      const succeeded = outcome !== false;
      const resolver = confirmState.resolve;
      setConfirmState(null);
      resolver(succeeded);
    } catch (err) {
      console.error("Confirmation action error:", err);
      const resolver = confirmState.resolve;
      setConfirmState(null);
      resolver(false);
    } finally {
      setIsBusy(false);
    }
  }, [confirmState, isBusy]);

  useEffect(() => {
    if (!confirmState) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !isBusy) {
        e.preventDefault();
        handleCloseConfirm(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const raf = window.requestAnimationFrame(() => {
      cancelBtnRef.current?.focus();
    });

    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.cancelAnimationFrame(raf);
      document.body.style.overflow = prevOverflow;
    };
  }, [confirmState, isBusy, handleCloseConfirm]);

  const tone = confirmState?.tone ?? "danger";
  const isBng = confirmState?.lang === "bn";

  const toneStyles = {
    danger: {
      iconWrap: "bg-rose-50 dark:bg-rose-950/60 text-rose-600 dark:text-rose-400 border border-rose-200/70 dark:border-rose-900/60",
      button: "bg-rose-600 hover:bg-rose-700 focus-visible:ring-rose-500 text-white shadow-sm",
      Icon: Trash2
    },
    warning: {
      iconWrap: "bg-amber-50 dark:bg-amber-950/60 text-amber-600 dark:text-amber-400 border border-amber-200/70 dark:border-amber-900/60",
      button: "bg-amber-600 hover:bg-amber-700 focus-visible:ring-amber-500 text-white shadow-sm",
      Icon: AlertTriangle
    },
    primary: {
      iconWrap: "bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400 border border-indigo-200/70 dark:border-indigo-900/60",
      button: "bg-indigo-600 hover:bg-indigo-700 focus-visible:ring-indigo-500 text-white shadow-sm",
      Icon: RotateCcw
    }
  }[tone];

  const portalTarget = typeof document !== "undefined" ? document.body : null;

  return (
    <UIContext.Provider value={{ showToast, dismissToast, confirmDelete }}>
      {children}

      {portalTarget &&
        confirmState &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="global-confirm-title"
            className="fixed inset-0 z-[9990] flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-sm animate-modal-backdrop-in"
            onClick={() => handleCloseConfirm(false)}
          >
            <div
              className="bg-white dark:bg-slate-900 rounded-2xl max-w-md w-full p-6 border border-slate-200 dark:border-slate-800 shadow-2xl space-y-5 animate-modal-card-in"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-start gap-3.5 min-w-0">
                  <div className={`w-11 h-11 rounded-xl flex items-center justify-center shrink-0 ${toneStyles.iconWrap}`}>
                    <toneStyles.Icon className="w-5 h-5" />
                  </div>
                  <div className="min-w-0 space-y-1.5">
                    <h4
                      id="global-confirm-title"
                      className="text-sm font-bold text-slate-900 dark:text-white leading-snug"
                    >
                      {confirmState.title}
                    </h4>
                    {confirmState.itemName && (
                      <span className="inline-block max-w-full truncate px-2.5 py-0.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-[11px] font-semibold border border-slate-200/80 dark:border-slate-700">
                        {confirmState.itemName}
                      </span>
                    )}
                    <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                      {confirmState.message}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => handleCloseConfirm(false)}
                  aria-label="Close modal"
                  className="min-w-[32px] min-h-[32px] flex items-center justify-center rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer disabled:opacity-40"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="flex items-center justify-end gap-2.5 pt-1 border-t border-slate-100 dark:border-slate-800">
                <button
                  ref={cancelBtnRef}
                  type="button"
                  disabled={isBusy}
                  onClick={() => handleCloseConfirm(false)}
                  className="min-h-[40px] px-4 py-2 rounded-xl text-xs font-bold text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-slate-400 cursor-pointer disabled:opacity-50"
                >
                  {confirmState.cancelLabel || (isBng ? "বাতিল" : "Cancel")}
                </button>
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={handleConfirmProceed}
                  className={`min-h-[40px] px-4 py-2 rounded-xl text-xs font-bold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-offset-1 cursor-pointer disabled:opacity-60 flex items-center gap-2 ${toneStyles.button}`}
                >
                  {isBusy ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      <span>{isBng ? "অপেক্ষা করুন..." : "Processing..."}</span>
                    </>
                  ) : (
                    <span>{confirmState.confirmLabel || (isBng ? "ডিলিট করুন" : "Delete")}</span>
                  )}
                </button>
              </div>
            </div>
          </div>,
          portalTarget
        )}

      {portalTarget &&
        toasts.length > 0 &&
        createPortal(
          <div
            aria-live="polite"
            className="fixed top-5 right-5 z-[9999] flex flex-col gap-2.5 max-w-sm w-[calc(100vw-2.5rem)] sm:w-auto pointer-events-none"
          >
            {toasts.map((toast) => {
              const styleMap = {
                success: {
                  wrap: "bg-white dark:bg-slate-900 border-emerald-200 dark:border-emerald-800/80 text-slate-900 dark:text-slate-100",
                  iconWrap: "bg-emerald-50 dark:bg-emerald-950/70 text-emerald-600 dark:text-emerald-400",
                  Icon: CheckCircle2
                },
                error: {
                  wrap: "bg-white dark:bg-slate-900 border-rose-200 dark:border-rose-800/80 text-slate-900 dark:text-slate-100",
                  iconWrap: "bg-rose-50 dark:bg-rose-950/70 text-rose-600 dark:text-rose-400",
                  Icon: AlertCircle
                },
                warning: {
                  wrap: "bg-white dark:bg-slate-900 border-amber-200 dark:border-amber-800/80 text-slate-900 dark:text-slate-100",
                  iconWrap: "bg-amber-50 dark:bg-amber-950/70 text-amber-600 dark:text-amber-400",
                  Icon: AlertTriangle
                },
                info: {
                  wrap: "bg-white dark:bg-slate-900 border-indigo-200 dark:border-indigo-800/80 text-slate-900 dark:text-slate-100",
                  iconWrap: "bg-indigo-50 dark:bg-indigo-950/70 text-indigo-600 dark:text-indigo-400",
                  Icon: Info
                }
              }[toast.type];

              const ToastIcon = styleMap.Icon;

              return (
                <div
                  key={toast.id}
                  role="status"
                  className={`pointer-events-auto flex items-start gap-3 px-4 py-3 rounded-2xl border shadow-xl animate-toast-in ${styleMap.wrap}`}
                >
                  <div className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 mt-0.5 ${styleMap.iconWrap}`}>
                    <ToastIcon className="w-4 h-4" />
                  </div>
                  <div className="flex-1 min-w-0 text-xs leading-relaxed">
                    {toast.title && (
                      <strong className="block font-bold text-slate-900 dark:text-white mb-0.5">
                        {toast.title}
                      </strong>
                    )}
                    <span className="font-semibold text-slate-700 dark:text-slate-200 break-words">
                      {toast.message}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => dismissToast(toast.id)}
                    aria-label="Dismiss notification"
                    className="min-w-[28px] min-h-[28px] flex items-center justify-center rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer shrink-0"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              );
            })}
          </div>,
          portalTarget
        )}
    </UIContext.Provider>
  );
}

export function useUI(): UIContextValue {
  const ctx = useContext(UIContext);
  if (!ctx) {
    throw new Error("useUI must be used within UIProvider");
  }
  return ctx;
}
