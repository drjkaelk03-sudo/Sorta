import { useState, useEffect, useRef } from 'react';
import GameBoard from './components/GameBoard';
import {
  getCachedDailyPuzzle,
  saveCachedDailyPuzzle,
  getClientEasternDateString,
  isValidPuzzleShape,
} from './utils/storage';

const DAILY_FETCH_TIMEOUT_MS = 8000;

const EMERGENCY_PUZZLE = {
  id: 999,
  date: '1999-01-01',
  puzzleDate: null,
  isEmergency: true,
  title: 'Offline Backup Puzzle',
  unit: 'YEARS OLD',
  topLabel: 'OLDEST',
  bottomLabel: 'NEWEST',
  items: [
    { id: 'e1a2b3c4', title: 'THE UNIVERSE', displayValue: '13.8 B', numericValue: 13800000000 },
    { id: 'f5d6e7a8', title: 'EARTH', displayValue: '4.5 B', numericValue: 4500000000 },
    { id: 'a9b0c1d2', title: 'DINOSAURS (EXTINCTION)', displayValue: '66 M', numericValue: 66000000 },
    { id: 'c3d4e5f6', title: 'HUMAN CIVILIZATION', displayValue: '6,000', numericValue: 6000 },
    { id: '12ab34cd', title: 'THE INTERNET', displayValue: '41', numericValue: 41 },
    { id: '90ef78ab', title: 'THIS GAME', displayValue: '0', numericValue: 0 },
  ],
};

export default function App() {
  const [dailyPuzzle, setDailyPuzzle] = useState(null);
  const [loading, setLoading] = useState(true);
  const currentPuzzleDateRef = useRef(null);

  useEffect(() => {
    let isMounted = true;
    const activeControllers = new Set();

    const loadPuzzle = async ({ silent = false } = {}) => {
      const controller = new AbortController();
      activeControllers.add(controller);
      const timeoutId = setTimeout(() => controller.abort(), DAILY_FETCH_TIMEOUT_MS);

      try {
        const response = await fetch('/api/daily', {
          cache: 'no-store',
          signal: controller.signal,
        });
        clearTimeout(timeoutId);
        activeControllers.delete(controller);

        if (!response.ok) throw new Error('Failed to load puzzle');
        const serverPuzzle = await response.json();

        if (!isValidPuzzleShape(serverPuzzle)) {
          throw new Error('Invalid puzzle payload');
        }

        const normalizedPuzzle = {
          ...serverPuzzle,
          puzzleDate: serverPuzzle.puzzleDate || getClientEasternDateString(),
        };

        saveCachedDailyPuzzle(normalizedPuzzle);

        if (isMounted) {
          currentPuzzleDateRef.current = normalizedPuzzle.puzzleDate;
          setDailyPuzzle(normalizedPuzzle);
          setLoading(false);
        }
      } catch {
        clearTimeout(timeoutId);
        activeControllers.delete(controller);
        if (silent || !isMounted) return;

        const cached = getCachedDailyPuzzle(getClientEasternDateString());
        if (cached) {
          currentPuzzleDateRef.current = cached.puzzleDate;
          setDailyPuzzle(cached);
          setLoading(false);
          return;
        }

        currentPuzzleDateRef.current = null;
        setDailyPuzzle(EMERGENCY_PUZZLE);
        setLoading(false);
      }
    };

    void loadPuzzle();

    const handleVisibilityChange = () => {
      if (document.visibilityState !== 'visible') return;
      const todayET = getClientEasternDateString();
      if (currentPuzzleDateRef.current && currentPuzzleDateRef.current !== todayET) {
        void loadPuzzle({ silent: true });
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      isMounted = false;
      activeControllers.forEach((c) => c.abort());
      activeControllers.clear();
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, []);

  if (loading) {
    return (
      <div
        style={{
          minHeight: '100dvh',
          display: 'flex',
          justifyContent: 'center',
          alignItems: 'center',
          backgroundColor: '#020617',
          color: '#22d3ee',
          fontFamily: 'ui-monospace, Consolas, monospace',
        }}
      >
        INITIALIZING ENGINE...
      </div>
    );
  }

  if (!dailyPuzzle) {
    return (
      <div
        style={{
          minHeight: '100dvh',
          display: 'flex',
          justifyContent: 'center',
          alignItems: 'center',
          backgroundColor: '#020617',
          color: '#fbbf24',
          fontFamily: 'ui-monospace, Consolas, monospace',
        }}
      >
        CRITICAL ENGINE FAILURE
      </div>
    );
  }

  return (
    <GameBoard
      key={`${dailyPuzzle.puzzleDate || 'emergency'}-${dailyPuzzle.id}`}
      dailyPuzzle={dailyPuzzle}
    />
  );
}
