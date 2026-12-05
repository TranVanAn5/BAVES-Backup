import type { NoticeTone } from "../components/ui/NoticeDialog";

export type SystemConfirmPayload = {
  id: number;
  title: string;
  description?: string;
  tone: NoticeTone;
  confirmLabel: string;
  cancelLabel: string;
  resolve: (ok: boolean) => void;
};

type Listener = (payload: SystemConfirmPayload | null) => void;

let seq = 0;
const listeners = new Set<Listener>();
let current: SystemConfirmPayload | null = null;

function emit(payload: SystemConfirmPayload | null) {
  current = payload;
  listeners.forEach((fn) => fn(payload));
}

export function subscribeSystemConfirm(listener: Listener): () => void {
  listeners.add(listener);
  if (current) listener(current);
  return () => listeners.delete(listener);
}

function close(ok: boolean) {
  const pending = current;
  emit(null);
  pending?.resolve(ok);
}

export function resolveSystemConfirm(ok: boolean) {
  close(ok);
}

export type SystemConfirmOptions = {
  title?: string;
  description?: string;
  tone?: NoticeTone;
  confirmLabel?: string;
  cancelLabel?: string;
};

/**
 * Thay window.confirm — trả về Promise&lt;boolean&gt;.
 * Dùng: `if (!(await systemConfirm("..."))) return;`
 */
export function systemConfirm(
  message: string,
  options?: SystemConfirmOptions
): Promise<boolean> {
  // Nếu đang có confirm khác, hủy cái cũ như Cancel
  if (current) {
    const prev = current;
    emit(null);
    prev.resolve(false);
  }

  return new Promise<boolean>((resolve) => {
    emit({
      id: ++seq,
      title: options?.title ?? "Xác nhận",
      description: message,
      tone: options?.tone ?? "warning",
      confirmLabel: options?.confirmLabel ?? "Đồng ý",
      cancelLabel: options?.cancelLabel ?? "Hủy",
      resolve,
    });
  });
}
