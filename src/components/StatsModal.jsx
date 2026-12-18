import { useEffect, useRef } from 'react';
import { motion } from 'framer-motion';
import { X, Share } from 'lucide-react';

export default function StatsModal({ stats, onClose, show, onShare, shareCopied, canShare }) {
  const dialogRef = useRef(null);
  const closeButtonRef = useRef(null);

  useEffect(() => {
    if (!show) return undefined;

    const previouslyFocused =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    closeButtonRef.current?.focus();

    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
        return;
      }

      if (e.key === 'Tab' && dialogRef.current) {
        const focusables = dialogRef.current.querySelectorAll(
          'button:not([disabled]), [href], input, select, textarea, [tabindex]:not([tabindex="-1"])',
        );
        if (focusables.length === 0) return;

        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      previouslyFocused?.focus?.();
    };
  }, [show, onClose]);

  if (!show) return null;

  const winPct = stats.played > 0 ? Math.round((stats.wins / stats.played) * 100) : 0;
  const maxDist = Math.max(...stats.distribution, 1);

  return (
    <div
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      style={{
        position: 'fixed',
        inset: 0,
        backgroundColor: 'rgba(2, 6, 23, 0.9)',
        zIndex: 10000,
        display: 'flex',
        justifyContent: 'center',
        alignItems: 'center',
        padding: '1rem',
        backdropFilter: 'blur(4px)',
      }}
    >
      <motion.div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="stats-modal-title"
        initial={{ scale: 0.9, opacity: 0 }}
        animate={{ scale: 1, opacity: 1 }}
        exit={{ scale: 0.9, opacity: 0 }}
        style={{
          backgroundColor: '#1e293b',
          border: '1px solid #334155',
          borderRadius: '12px',
          padding: '2rem',
          width: '100%',
          maxWidth: '400px',
          position: 'relative',
          boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.5)',
        }}
      >
        <button
          ref={closeButtonRef}
          type="button"
          className="icon-button"
          aria-label="Close statistics"
          onClick={onClose}
          style={{
            position: 'absolute',
            top: '0.5rem',
            right: '0.5rem',
            background: 'none',
            border: 'none',
            color: '#cbd5e1',
            cursor: 'pointer',
            minWidth: '44px',
            minHeight: '44px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <X size={24} aria-hidden="true" />
        </button>

        <h2
          id="stats-modal-title"
          style={{
            margin: '0 0 1.5rem 0',
            color: '#f8fafc',
            textAlign: 'center',
            fontSize: '1.25rem',
            fontWeight: 800,
            letterSpacing: '0.05em',
          }}
        >
          STATISTICS
        </h2>

        <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '2rem' }}>
          <div style={{ textAlign: 'center', flex: 1 }}>
            <div style={{ fontSize: '1.75rem', fontWeight: 800, color: '#f8fafc' }}>{stats.played}</div>
            <div style={{ fontSize: '0.75rem', color: '#cbd5e1', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
              Played
            </div>
          </div>
          <div style={{ textAlign: 'center', flex: 1 }}>
            <div style={{ fontSize: '1.75rem', fontWeight: 800, color: '#f8fafc' }}>{winPct}%</div>
            <div style={{ fontSize: '0.75rem', color: '#cbd5e1', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
              Win %
            </div>
          </div>
          <div style={{ textAlign: 'center', flex: 1 }}>
            <div style={{ fontSize: '1.75rem', fontWeight: 800, color: '#f8fafc' }}>{stats.currentStreak}</div>
            <div style={{ fontSize: '0.75rem', color: '#cbd5e1', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
              Streak
            </div>
          </div>
          <div style={{ textAlign: 'center', flex: 1 }}>
            <div style={{ fontSize: '1.75rem', fontWeight: 800, color: '#f8fafc' }}>{stats.maxStreak}</div>
            <div style={{ fontSize: '0.75rem', color: '#cbd5e1', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
              Max
            </div>
          </div>
        </div>

        <h3
          style={{
            margin: '0 0 1rem 0',
            color: '#f8fafc',
            fontSize: '0.9rem',
            fontWeight: 700,
            letterSpacing: '0.05em',
            textTransform: 'uppercase',
          }}
        >
          Guess Distribution
        </h3>
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.6rem' }}>
          {stats.distribution.map((count, i) => (
            <div key={i} style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
              <div style={{ color: '#cbd5e1', width: '0.75rem', fontWeight: 700, textAlign: 'right' }}>
                {i + 1}
              </div>
              <div
                style={{
                  flex: 1,
                  backgroundColor: '#0f172a',
                  borderRadius: '4px',
                  overflow: 'hidden',
                  height: '1.5rem',
                }}
              >
                <div
                  style={{
                    width: `${Math.max(10, (count / maxDist) * 100)}%`,
                    backgroundColor: count > 0 ? '#06B6D4' : '#334155',
                    height: '100%',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'flex-end',
                    paddingRight: '0.5rem',
                    color: count > 0 ? '#020617' : '#f8fafc',
                    fontSize: '0.8rem',
                    fontWeight: 800,
                  }}
                >
                  {count}
                </div>
              </div>
            </div>
          ))}
        </div>

        {canShare && (
          <button
            type="button"
            className="action-button"
            onClick={onShare}
            style={{
              marginTop: '1.5rem',
              width: '100%',
              padding: '1rem',
              backgroundColor: shareCopied ? '#10B981' : '#06B6D4',
              color: '#020617',
              border: 'none',
              borderRadius: '8px',
              fontSize: '1rem',
              fontWeight: 800,
              letterSpacing: '0.05em',
              cursor: 'pointer',
              display: 'flex',
              justifyContent: 'center',
              alignItems: 'center',
              gap: '0.5rem',
              transition: 'all 0.2s ease',
              textTransform: 'uppercase',
            }}
          >
            {shareCopied ? 'COPIED!' : 'SHARE RESULTS'} <Share size={18} aria-hidden="true" />
          </button>
        )}
      </motion.div>
    </div>
  );
}
