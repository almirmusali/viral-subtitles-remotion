// Root.jsx — регистрация Remotion-композиций

import { Composition } from 'remotion';
import { SubtitleVideo } from './SubtitleVideo';

// Тестовые данные (заменяются реальными из generate.js)
const TEST_WORDS = [
  { word: 'Просто',       start: 0.00, end: 0.50 },
  { word: 'делай',        start: 0.50, end: 0.90 },
  { word: 'это',          start: 0.90, end: 1.20 },
  { word: 'каждый',       start: 1.20, end: 1.60 },
  { word: 'день',         start: 1.60, end: 2.00 },
  { word: 'результат',    start: 2.20, end: 2.80 },
  { word: 'придёт',       start: 2.80, end: 3.20 },
  { word: 'обязательно',  start: 3.20, end: 3.90 },
];

const STYLE = {
  textColor:      '#FFFFFF',
  highlightColor: '#FFE600',
  strokeColor:    '#000000',
  strokeWidth:    8,
  fontSize:       110,
  fontFamily:     'Impact, Arial Black, sans-serif',
};

export const RemotionRoot = () => (
  <>
    {/* Превью субтитров без видео (для разработки) */}
    <Composition
      id="SubtitlePreview"
      component={SubtitleVideo}
      durationInFrames={120}
      fps={30}
      width={1080}
      height={1920}
      defaultProps={{
        videoSrc:     null,
        wordTimings:  TEST_WORDS,
        wordsPerGroup: 2,
        style:        STYLE,
      }}
    />

    {/* Полная композиция с видео */}
    <Composition
      id="SubtitleVideo"
      component={SubtitleVideo}
      durationInFrames={300}
      fps={30}
      width={1080}
      height={1920}
      defaultProps={{
        videoSrc:     null,
        wordTimings:  TEST_WORDS,
        wordsPerGroup: 2,
        style:        STYLE,
      }}
    />
  </>
);
