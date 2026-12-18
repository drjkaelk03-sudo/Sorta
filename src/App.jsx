import { useState, useEffect, useRef } from 'react';
import GameBoard from './components/GameBoard';
import {
  getCachedDailyPuzzle,
  saveCachedDailyPuzzle,
  getClientEasternDateString,
  isValidPuzzleShape,
} from './utils/storage';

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
    { id: '1', title: 'THE UNIVERSE', displayValue: '13.8 B', numericValue: 13800000000 },
    { id: '2', title: 'EARTH', displayValue: '4.5 B', numericValue: 4500000000 },
    { id: '3', title: 'DINOSAURS (EXTINCTION)', displayValue: '66 M', numericValue: 66000000 },
    { id: '4', title: 'HUMAN CIVILIZATION', displayValue: '6,000', numericValue: 6000 },
    { id: '5', title: 'THE INTERNET', displayValue: '41', numericValue: 41 },
    { id: '6', title: 'THIS GAME', displayValue: '0', numericValue: 0 },
  ],
};

export default function App() {
  const [dailyPuzzle, setDailyPuzzle] = useState(null);
  const [loading, setLoading] = useState(true);
  const currentPuzzleDateRef = useRef(null);

  useEffect(() => {
    let isMounted = true;

    const loadPuzzle = async ({ silent = false } = {}) => {
      try {
        const response = await fetch('/api/daily', { cache: 'no-store' });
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
        if (silent) return;

        const cached = getCachedDailyPuzzle(getClientEasternDateString());
        if (cached && isMounted) {
          currentPuzzleDateRef.current = cached.puzzleDate;
          setDailyPuzzle(cached);
          setLoading(false);
          return;
        }

        if (isMounted) {
          currentPuzzleDateRef.current = null;
          setDailyPuzzle(EMERGENCY_PUZZLE);
          setLoading(false);
        }
      }
    };

    void loadPuzzle();

    // If a tab stays open past midnight Eastern, silently load the new day's puzzle when returning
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
