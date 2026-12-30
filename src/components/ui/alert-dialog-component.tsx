'use client';

import { useEffect, useRef } from 'react';
import { X } from 'lucide-react';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { useAlertDialogContext } from '@/context/AlertDialogProvider';

export function AlertDialogComponent() {
  const { isOpen, options, hideAlertDialog } = useAlertDialogContext();
  const confirmButtonRef = useRef<HTMLButtonElement>(null);
  const cancelButtonRef = useRef<HTMLButtonElement>(null);

  // This confirm box often opens on top of another dialog (e.g. Manage Box Entries).
  // The installed Radix versions keep two separate copies of the dialog layer code,
  // and when both close they can leave <body> with pointer-events: none, so nothing
  // on the page can be clicked until a reload. Whenever <body> is left that way with
  // no dialog, menu or popover open, clicks are switched back on.
  useEffect(() => {
    const unlock = () => {
      if (document.body.style.pointerEvents !== 'none') return;
      const open = document.querySelector(
        '[role="dialog"][data-state="open"], [role="alertdialog"][data-state="open"], [data-radix-popper-content-wrapper]'
      );
      if (!open) document.body.style.pointerEvents = '';
    };
    let timer: ReturnType<typeof setTimeout> | undefined;
    const observer = new MutationObserver(() => {
      clearTimeout(timer);
      timer = setTimeout(unlock, 50);
    });
    observer.observe(document.body, { attributes: true, attributeFilter: ['style'], childList: true });
    return () => { observer.disconnect(); clearTimeout(timer); };
  }, []);

  const handleCancel = () => {
    options?.onCancel?.();
    hideAlertDialog();
  };

  const handleConfirm = async () => {
    try {
      await options?.onConfirm?.();
    } catch (e) {
      console.error(e);
    } finally {
      hideAlertDialog();
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
      e.preventDefault();
      if (document.activeElement === confirmButtonRef.current) {
        cancelButtonRef.current?.focus();
      } else {
        confirmButtonRef.current?.focus();
      }
    }
  };

  if (!options) return null;

  return (
    <AlertDialog open={isOpen} onOpenChange={hideAlertDialog}>
      <AlertDialogContent onKeyDown={handleKeyDown}>
        <AlertDialogHeader className={options.showClose ? 'pr-8' : undefined}>
          <AlertDialogTitle>{options.title}</AlertDialogTitle>
          <AlertDialogDescription>
            {options.description}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel ref={cancelButtonRef} onClick={handleCancel}>{options.cancelText || 'Cancel'}</AlertDialogCancel>
          <AlertDialogAction ref={confirmButtonRef} onClick={handleConfirm}>
            {options.confirmText || 'Confirm'}
          </AlertDialogAction>
        </AlertDialogFooter>
        {/* After the footer in DOM order so the dialog still opens with focus on its buttons. */}
        {options.showClose && (
          <button
            type="button"
            onClick={hideAlertDialog}
            aria-label="Close"
            title="Close (Esc)"
            className="absolute right-3 top-3 inline-flex h-8 w-8 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <X className="h-5 w-5" />
          </button>
        )}
      </AlertDialogContent>
    </AlertDialog>
  );
}
