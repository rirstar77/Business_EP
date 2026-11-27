import React, { useEffect } from 'react';
import { Loader2, X } from 'lucide-react';

interface FormModalProps {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  size?: 'sm' | 'md' | 'lg' | 'xl';
  onSubmit?: (e: React.FormEvent) => void;
  submitLabel?: string;
  cancelLabel?: string;
  submitting?: boolean;
  submitDisabled?: boolean;
  submitVariant?: 'primary' | 'danger' | 'dark';
  footerExtra?: React.ReactNode;
  hideFooter?: boolean;
  children: React.ReactNode;
}

const SIZE_CLASS: Record<NonNullable<FormModalProps['size']>, string> = {
  sm: 'max-w-md',
  md: 'max-w-lg',
  lg: 'max-w-2xl',
  xl: 'max-w-4xl',
};

const SUBMIT_CLASS: Record<NonNullable<FormModalProps['submitVariant']>, string> = {
  primary: 'bg-teal-700 hover:bg-teal-800 text-white',
  danger: 'bg-red-600 hover:bg-red-700 text-white',
  dark: 'bg-slate-900 hover:bg-slate-800 text-white',
};

export function FormModal({
  open,
  onClose,
  title,
  subtitle,
  size = 'md',
  onSubmit,
  submitLabel = 'Save',
  cancelLabel = 'Cancel',
  submitting = false,
  submitDisabled = false,
  submitVariant = 'primary',
  footerExtra,
  hideFooter = false,
  children,
}: FormModalProps) {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !submitting) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, submitting, onClose]);

  if (!open) return null;

  const content = (
    <div
      className={`w-full ${SIZE_CLASS[size]} max-h-[90vh] flex flex-col rounded-xl border border-slate-200 bg-white shadow-2xl overflow-hidden`}
      onClick={(e) => e.stopPropagation()}
    >
      {/* Sticky Header */}
      <div className="flex items-start justify-between gap-4 border-b border-slate-200 bg-slate-50/70 px-5 py-4 shrink-0">
        <div className="min-w-0">
          <h2 className="font-display text-base font-bold text-slate-900 leading-snug">{title}</h2>
          {subtitle && <p className="mt-0.5 text-xs text-slate-500">{subtitle}</p>}
        </div>
        <button
          type="button"
          aria-label="Close modal"
          disabled={submitting}
          onClick={onClose}
          className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-200/70 hover:text-slate-700 transition-colors cursor-pointer disabled:opacity-50"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Scrollable Body */}
      <div className="flex-1 overflow-y-auto px-5 py-4">{children}</div>

      {/* Sticky Footer */}
      {!hideFooter && (
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 bg-slate-50/70 px-5 py-3.5 shrink-0">
          <div>{footerExtra}</div>
          <div className="flex items-center gap-2 ml-auto">
            <button
              type="button"
              disabled={submitting}
              onClick={onClose}
              className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer disabled:opacity-50"
            >
              {cancelLabel}
            </button>
            {onSubmit && (
              <button
                type="submit"
                disabled={submitting || submitDisabled}
                className={`inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-semibold transition-colors cursor-pointer disabled:opacity-60 ${SUBMIT_CLASS[submitVariant]}`}
              >
                {submitting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                {submitting ? 'Saving...' : submitLabel}
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onClick={() => {
        if (!submitting) onClose();
      }}
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/55 p-4 backdrop-blur-[2px]"
    >
      {onSubmit ? (
        <form onSubmit={onSubmit} className="w-full flex justify-center">
          {content}
        </form>
      ) : (
        content
      )}
    </div>
  );
}
