import { useEffect, useRef } from 'react';
import { Reorder, motion, animate } from 'framer-motion';

function formatAnimatedValue(val, targetValue, isYearLike) {
  if (isYearLike) {
    return String(Math.round(val));
  }
  const absTarget = Math.abs(targetValue);
  if (absTarget >= 1e9) {
    return `${(val / 1e9).toFixed(1)}B`;
  }
  if (absTarget >= 1e6) {
    return `${(val / 1e6).toFixed(1)}M`;
  }
  const hasDecimals = !Number.isInteger(targetValue);
  return new Intl.NumberFormat('en-US', {
    maximumFractionDigits: hasDecimals ? 2 : 0,
    minimumFractionDigits: hasDecimals ? 1 : 0,
  }).format(val);
}

export default function GameTile({
  item,
  index,
  totalCount,
  phase,
  gameState,
  handleKeyDown,
  minRevealedValue,
  maxRevealedValue,
  isAscendingOrder,
  onDragEnd,
  tileStatus,
  skipRevealAnimation,
}) {
  const isIdle = phase === 'idle' && gameState === 'playing';
  const isRevealed = phase === 'path_a_win' || gameState === 'lost' || gameState === 'won';
  const countRef = useRef(null);

  const colorMap = {
    correct: {
      border: 'rgba(16, 185, 129, 0.4)',
      shadow: 'rgba(16, 185, 129, 0.1)',
      bg: 'rgba(16, 185, 129, 0.2)',
      bar: 'rgba(16, 185, 129, 0.8)',
      text: '#34d399',
    },
    previously_correct: {
      border: 'rgba(245, 158, 11, 0.4)',
      shadow: 'rgba(245, 158, 11, 0.1)',
      bg: 'rgba(245, 158, 11, 0.2)',
      bar: 'rgba(245, 158, 11, 0.8)',
      text: '#fbbf24',
    },
    never_correct: {
      border: 'rgba(239, 68, 68, 0.4)',
      shadow: 'rgba(239, 68, 68, 0.1)',
      bg: 'rgba(239, 68, 68, 0.2)',
      bar: 'rgba(239, 68, 68, 0.8)',
      text: '#f87171',
    },
    default: {
      border: 'rgba(16, 185, 129, 0.4)',
      shadow: 'rgba(16, 185, 129, 0.1)',
      bg: 'rgba(16, 185, 129, 0.2)',
      bar: 'rgba(16, 185, 129, 0.8)',
      text: '#34d399',
    },
  };

  const colors = colorMap[tileStatus] || colorMap.default;
  const finalLabel =
    item.displayValue !== undefined && item.displayValue !== null
      ? String(item.displayValue)
      : item.numericValue !== undefined
        ? String(item.numericValue)
        : '';

  const isYearLike =
    typeof item.numericValue === 'number' &&
    Number.isInteger(item.numericValue) &&
    item.numericValue >= 1000 &&
    item.numericValue <= 2150 &&
    /^\d{4}$/.test(finalLabel.trim());

  useEffect(() => {
    if (!isRevealed || !countRef.current) return undefined;

    if (skipRevealAnimation || typeof item.numericValue !== 'number' || !Number.isFinite(item.numericValue)) {
      countRef.current.textContent = finalLabel;
      return undefined;
    }

    const startVal = isYearLike
      ? minRevealedValue
      : minRevealedValue < 0 && item.numericValue < 0
        ? minRevealedValue
        : 0;
    const controls = animate(startVal, item.numericValue, {
      duration: 1.1,
      delay: index * 0.08,
      ease: 'easeOut',
      onUpdate: (val) => {
        if (countRef.current) {
          countRef.current.textContent = formatAnimatedValue(val, item.numericValue, isYearLike);
        }
      },
      onComplete: () => {
        if (countRef.current) {
          countRef.current.textContent = finalLabel;
        }
      },
    });
    return () => controls?.stop?.();
  }, [isRevealed, skipRevealAnimation, item.numericValue, finalLabel, index, minRevealedValue, isYearLike]);

  const numericVal = typeof item.numericValue === 'number' && Number.isFinite(item.numericValue) ? item.numericValue : 0;
  const span = maxRevealedValue - minRevealedValue;
  const rawRatio = span > 0 ? (numericVal - minRevealedValue) / span : 1;
  const directedRatio = isAscendingOrder ? 1 - rawRatio : rawRatio;
  const fillWidth = Math.min(100, Math.max(15, 15 + directedRatio * 85));

  const handleDragStart = () => {
    if (typeof navigator !== 'undefined' && navigator.vibrate) {
      navigator.vibrate(15);
    }
  };

  return (
    <Reorder.Item
      value={item}
      dragListener={isIdle}
      data-tile-index={index}
      aria-label={
        isRevealed
          ? `${item.title}, value ${finalLabel}`
          : `${item.title}, position ${index + 1} of ${totalCount}. Use up or down arrow keys to reorder.`
      }
      variants={{
        active: { zIndex: 999, z: 100 },
        idle: { zIndex: 1, z: 0 },
      }}
      whileDrag="active"
      whileTap={isIdle ? 'active' : 'idle'}
      initial="idle"
      onDragStart={handleDragStart}
      onDragEnd={onDragEnd}
      onKeyDown={(e) => handleKeyDown(e, index)}
      tabIndex={isIdle ? 0 : -1}
      className="keyboard-focus"
      style={{
        width: '100%',
        marginBottom: '0.6rem',
        touchAction: isIdle ? 'none' : 'auto',
        position: 'relative',
        perspective: '1200px',
        userSelect: 'none',
      }}
    >
      <motion.div
        variants={{ active: { scale: 1.03 }, idle: { scale: 1 } }}
        style={{
          width: '100%',
          transformStyle: 'preserve-3d',
          WebkitTransformStyle: 'preserve-3d',
          position: 'relative',
          cursor: isIdle ? 'grab' : 'default',
        }}
        initial={skipRevealAnimation && isRevealed ? { rotateX: 180, scale: 1 } : false}
        animate={{
          rotateX: isRevealed ? 180 : 0,
          scale: !skipRevealAnimation && phase === 'path_a_win' ? [1, 1.05, 1] : 1,
        }}
        transition={
          skipRevealAnimation
            ? { duration: 0 }
            : {
                rotateX: { duration: 0.8, delay: isRevealed ? index * 0.08 : 0, type: 'spring', bounce: 0.3 },
                scale: { duration: 0.6, delay: 2.0, ease: [0.34, 1.56, 0.64, 1] },
              }
        }
      >
        <div
          aria-hidden={isRevealed}
          className={`front-face ${phase === 'suspense' ? 'pulse-buffer' : ''} ${!skipRevealAnimation && phase === 'path_a_win' ? 'ignition-glow' : ''}`}
          style={{
            backgroundColor: '#1e293b',
            border: '1px solid #334155',
            boxShadow: '0 4px 15px rgba(0,0,0,0.3)',
            borderRadius: '8px',
            padding: '1.15rem 1.25rem',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            width: '100%',
            minHeight: '60px',
            color: '#f8fafc',
            backfaceVisibility: 'hidden',
            WebkitBackfaceVisibility: 'hidden',
            transform: 'translateZ(0)',
            transition: 'border-color 0.3s ease, box-shadow 0.3s ease',
            animationDelay: phase === 'path_a_win' ? `${index * 0.08}s` : '0s',
          }}
        >
          <span
            style={{
              fontSize: 'clamp(0.9rem, 3.6vw, 1rem)',
              fontWeight: 700,
              letterSpacing: '0.02em',
              textAlign: 'center',
              lineHeight: 1.25,
            }}
          >
            {item.title}
          </span>
        </div>

        <div
          aria-hidden={!isRevealed}
          style={{
            backgroundColor: '#0f172a',
            border: `1px solid ${colors.border}`,
            boxShadow: `0 0 20px ${colors.shadow}`,
            borderRadius: '8px',
            padding: '1rem 1.15rem',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '0.75rem',
            width: '100%',
            position: 'absolute',
            inset: 0,
            backfaceVisibility: 'hidden',
            WebkitBackfaceVisibility: 'hidden',
            transform: 'rotateX(180deg) translateZ(0)',
            overflow: 'hidden',
          }}
        >
          <motion.div
            initial={{ width: skipRevealAnimation && isRevealed ? `${fillWidth}%` : '0%' }}
            animate={{ width: isRevealed ? `${fillWidth}%` : '0%' }}
            transition={
              skipRevealAnimation
                ? { duration: 0 }
                : { duration: 1.2, delay: index * 0.08 + 0.5, ease: [0.16, 1, 0.3, 1] }
            }
            style={{
              position: 'absolute',
              top: 0,
              left: 0,
              bottom: 0,
              backgroundColor: colors.bg,
              borderRight: `2px solid ${colors.bar}`,
              zIndex: 0,
            }}
          />
          <span
            style={{
              fontSize: 'clamp(0.85rem, 3.3vw, 0.98rem)',
              fontWeight: 700,
              color: '#f8fafc',
              zIndex: 1,
              minWidth: 0,
              flex: 1,
              textAlign: 'left',
              lineHeight: 1.2,
              overflowWrap: 'break-word',
            }}
          >
            {item.title}
          </span>
          <span
            ref={countRef}
            style={{
              fontSize: 'clamp(0.85rem, 3.3vw, 1.05rem)',
              fontWeight: 800,
              color: colors.text,
              fontVariantNumeric: 'tabular-nums',
              zIndex: 1,
              flexShrink: 0,
              textAlign: 'right',
              whiteSpace: 'nowrap',
            }}
          >
            {isRevealed ? finalLabel : ''}
          </span>
        </div>
      </motion.div>
    </Reorder.Item>
  );
}
