import { useEffect, useRef } from "react";

export default function ClearBoardDialog({ isEmpty = false, onCancel, onConfirm }) {
  const dialogRef = useRef(null);
  const cancelRef = useRef(null);

  useEffect(() => {
    cancelRef.current?.focus();

    const onKeyDown = (e) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        onCancel();
        return;
      }

      if (e.key === "Tab") {
        const focusable = dialogRef.current?.querySelectorAll(
          'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
        );
        if (!focusable || focusable.length === 0) return;
        const first = focusable[0];
        const last = focusable[focusable.length - 1];

        if (e.shiftKey) {
          if (document.activeElement === first || !dialogRef.current?.contains(document.activeElement)) {
            e.preventDefault();
            last.focus();
          }
        } else if (
          document.activeElement === last ||
          !dialogRef.current?.contains(document.activeElement)
        ) {
          e.preventDefault();
          first.focus();
        }
      }
    };

    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [onCancel]);

  return (
    <div
      className="fixed inset-0 z-50 grid place-items-center bg-[rgba(14,17,22,0.5)] p-4"
      onPointerDown={(e) => e.target === e.currentTarget && onCancel()}
    >
      <div
        ref={dialogRef}
        className="w-[min(420px,100%)] rounded-2xl border border-(--border) bg-(--surface) p-5 shadow-(--shadow) outline-none"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="clear-board-title"
        aria-describedby="clear-board-desc"
      >
        <h2
          id="clear-board-title"
          className="m-0 font-(family-name:--font-display) text-[18px] font-bold tracking-[-0.01em] text-(--text)"
        >
          Clear board?
        </h2>
        <p id="clear-board-desc" className="mt-2 mb-5 text-[13px] text-(--muted)">
          {isEmpty
            ? "Your board is already empty; please draw something."
            : "This will remove all content from the current board."}
        </p>
        <div className="flex flex-wrap justify-end gap-2.5">
          <button
            ref={cancelRef}
            type="button"
            className="inline-flex h-9 items-center justify-center rounded-[10px] border border-(--border) bg-(--surface-2) px-4 font-medium text-(--text) hover:brightness-95"
            onClick={onCancel}
          >
            {isEmpty ? "OK" : "Cancel"}
          </button>
          {!isEmpty && (
            <button
              type="button"
              className="inline-flex h-9 items-center justify-center rounded-[10px] border border-transparent bg-(--danger) px-4 font-semibold text-white hover:brightness-110"
              onClick={onConfirm}
            >
              Clear Board
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
