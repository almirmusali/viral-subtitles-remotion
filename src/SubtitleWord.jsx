// SubtitleWord.jsx
// Один субтитр-группа с pop-анимацией появления и karaoke-подсветкой

import { useCurrentFrame, useVideoConfig, interpolate, spring } from 'remotion';

/**
 * Анимированный субтитр с pop-эффектом
 * props:
 *   words      — массив [{word, start, end}] внутри группы
 *   startFrame — фрейм появления группы
 *   endFrame   — фрейм исчезновения
 *   style      — { textColor, highlightColor, strokeColor, strokeWidth, fontSize, fontFamily }
 */
export const SubtitleWord = ({ words, startFrame, endFrame, style }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  // Не показываем вне диапазона
  if (frame < startFrame || frame >= endFrame) return null;

  const localFrame = frame - startFrame;
  const duration   = endFrame - startFrame;

  // ── Pop-анимация появления (scale 0 → 120% → 100%) ──────────────
  const scaleIn = spring({
    frame: localFrame,
    fps,
    config: { damping: 10, stiffness: 300, mass: 0.5 },
    durationInFrames: Math.min(12, Math.floor(duration * 0.4)),
  });
  const scale = interpolate(scaleIn, [0, 1], [0.3, 1], { extrapolateRight: 'clamp' });

  // ── Fade-out в конце ─────────────────────────────────────────────
  const fadeOutStart = duration - Math.min(6, Math.floor(duration * 0.2));
  const opacity = interpolate(
    localFrame,
    [0, 3, fadeOutStart, duration],
    [0, 1, 1, 0],
    { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' }
  );

  const {
    textColor      = '#FFFFFF',
    highlightColor = '#FFE600',
    strokeColor    = '#000000',
    strokeWidth    = 8,
    fontSize       = 110,
    fontFamily     = 'Impact, Arial Black, sans-serif',
  } = style || {};

  return (
    <div
      style={{
        position:  'absolute',
        bottom:    '18%',
        left:      0,
        right:     0,
        display:   'flex',
        flexWrap:  'wrap',
        justifyContent: 'center',
        alignItems:     'center',
        gap:       '0.15em',
        transform: `scale(${scale})`,
        opacity,
        textAlign: 'center',
        padding:   '0 5%',
      }}
    >
      {words.map((wordObj, i) => {
        // Определяем активное слово (karaoke)
        const wordStartFrame = Math.round(wordObj.start * fps);
        const wordEndFrame   = Math.round(wordObj.end   * fps);
        const isActive       = frame >= wordStartFrame && frame < wordEndFrame;

        // Pop-эффект на активное слово
        const wordLocalFrame = Math.max(0, frame - wordStartFrame);
        const wordPop = isActive
          ? spring({
              frame: wordLocalFrame,
              fps,
              config: { damping: 12, stiffness: 400, mass: 0.4 },
              durationInFrames: 8,
            })
          : 0;
        const wordScale = isActive
          ? interpolate(wordPop, [0, 1], [1.0, 1.18], { extrapolateRight: 'clamp' })
          : 1;

        const color = isActive ? highlightColor : textColor;

        return (
          <span
            key={i}
            style={{
              display:    'inline-block',
              fontFamily,
              fontSize:   `${fontSize}px`,
              fontWeight: 900,
              color,
              transform:  `scale(${wordScale})`,
              transformOrigin: 'center bottom',
              lineHeight: 1.1,
              // Обводка через text-shadow
              textShadow: strokeWidth > 0
                ? [
                    // 8-направленная обводка
                    ...Array.from({ length: 8 }, (_, k) => {
                      const angle = (k / 8) * Math.PI * 2;
                      const dx = Math.cos(angle) * strokeWidth;
                      const dy = Math.sin(angle) * strokeWidth;
                      return `${dx}px ${dy}px 0 ${strokeColor}`;
                    }),
                    // Дополнительная тень для глубины
                    `0 ${strokeWidth * 1.5}px ${strokeWidth * 2}px rgba(0,0,0,0.6)`,
                  ].join(', ')
                : 'none',
              // Плавный переход цвета при karaoke
              transition: 'color 0.08s ease',
            }}
          >
            {wordObj.word}
          </span>
        );
      })}
    </div>
  );
};
