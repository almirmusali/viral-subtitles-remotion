// SubtitleVideo.jsx
// Главная Remotion-композиция: видео + все субтитры

import { AbsoluteFill, Video, useVideoConfig, staticFile } from 'remotion';
import { SubtitleWord } from './SubtitleWord';

/**
 * Разбивает word-level массив на группы по N слов
 */
function groupWords(words, wordsPerGroup = 2) {
  const groups = [];
  for (let i = 0; i < words.length; i += wordsPerGroup) {
    const chunk = words.slice(i, i + wordsPerGroup);
    groups.push({
      words: chunk,
      start: chunk[0].start,
      end:   chunk[chunk.length - 1].end,
    });
  }
  return groups;
}

export const SubtitleVideo = ({
  // Путь к видеофайлу (относительно public/ или абсолютный)
  videoSrc,
  // Word-level таймкоды от Whisper: [{word, start, end}]
  wordTimings,
  // Количество слов в одной группе субтитра
  wordsPerGroup = 2,
  // Настройки стиля
  style = {},
}) => {
  const { fps } = useVideoConfig();

  // Группируем слова
  const groups = groupWords(wordTimings || [], wordsPerGroup);

  return (
    <AbsoluteFill style={{ backgroundColor: '#000' }}>

      {/* Оригинальное видео */}
      {videoSrc && (
        <Video
          src={videoSrc}
          style={{ width: '100%', height: '100%', objectFit: 'cover' }}
        />
      )}

      {/* Субтитры — каждая группа независимо */}
      {groups.map((group, i) => {
        const startFrame = Math.round(group.start * fps);
        const endFrame   = Math.round(group.end   * fps);

        return (
          <SubtitleWord
            key={i}
            words={group.words.map(w => ({
              ...w,
              // Конвертируем абсолютные start/end слов в абсолютные фреймы
              // SubtitleWord сам сравнивает с useCurrentFrame()
            }))}
            startFrame={startFrame}
            endFrame={endFrame}
            style={style}
          />
        );
      })}

    </AbsoluteFill>
  );
};
