import { useState, useEffect, useRef, useCallback } from 'react';
import { Reorder, motion, AnimatePresence } from 'framer-motion';
import { Share, Volume2, VolumeX, BarChart2 } from 'lucide-react';

import GameTile from './GameTile';
import StatsModal from './StatsModal';
import {
  STATS_KEY,
  PROGRESS_KEY,
  getPlayerStats,
  savePlayerStats,
  recordGameResult,
  loadDailyProgress,
  saveDailyProgress,
  getAudioMuted,
  saveAudioMuted,
} from '../utils/storage';
import { initAudio, playAudio, playWinNote, triggerHaptic } from '../utils/audio';

const MAX_ATTEMPTS = 5;

const getInitialSequence = (items) => {
  const array = [...items];
  for (let i = array.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [array[i], array[j]] = [array[j], array[i]];
  }

  let isPerfect = true;
  for (let i = 0; i < array.length; i++) {
    if (array[i].id !== items[i].id) {
      isPerfect = false;
      break;
    }
  }

  if (isPerfect && array.length > 1) {
    [array[0], array[1]] = [array[1], array[0]];
  }
  return array;
};

const buildInitialSession = (dailyPuzzle) => {
  const saved = loadDailyProgress(dailyPuzzle);
  if (saved) {
    return {
      sequence: saved.sequence,
      attempts: saved.attempts,
      gameState: saved.gameState,
      phase: saved.gameState === 'won' ? 'path_a_win' : 'idle',
      revealData: saved.revealData,
      restoredCompleted: saved.gameState !== 'playing',
    };
  }

  return {
    sequence: dailyPuzzle.preShuffled
      ? [...dailyPuzzle.items]
      : getInitialSequence(dailyPuzzle.items),
    attempts: [],
    gameState: 'playing',
    phase: 'idle',
    revealData: null,
    restoredCompleted: false,
  };
};

const generateShareString = (attempts, puzzleId) => {
  const won = attempts.length > 0 && attempts[attempts.length - 1].exactMatches === 6;
  const text = `Sorta #${puzzleId} ◦ ${won ? attempts.length : 'X'}/${MAX_ATTEMPTS}\n\n`;
  let scorePath = '';

  attempts.forEach((att, index) => {
    scorePath += `${att.exactMatches}`;
    if (index < attempts.length - 1) {
      const next = attempts[index + 1].exactMatches;
      if (next > att.exactMatches) scorePath += ' ↗ ';
      else if (next < att.exactMatches) scorePath += ' ↘ ';
      else scorePath += ' ➔ ';
    }
  });

  if (attempts.length > 0) {
    if (won) {
      scorePath += ' ✨';
    } else if (attempts.length >= MAX_ATTEMPTS) {
      scorePath += ' 💀';
    }
  }

  return text + scorePath;
};

export default function GameBoard({ dailyPuzzle }) {
  const [initialSession] = useState(() => buildInitialSession(dailyPuzzle));

  const [sequence, setSequence] = useState(() => initialSession.sequence);
  const [attempts, setAttempts] = useState(() => initialSession.attempts);
  const [phase, setPhase] = useState(() => initialSession.phase);
  const [gameState, setGameState] = useState(() => initialSession.gameState);
  const [revealDataState, setRevealDataState] = useState(() => initialSession.revealData);
  const [skipRevealAnimation, setSkipRevealAnimation] = useState(() => initialSession.restoredCompleted);

  const [shareCopied, setShareCopied] = useState(false);
  const [statusMessage, setStatusMessage] = useState('');
  const [errorMessage, setErrorMessage] = useState('');
  const [isAudioMuted, setIsAudioMuted] = useState(() => getAudioMuted());
  const [playerStats, setPlayerStats] = useState(() => getPlayerStats());
  const [showStatsModal, setShowStatsModal] = useState(false);

  const isMounted = useRef(true);
  const isSubmitting = useRef(false);
  const isAudioMutedRef = useRef(isAudioMuted);
  const boardRef = useRef(null);
  const pendingFocusIndexRef = useRef(null);
  const timersRef = useRef(new Set());

  const scheduleTimeout = useCallback((fn, delay) => {
    const id = setTimeout(() => {
      timersRef.current.delete(id);
      if (isMounted.current) fn();
    }, delay);
    timersRef.current.add(id);
    return id;
  }, []);

  useEffect(() => {
    isAudioMutedRef.current = isAudioMuted;
  }, [isAudioMuted]);

  useEffect(() => {
    isMounted.current = true;
    const timers = timersRef.current;
    return () => {
      isMounted.current = false;
      timers.forEach((id) => clearTimeout(id));
      timers.clear();
    };
  }, []);

  // Persist current puzzle state in O(1) storage so reloads preserve progress
  useEffect(() => {
    if (!dailyPuzzle.puzzleDate || dailyPuzzle.isEmergency) return;
    saveDailyProgress({
      puzzleDate: dailyPuzzle.puzzleDate,
      puzzleId: dailyPuzzle.id,
      sequence,
      attempts,
      gameState,
      revealData: revealDataState,
    });
  }, [dailyPuzzle.puzzleDate, dailyPuzzle.isEmergency, dailyPuzzle.id, sequence, attempts, gameState, revealDataState]);

  // Cross-tab synchronization: prevent a stale tab from clobbering a completed tab
  useEffect(() => {
    const handleStorageSync = (e) => {
      if (e.key === STATS_KEY) {
        setPlayerStats(getPlayerStats());
      } else if (e.key === PROGRESS_KEY && !dailyPuzzle.isEmergency) {
        const synced = loadDailyProgress(dailyPuzzle);
        if (synced && synced.attempts.length >= attempts.length) {
          setSequence(synced.sequence);
          setAttempts(synced.attempts);
          setGameState(synced.gameState);
          setRevealDataState(synced.revealData);
          if (synced.gameState !== 'playing') {
            setSkipRevealAnimation(true);
            setPhase(synced.gameState === 'won' ? 'path_a_win' : 'idle');
          }
        }
      }
    };
    window.addEventListener('storage', handleStorageSync);
    return () => window.removeEventListener('storage', handleStorageSync);
  }, [dailyPuzzle, attempts.length]);

  useEffect(() => {
    if (pendingFocusIndexRef.current === null) return;
    const targetIdx = pendingFocusIndexRef.current;
    pendingFocusIndexRef.current = null;
    const frame = requestAnimationFrame(() => {
      const target = boardRef.current?.querySelector(`[data-tile-index="${targetIdx}"]`);
      target?.focus?.();
    });
    return () => cancelAnimationFrame(frame);
  }, [sequence]);

  useEffect(() => {
    const handleResize = () => {
      if (document.activeElement instanceof HTMLElement) {
        document.activeElement.blur();
      }
      document.dispatchEvent(new Event('pointercancel'));
    };
    window.addEventListener('resize', handleResize);
    window.addEventListener('orientationchange', handleResize);
    return () => {
      window.removeEventListener('resize', handleResize);
      window.removeEventListener('orientationchange', handleResize);
    };
  }, []);

  const revealedNumericValues = sequence
    .map((item) => item.numericValue)
    .filter((v) => typeof v === 'number' && Number.isFinite(v));
  const minRevealedValue = revealedNumericValues.length > 0 ? Math.min(...revealedNumericValues) : 0;
  const maxRevealedValue = revealedNumericValues.length > 0 ? Math.max(...revealedNumericValues) : 1;
  const isAscendingOrder =
    Array.isArray(revealDataState) &&
    revealDataState.length >= 2 &&
    typeof revealDataState[0]?.numericValue === 'number' &&
    typeof revealDataState[revealDataState.length - 1]?.numericValue === 'number' &&
    revealDataState[0].numericValue < revealDataState[revealDataState.length - 1].numericValue;

  const handleToggleMute = () => {
    setIsAudioMuted((prev) => {
      const next = !prev;
      isAudioMutedRef.current = next;
      saveAudioMuted(next);
      return next;
    });
  };

  const handleReorder = (newOrder) => {
    if (phase !== 'idle' || gameState !== 'playing') return;
    setErrorMessage('');
    setSequence(newOrder);
  };

  const handleKeyDown = (e, index) => {
    if (phase !== 'idle' || gameState !== 'playing') return;

    const key = e.key;
    if (key === 'ArrowUp' || key === 'w' || key === 'W') {
      e.preventDefault();
      if (index > 0) {
        const nextIndex = index - 1;
        const movedTitle = sequence[index].title;
        const newSeq = [...sequence];
        [newSeq[nextIndex], newSeq[index]] = [newSeq[index], newSeq[nextIndex]];
        pendingFocusIndexRef.current = nextIndex;
        setErrorMessage('');
        setSequence(newSeq);
        setStatusMessage(`Moved ${movedTitle} to position ${nextIndex + 1} of ${sequence.length}.`);
      }
    } else if (key === 'ArrowDown' || key === 's' || key === 'S') {
      e.preventDefault();
      if (index < sequence.length - 1) {
        const nextIndex = index + 1;
        const movedTitle = sequence[index].title;
        const newSeq = [...sequence];
        [newSeq[nextIndex], newSeq[index]] = [newSeq[index], newSeq[nextIndex]];
        pendingFocusIndexRef.current = nextIndex;
        setErrorMessage('');
        setSequence(newSeq);
        setStatusMessage(`Moved ${movedTitle} to position ${nextIndex + 1} of ${sequence.length}.`);
      }
    }
  };

  const handleLockIn = async () => {
    if (phase !== 'idle' || gameState !== 'playing' || isSubmitting.current || attempts.length >= MAX_ATTEMPTS) {
      return;
    }
    isSubmitting.current = true;
    setErrorMessage('');

    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
    document.dispatchEvent(new Event('pointercancel'));

    initAudio();
    setPhase('suspense');
    playAudio('suspense_hum', isAudioMutedRef.current);
    triggerHaptic('suspense');

    const abortController = new AbortController();
    const timeoutId = setTimeout(() => abortController.abort(), 5000);
    const trueAttemptNum = attempts.length + 1;

    const processCalibrationResult = (exactMatches, revealData) => {
      const newAttempt = {
        attemptNumber: trueAttemptNum,
        sequence: sequence.map(({ id }) => ({ id })),
        exactMatches,
      };
      const nextAttempts = [...attempts, newAttempt];
      const isWin = exactMatches === sequence.length;
      const isFinalLoss = !isWin && trueAttemptNum >= MAX_ATTEMPTS;

      let nextSequence = sequence;
      if (Array.isArray(revealData)) {
        setRevealDataState(revealData);
        nextSequence = sequence.map((item) => {
          const serverItem = revealData.find((r) => r.id === item.id) || {};
          const trueIndex = revealData.findIndex((r) => r.id === item.id);
          return {
            ...item,
            ...serverItem,
            trueRank: trueIndex !== -1 ? trueIndex + 1 : 0,
          };
        });
        setSequence(nextSequence);
      }

      setAttempts(nextAttempts);

      if (isWin) {
        setPhase('path_a_win');
        setGameState('won');
        setStatusMessage(`Solved in ${trueAttemptNum} of ${MAX_ATTEMPTS} attempts!`);
        triggerHaptic('success');

        setPlayerStats((prev) => {
          const updated = recordGameResult(prev, {
            puzzleId: dailyPuzzle.id,
            puzzleDate: dailyPuzzle.puzzleDate,
            isWin: true,
            attemptsCount: trueAttemptNum,
          });
          savePlayerStats(updated);
          return updated;
        });

        scheduleTimeout(() => setShowStatsModal(true), 3500);

        sequence.forEach((_, i) => {
          scheduleTimeout(() => {
            playWinNote(i, isAudioMutedRef.current);
          }, i * 200);
        });
        isSubmitting.current = false;
      } else {
        setPhase('path_b_near_miss');
        playAudio('thud_dissonant', isAudioMutedRef.current);
        triggerHaptic('error');

        if (isFinalLoss) {
          // Persist terminal 'lost' state + stats immediately so a reload during the 500ms shake cannot deadlock
          if (dailyPuzzle.puzzleDate && !dailyPuzzle.isEmergency) {
            saveDailyProgress({
              puzzleDate: dailyPuzzle.puzzleDate,
              puzzleId: dailyPuzzle.id,
              sequence: nextSequence,
              attempts: nextAttempts,
              gameState: 'lost',
              revealData,
            });
          }
          setPlayerStats((prev) => {
            const updated = recordGameResult(prev, {
              puzzleId: dailyPuzzle.id,
              puzzleDate: dailyPuzzle.puzzleDate,
              isWin: false,
              attemptsCount: trueAttemptNum,
            });
            savePlayerStats(updated);
            return updated;
          });
          setStatusMessage(`Attempt ${trueAttemptNum} of ${MAX_ATTEMPTS}: ${exactMatches} of 6 correct. Game over.`);
        } else {
          setStatusMessage(`Attempt ${trueAttemptNum} of ${MAX_ATTEMPTS}: ${exactMatches} of 6 in the right spot.`);
        }

        scheduleTimeout(() => {
          if (isFinalLoss) {
            setGameState('lost');
            scheduleTimeout(() => setShowStatsModal(true), 2500);
          }
          setPhase('idle');
          isSubmitting.current = false;
        }, 500);
      }
    };

    if (dailyPuzzle.isEmergency) {
      clearTimeout(timeoutId);
      await new Promise((res) => setTimeout(res, 1500));
      if (!isMounted.current) return;

      let exactMatches = 0;
      sequence.forEach((item, idx) => {
        if (item.id === dailyPuzzle.items[idx].id) exactMatches++;
      });
      const revealData =
        trueAttemptNum >= MAX_ATTEMPTS || exactMatches === sequence.length
          ? dailyPuzzle.items
          : null;
      processCalibrationResult(exactMatches, revealData);
      return;
    }

    try {
      const [validationRes] = await Promise.all([
        fetch('/api/validate', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            puzzleId: dailyPuzzle.id,
            attemptSequence: sequence.map(({ id }) => ({ id })),
            clientAttemptNum: trueAttemptNum,
          }),
          signal: abortController.signal,
        }),
        new Promise((res) => setTimeout(res, 1500)),
      ]);

      clearTimeout(timeoutId);
      if (!isMounted.current) return;

      if (!validationRes.ok) {
        throw new Error(`Validation failed (${validationRes.status})`);
      }
      const data = await validationRes.json();
      if (typeof data.exactMatches !== 'number') {
        throw new Error('Unexpected validation response');
      }

      processCalibrationResult(data.exactMatches, data.revealData);
    } catch {
      clearTimeout(timeoutId);
      if (!isMounted.current) return;

      setPhase('idle');
      isSubmitting.current = false;
      setErrorMessage('Could not reach the server to verify your sequence. Check your connection and try again.');
      setStatusMessage('Connection error while verifying sequence. Your attempt was not used.');
    }
  };

  const handleShare = async () => {
    const text = generateShareString(attempts, dailyPuzzle.id);
    try {
      let copied = false;
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(text);
        copied = true;
      } else {
        const textArea = document.createElement('textarea');
        textArea.value = text;
        textArea.setAttribute('readonly', '');
        textArea.style.position = 'fixed';
        textArea.style.left = '-999999px';
        document.body.appendChild(textArea);
        textArea.select();
        copied = Boolean(document.execCommand('copy'));
        textArea.remove();
      }

      if (!copied) {
        throw new Error('Clipboard copy returned false');
      }

      setShareCopied(true);
      setStatusMessage('Results copied to clipboard.');
      scheduleTimeout(() => setShareCopied(false), 2000);
    } catch {
      setErrorMessage('Could not copy automatically. Try copying from a secure browser window.');
    }
  };

  const currentScore =
    attempts.length > 0 ? attempts[attempts.length - 1].exactMatches : 0;
  const isGameOver = gameState === 'won' || gameState === 'lost';

  return (
    <>
      <div className="sr-only" aria-live="polite" aria-atomic="true">
        {statusMessage}
      </div>

      <main
        style={{
          minHeight: '100dvh',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          paddingTop: 'max(1.25rem, env(safe-area-inset-top))',
          paddingBottom: 'max(3rem, env(safe-area-inset-bottom))',
          paddingLeft: 'max(1rem, env(safe-area-inset-left))',
          paddingRight: 'max(1rem, env(safe-area-inset-right))',
        }}
      >
        <div
          style={{
            width: '100%',
            maxWidth: '450px',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
          }}
        >
          <header
            style={{
              width: '100%',
              display: 'grid',
              gridTemplateColumns: '1fr auto 1fr',
              alignItems: 'center',
              marginBottom: '1.25rem',
              zIndex: 10,
              gap: '0.5rem',
            }}
          >
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '0.45rem',
                justifySelf: 'start',
              }}
            >
              <div
                aria-hidden="true"
                style={{
                  width: '8px',
                  height: '8px',
                  borderRadius: '50%',
                  backgroundColor: '#22d3ee',
                  boxShadow: '0 0 8px #06B6D4',
                }}
              />
              <span
                style={{
                  color: '#67e8f9',
                  fontSize: '0.8rem',
                  fontFamily: 'ui-monospace, Consolas, monospace',
                  fontWeight: 700,
                }}
              >
                #{dailyPuzzle.id.toString().padStart(3, '0')}
              </span>
            </div>

            <div style={{ textAlign: 'center' }}>
              <h1
                style={{
                  color: '#f8fafc',
                  fontSize: '1.75rem',
                  margin: 0,
                  fontWeight: 900,
                  letterSpacing: '0.05em',
                  userSelect: 'none',
                  lineHeight: 1.1,
                }}
              >
                SORTA
              </h1>
            </div>

            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifySelf: 'end',
                gap: '0.15rem',
              }}
            >
              <button
                type="button"
                className="icon-button"
                aria-label="View statistics"
                onClick={() => setShowStatsModal(true)}
                style={{
                  background: 'none',
                  border: 'none',
                  color: '#94a3b8',
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  minWidth: '44px',
                  minHeight: '44px',
                  padding: 0,
                }}
              >
                <BarChart2 size={20} aria-hidden="true" />
              </button>
              <button
                type="button"
                className="icon-button"
                aria-label={isAudioMuted ? 'Unmute audio' : 'Mute audio'}
                aria-pressed={isAudioMuted}
                onClick={handleToggleMute}
                style={{
                  background: 'none',
                  border: 'none',
                  color: '#94a3b8',
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  minWidth: '44px',
                  minHeight: '44px',
                  padding: 0,
                }}
              >
                {isAudioMuted ? (
                  <VolumeX size={20} aria-hidden="true" />
                ) : (
                  <Volume2 size={20} aria-hidden="true" />
                )}
              </button>
            </div>
          </header>

          <p
            style={{
              color: '#cbd5e1',
              fontSize: '0.82rem',
              fontWeight: 600,
              margin: '0 0 1.15rem 0',
              textTransform: 'uppercase',
              letterSpacing: '0.06em',
              textAlign: 'center',
            }}
          >
            {dailyPuzzle.title}
          </p>

          <div
            style={{
              width: '100%',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              marginBottom: '1rem',
            }}
          >
            <div
              style={{
                color: '#94a3b8',
                fontSize: '0.85rem',
                fontWeight: 700,
                letterSpacing: '0.05em',
              }}
            >
              ATTEMPT {Math.min(isGameOver ? attempts.length : attempts.length + 1, MAX_ATTEMPTS)} OF{' '}
              {MAX_ATTEMPTS}
            </div>
            <div
              style={{
                color: '#22d3ee',
                fontSize: '0.85rem',
                fontWeight: 700,
                letterSpacing: '0.05em',
              }}
            >
              CORRECT: {currentScore} / 6
            </div>
          </div>

          {errorMessage && (
            <div
              role="alert"
              style={{
                width: '100%',
                marginBottom: '1rem',
                padding: '0.75rem 1rem',
                borderRadius: '8px',
                backgroundColor: 'rgba(239, 68, 68, 0.14)',
                border: '1px solid rgba(248, 113, 113, 0.5)',
                color: '#fecaca',
                fontSize: '0.85rem',
                lineHeight: 1.4,
                textAlign: 'center',
              }}
            >
              {errorMessage}
            </div>
          )}

          <div
            style={{
              width: '100%',
              textAlign: 'center',
              marginBottom: '0.5rem',
              color: '#94a3b8',
              fontSize: '0.75rem',
              fontWeight: 800,
              letterSpacing: '0.1em',
            }}
          >
            ▲ {dailyPuzzle.topLabel || 'HIGHEST'} ▲
          </div>

          <motion.div
            ref={boardRef}
            className={phase === 'path_b_near_miss' ? 'shake-active' : ''}
            animate={{
              scale: phase === 'suspense' ? 0.97 : 1,
              opacity: phase === 'suspense' ? 0.8 : 1,
            }}
            transition={{ duration: phase === 'suspense' ? 0.8 : 0.3 }}
            style={{ width: '100%', position: 'relative' }}
          >
            <Reorder.Group
              axis="y"
              values={sequence}
              onReorder={handleReorder}
              aria-label={`Sort items from ${dailyPuzzle.topLabel || 'HIGHEST'} to ${dailyPuzzle.bottomLabel || 'LOWEST'}`}
              style={{
                listStyleType: 'none',
                padding: 0,
                margin: 0,
                width: '100%',
              }}
            >
              {sequence.map((item, index) => {
                let tileStatus = 'default';

                if (isGameOver) {
                  const correctIndex = item.trueRank - 1;
                  if (index === correctIndex) {
                    tileStatus = 'correct';
                  } else {
                    const wasEverCorrect = attempts.some(
                      (att) => att.sequence[correctIndex]?.id === item.id,
                    );
                    tileStatus = wasEverCorrect ? 'previously_correct' : 'never_correct';
                  }
                }

                return (
                  <GameTile
                    key={item.id}
                    item={item}
                    index={index}
                    totalCount={sequence.length}
                    phase={phase}
                    gameState={gameState}
                    handleKeyDown={handleKeyDown}
                    minRevealedValue={minRevealedValue}
                    maxRevealedValue={maxRevealedValue}
                    isAscendingOrder={isAscendingOrder}
                    tileStatus={tileStatus}
                    skipRevealAnimation={skipRevealAnimation}
                  />
                );
              })}
            </Reorder.Group>
          </motion.div>

          <div
            style={{
              width: '100%',
              textAlign: 'center',
              marginTop: '0.25rem',
              color: '#94a3b8',
              fontSize: '0.75rem',
              fontWeight: 800,
              letterSpacing: '0.1em',
            }}
          >
            ▼ {dailyPuzzle.bottomLabel || 'LOWEST'} ▼
          </div>

          <div
            style={{
              marginTop: '1.5rem',
              width: '100%',
              display: 'flex',
              flexDirection: 'column',
              gap: '1rem',
            }}
          >
            {!isGameOver ? (
              <button
                type="button"
                className="action-button"
                onClick={handleLockIn}
                disabled={phase !== 'idle'}
                style={{
                  width: '100%',
                  padding: '1.15rem',
                  backgroundColor: phase === 'idle' ? '#06B6D4' : '#334155',
                  color: phase === 'idle' ? '#020617' : '#cbd5e1',
                  border: 'none',
                  borderRadius: '8px',
                  fontSize: '1rem',
                  fontWeight: 800,
                  letterSpacing: '0.05em',
                  cursor: phase === 'idle' ? 'pointer' : 'not-allowed',
                  boxShadow:
                    phase === 'idle' ? '0 4px 20px rgba(6, 182, 212, 0.3)' : 'none',
                  transition: 'all 0.2s ease',
                  textTransform: 'uppercase',
                }}
              >
                {phase === 'suspense' ? 'SCANNING SEQUENCE...' : 'CALIBRATE SEQUENCE'}
              </button>
            ) : (
              <button
                type="button"
                className="action-button"
                onClick={handleShare}
                style={{
                  width: '100%',
                  padding: '1.15rem',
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
                  boxShadow: shareCopied
                    ? '0 4px 20px rgba(16, 185, 129, 0.3)'
                    : '0 4px 20px rgba(6, 182, 212, 0.3)',
                  transition: 'all 0.2s ease',
                  textTransform: 'uppercase',
                }}
              >
                {shareCopied ? 'COPIED TO CLIPBOARD' : 'SHARE RESULTS'}{' '}
                <Share size={18} aria-hidden="true" />
              </button>
            )}
          </div>
        </div>
      </main>

      <AnimatePresence>
        {showStatsModal && (
          <StatsModal
            stats={playerStats}
            onClose={() => setShowStatsModal(false)}
            show={showStatsModal}
            onShare={handleShare}
            shareCopied={shareCopied}
            canShare={isGameOver}
          />
        )}
      </AnimatePresence>
    </>
  );
}
