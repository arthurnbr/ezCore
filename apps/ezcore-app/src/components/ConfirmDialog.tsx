import * as Dialog from "@radix-ui/react-dialog";
import { X } from "lucide-react";

export interface ConfirmDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description: string;
  confirmLabel: string;
  cancelLabel?: string;
  destructive?: boolean;
  onConfirm: () => void;
}

export function ConfirmDialog({
  open,
  onOpenChange,
  title,
  description,
  confirmLabel,
  cancelLabel = "Annuler",
  destructive = false,
  onConfirm,
}: ConfirmDialogProps) {
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-carbone/80 backdrop-blur-[2px]" />
        <Dialog.Content className="fixed left-1/2 top-1/2 z-50 w-[min(420px,calc(100vw-32px))] -translate-x-1/2 -translate-y-1/2 rounded-xl border border-ardoise bg-graphite p-5 shadow-2xl focus:outline-none">
          <div className="flex items-start justify-between gap-4">
            <Dialog.Title className="ez-subheading text-[13px] text-givre">{title}</Dialog.Title>
            <Dialog.Close
              className="rounded-md p-1 text-cendre transition-colors hover:text-givre"
              aria-label="Fermer"
            >
              <X className="h-4 w-4" />
            </Dialog.Close>
          </div>

          <Dialog.Description className="mt-2.5 text-[13px] leading-relaxed text-cendre">
            {description}
          </Dialog.Description>

          <div className="mt-5 flex items-center justify-end gap-2.5">
            <Dialog.Close asChild>
              <button
                type="button"
                className="rounded-lg border border-ardoise bg-carbone px-3.5 py-2 text-[13px] text-cendre transition-colors hover:border-givre/40 hover:text-givre"
              >
                {cancelLabel}
              </button>
            </Dialog.Close>
            <button
              type="button"
              onClick={() => {
                onConfirm();
                onOpenChange(false);
              }}
              className={`rounded-lg border px-3.5 py-2 text-[13px] font-medium transition-colors ${
                destructive
                  ? "border-led-red/60 bg-carbone text-led-red hover:border-led-red"
                  : "border-givre/70 bg-givre text-carbone hover:bg-givre/90"
              }`}
            >
              {confirmLabel}
            </button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
