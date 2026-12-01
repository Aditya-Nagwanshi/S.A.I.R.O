import { AnimatePresence, motion } from 'framer-motion';
import { AlertTriangle, CheckCircle2, Info, ShieldAlert, X } from 'lucide-react';
import { useUiStore } from '../stores/uiStore';

const ICONS = {
  info: Info,
  success: CheckCircle2,
  warning: AlertTriangle,
  error: ShieldAlert,
} as const;

export function Toasts() {
  const notices = useUiStore((state) => state.notices);
  const dismiss = useUiStore((state) => state.dismissNotice);

  return (
    <div className="toasts" aria-live="polite" aria-atomic="false">
      <AnimatePresence initial={false}>
        {notices.map((notice) => {
          const Icon = ICONS[notice.tone];
          return (
            <motion.div
              key={notice.id}
              className="toast"
              data-tone={notice.tone}
              role={notice.tone === 'error' ? 'alert' : 'status'}
              initial={{ opacity: 0, x: 28, filter: 'blur(4px)' }}
              animate={{ opacity: 1, x: 0, filter: 'blur(0px)' }}
              exit={{ opacity: 0, x: 24, filter: 'blur(4px)' }}
              transition={{ duration: 0.26, ease: [0.22, 1, 0.36, 1] }}
            >
              <Icon size={16} strokeWidth={1.6} aria-hidden="true" />
              <div className="toast__body">
                <span className="toast__title">{notice.title}</span>
                <p>{notice.message}</p>
                {notice.actionLabel && notice.onAction && (
                  <button
                    type="button"
                    className="toast__action"
                    onClick={() => {
                      dismiss(notice.id);
                      notice.onAction?.();
                    }}
                  >
                    {notice.actionLabel}
                  </button>
                )}
              </div>
              <button
                type="button"
                className="toast__close"
                onClick={() => dismiss(notice.id)}
                aria-label="Dismiss notice"
              >
                <X size={13} aria-hidden="true" />
              </button>
            </motion.div>
          );
        })}
      </AnimatePresence>
    </div>
  );
}
