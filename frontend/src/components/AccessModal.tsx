import { useEffect, useRef, useState, type FormEvent } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Eye, EyeOff, LoaderCircle, LockKeyhole, X } from 'lucide-react';

interface AccessModalProps {
  open: boolean;
  error: string;
  pending: boolean;
  onSubmit: (code: string) => void;
  onClose: () => void;
}

type AccessDialogProps = Omit<AccessModalProps, 'open'>;

/**
 * Mounted only while the gate is open so the code and visibility state are
 * naturally discarded on close. This keeps the reset out of an effect (which
 * would trigger a cascading render) while preserving exit animations.
 */
function AccessDialog({ error, pending, onSubmit, onClose }: AccessDialogProps) {
  const [code, setCode] = useState('');
  const [visible, setVisible] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => inputRef.current?.focus());
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [onClose]);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!code.trim() || pending) return;
    onSubmit(code);
  };

  return (
    <motion.div
      className="access-layer"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.2 }}
    >
      <motion.div
        className="access"
        role="dialog"
        aria-modal="true"
        aria-labelledby="access-title"
        initial={{ opacity: 0, scale: 0.97, y: 12 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.98, y: 8 }}
        transition={{ duration: 0.3, ease: [0.22, 1, 0.36, 1] }}
      >
        <span className="access__bracket access__bracket--a" aria-hidden="true" />
        <span className="access__bracket access__bracket--b" aria-hidden="true" />
        <button
          type="button"
          className="icon-button access__close"
          onClick={onClose}
          aria-label="Close access gate"
        >
          <X size={16} strokeWidth={1.5} aria-hidden="true" />
        </button>

        <div className="access__sigil" aria-hidden="true">
          <LockKeyhole size={22} strokeWidth={1.4} />
        </div>
        <div className="access__eyebrow">ENCRYPTED CHANNEL · ACCESS GATE</div>
        <h2 id="access-title">OPERATOR CLEARANCE REQUIRED</h2>
        <p className="access__copy">
          This deployment requires a session access code. The code is verified by the relay and is
          held only for this browser tab.
        </p>

        <form onSubmit={submit} className="access__form">
          <label htmlFor="sairo-access-code">ACCESS CODE</label>
          <div className="access__field">
            <input
              ref={inputRef}
              id="sairo-access-code"
              type={visible ? 'text' : 'password'}
              value={code}
              onChange={(event) => setCode(event.target.value)}
              autoComplete="off"
              spellCheck={false}
              maxLength={200}
              placeholder="Enter clearance code"
              aria-invalid={Boolean(error)}
              aria-describedby={error ? 'sairo-access-error' : undefined}
            />
            <button
              type="button"
              className="icon-button icon-button--sm"
              onClick={() => setVisible((value) => !value)}
              aria-label={visible ? 'Hide access code' : 'Show access code'}
            >
              {visible ? <EyeOff size={15} aria-hidden="true" /> : <Eye size={15} aria-hidden="true" />}
            </button>
          </div>
          {error && (
            <p className="access__error" id="sairo-access-error" role="alert">
              {error}
            </p>
          )}
          <button type="submit" className="access__submit" disabled={!code.trim() || pending}>
            {pending ? (
              <>
                <LoaderCircle size={15} className="spin" aria-hidden="true" />
                VERIFYING CLEARANCE
              </>
            ) : (
              <>VERIFY &amp; CONNECT</>
            )}
          </button>
        </form>

        <p className="access__foot">
          No account, cookie or API key is created. Clearance is configured with{' '}
          <code>ACCESS_CODE</code> on the server.
        </p>
      </motion.div>
    </motion.div>
  );
}

export function AccessModal({ open, ...props }: AccessModalProps) {
  return (
    <AnimatePresence>
      {open && <AccessDialog key="access-dialog" {...props} />}
    </AnimatePresence>
  );
}
