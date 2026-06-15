# ⚡ Viral Subtitles — Remotion Renderer

Полностью автоматический генератор анимированных субтитров для вертикального видео.  
**Не нужен Premiere Pro. Не нужен After Effects.**

## Пайплайн

```
Ваше видео
    ↓
ffmpeg → извлечь аудио
    ↓
faster-whisper → word-level таймкоды
    ↓
Remotion → рендер субтитров с pop-анимацией
    ↓
ffmpeg → наложить на оригинал
    ↓
Готовый MP4 ⚡
```

## Быстрый старт

```bash
npm install
node generate.js --input video.mp4 --lang ru
```

## Все параметры

```bash
node generate.js \
  --input    video.mp4       # входное видео
  --output   out.mp4         # выходной файл (по умолчанию: video_subtitled.mp4)
  --lang     ru              # язык: ru | en | id | auto
  --model    medium          # модель: tiny | base | small | medium | large-v3
  --words    2               # слов в одной группе субтитра (1-4)
  --color    "#FFFFFF"       # цвет текста
  --highlight "#FFE600"      # цвет активного слова (karaoke)
  --stroke   "#000000"       # цвет обводки
  --font-size 110            # размер шрифта
```

## Примеры

```bash
# Русский контент, стиль Hormozi (2 слова, жёлтый highlight)
node generate.js -i video.mp4 -l ru -w 2

# TikTok английский, одно слово на экране
node generate.js -i video.mp4 -l en -w 1 --model large-v3

# Индонезийский, 3 слова, синий highlight
node generate.js -i video.mp4 -l id -w 3 --highlight "#00AAFF"
```

## Анимации

- **Pop** — появление через scale 30%→120%→100% (spring-анимация)
- **Karaoke** — активное слово подсвечивается в реальном времени + scale 100%→118%
- **Fade** — плавное исчезновение в конце группы

## Требования

| | |
|---|---|
| Node.js | 18+ |
| ffmpeg | установлен в PATH |
| Python 3.9+ | с faster-whisper |

```bash
brew install ffmpeg
pip install faster-whisper
```

## Структура

```
src/
  SubtitleWord.jsx   — компонент одного субтитра с pop+karaoke
  SubtitleVideo.jsx  — главная Remotion-композиция
  Root.jsx           — регистрация композиций
  index.js           — точка входа
generate.js          — CLI пайплайн
remotion.config.js   — конфигурация рендера
```
