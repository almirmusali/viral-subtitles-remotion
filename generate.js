#!/usr/bin/env node
/* ═══════════════════════════════════════════════════════════════
   Viral Subtitles — generate.js
   Полный пайплайн: видео → Whisper → Remotion → MP4 с субтитрами

   Использование:
     node generate.js --input video.mp4 --lang ru --words 2
     node generate.js --input video.mp4 --lang en --words 1 --model large-v3
     node generate.js --input video.mp4 --api-key sk-... --lang id
═══════════════════════════════════════════════════════════════ */

const { execSync, spawn }  = require('child_process');
const { existsSync, mkdirSync, writeFileSync, readFileSync, unlinkSync } = require('fs');
const path  = require('path');
const os    = require('os');
const { whisperPrompt } = require('./whisper-dict.cjs');

// Prefer ffmpeg-full (has libass) over stock ffmpeg
const FFMPEG_FULL_DIR = '/usr/local/opt/ffmpeg-full/bin';
const FFMPEG  = existsSync(`${FFMPEG_FULL_DIR}/ffmpeg`)  ? `${FFMPEG_FULL_DIR}/ffmpeg`  : 'ffmpeg';
const FFPROBE = existsSync(`${FFMPEG_FULL_DIR}/ffprobe`) ? `${FFMPEG_FULL_DIR}/ffprobe` : 'ffprobe';

// ── Парсинг аргументов командной строки ──────────────────────────
function parseArgs() {
  const args = process.argv.slice(2);
  const opts = {
    input:      null,
    output:     null,
    lang:       'ru',
    model:      'medium',
    words:      2,
    apiKey:     null,
    style: {
      textColor:      '#FFFFFF',
      highlightColor: '#FFE600',
      strokeColor:    '#000000',
      strokeWidth:    8,
      fontSize:       110,
      fontFamily:     'Impact, Arial Black, sans-serif',
    },
  };

  for (let i = 0; i < args.length; i++) {
    switch (args[i]) {
      case '--input':  case '-i': opts.input   = args[++i]; break;
      case '--output': case '-o': opts.output  = args[++i]; break;
      case '--lang':   case '-l': opts.lang    = args[++i]; break;
      case '--model':  case '-m': opts.model   = args[++i]; break;
      case '--words':  case '-w': opts.words   = parseInt(args[++i]); break;
      case '--api-key':           opts.apiKey  = args[++i]; break;
      case '--color':             opts.style.textColor      = args[++i]; break;
      case '--highlight':         opts.style.highlightColor = args[++i]; break;
      case '--stroke':            opts.style.strokeColor    = args[++i]; break;
      case '--font-size':         opts.style.fontSize       = parseInt(args[++i]); break;
    }
  }

  if (!opts.input) {
    console.error('❌ Укажите входной файл: node generate.js --input video.mp4');
    process.exit(1);
  }

  if (!opts.output) {
    const ext  = path.extname(opts.input);
    const base = path.basename(opts.input, ext);
    opts.output = path.join(path.dirname(opts.input), base + '_subtitled.mp4');
  }

  return opts;
}

// ── Шаг 1: Извлечение аудио через ffmpeg ─────────────────────────
function extractAudio(videoPath) {
  console.log('\n🎵 Шаг 1/4: Извлечение аудио...');
  const wavPath = path.join(os.tmpdir(), `viral_${Date.now()}.wav`);

  execSync(
    `"${FFMPEG}" -y -i "${videoPath}" -vn -acodec pcm_s16le -ar 16000 -ac 1 "${wavPath}"`,
    { stdio: 'pipe' }
  );

  console.log(`   ✅ Аудио: ${wavPath}`);
  return wavPath;
}

// ── Шаг 2: Распознавание речи через faster-whisper ───────────────
function transcribeLocal(wavPath, opts) {
  console.log(`\n🧠 Шаг 2/4: Распознавание (faster-whisper, модель: ${opts.model})...`);
  console.log('   ⏳ Первый запуск может занять несколько минут (скачивание модели)');

  const outPath = wavPath + '_words.json';
  const lang    = opts.lang === 'auto' ? 'None' : `"${opts.lang}"`;
  // Личный словарь имён и терминов (~/.config/whisper/dictionary.txt):
  // whisper перестаёт коверкать названия проектов, людей и инструментов.
  const prompt  = whisperPrompt(__dirname);
  const promptPy = prompt ? JSON.stringify(prompt) : 'None';

  const pyScript = `
import sys, json
from faster_whisper import WhisperModel

model = WhisperModel("${opts.model}", device="cpu", compute_type="int8")
segs, info = model.transcribe(
    "${wavPath.replace(/\\/g, '/')}",
    language=${lang},
    word_timestamps=True,
    beam_size=5,
    initial_prompt=${promptPy}
)
words = []
seg_count = 0
for seg in segs:
    seg_count += 1
    sys.stderr.write(f"\\rСегмент {seg_count}... ")
    sys.stderr.flush()
    if seg.words:
        for w in seg.words:
            words.append({"word": w.word.strip(), "start": round(w.start, 3), "end": round(w.end, 3)})

result = {"words": words, "language": info.language, "probability": round(info.language_probability, 3)}
with open("${outPath.replace(/\\/g, '/')}", "w", encoding="utf-8") as f:
    json.dump(result, f, ensure_ascii=False)
sys.stderr.write(f"\\n")
print(f"OK:{len(words)}")
`;

  const result = execSync(`python3 -c '${pyScript.replace(/'/g, "'\\''")}'`, {
    encoding: 'utf8',
    stdio:    ['pipe', 'pipe', 'inherit'],
    timeout:  300000, // 5 минут
  });

  const count  = parseInt(result.trim().replace('OK:', ''));
  const data   = JSON.parse(readFileSync(outPath, 'utf8'));

  try { unlinkSync(outPath); } catch(e) {}

  console.log(`   ✅ Распознано слов: ${count} | Язык: ${data.language} (${Math.round(data.probability*100)}%)`);
  return data.words;
}

// ── Шаг 3: Рендер субтитров через Remotion ───────────────────────
function renderWithRemotion(videoPath, wordTimings, opts) {
  console.log('\n🎬 Шаг 3/4: Рендер субтитров (Remotion)...');

  // Записываем данные в temp JSON (Remotion читает через inputProps)
  const propsPath = path.join(os.tmpdir(), `viral_props_${Date.now()}.json`);
  const props = {
    videoSrc:      videoPath,
    wordTimings,
    wordsPerGroup: opts.words,
    style:         opts.style,
  };
  writeFileSync(propsPath, JSON.stringify(props));

  // Путь к remotion CLI
  const remotionBin = path.join(__dirname, 'node_modules', '.bin', 'remotion');
  if (!existsSync(remotionBin)) {
    throw new Error('remotion не установлен. Запустите: npm install');
  }

  // Получаем длительность видео через ffprobe
  let duration = 10;
  try {
    const probe = execSync(
      `"${FFPROBE}" -v quiet -print_format json -show_streams "${videoPath}"`,
      { encoding: 'utf8' }
    );
    const streams = JSON.parse(probe).streams;
    const video   = streams.find(s => s.codec_type === 'video');
    if (video && video.duration) duration = parseFloat(video.duration);
  } catch(e) {}

  const fps            = 30;
  const durationFrames = Math.ceil(duration * fps);
  const subtitlesOut   = path.join(os.tmpdir(), `viral_subs_${Date.now()}.mp4`);

  // Рендерим субтитры как прозрачное видео (без фона)
  const renderCmd = [
    remotionBin, 'render',
    'src/index.js',
    'SubtitleVideo',
    subtitlesOut,
    `--props="${propsPath}"`,
    `--frames=0-${durationFrames - 1}`,
    '--codec=prores',  // ProRes поддерживает alpha-канал
    '--image-format=png',
    '--concurrency=4',
    '--log=verbose',
  ].join(' ');

  try {
    execSync(renderCmd, { cwd: __dirname, stdio: 'inherit', timeout: 600000 });
  } catch(e) {
    // Если ProRes не поддерживается — пробуем без alpha (с чёрным фоном)
    console.log('   ⚠️ Пробуем рендер без прозрачности...');
    const renderCmd2 = [
      remotionBin, 'render',
      'src/index.js',
      'SubtitleVideo',
      subtitlesOut,
      `--props="${propsPath}"`,
      `--frames=0-${durationFrames - 1}`,
      '--codec=h264',
      '--concurrency=4',
    ].join(' ');
    execSync(renderCmd2, { cwd: __dirname, stdio: 'inherit', timeout: 600000 });
  }

  try { unlinkSync(propsPath); } catch(e) {}
  console.log(`   ✅ Remotion рендер: ${subtitlesOut}`);
  return subtitlesOut;
}

// ── Шаг 4: Наложить субтитры на оригинальное видео ───────────────
function compositeVideo(originalVideo, subtitlesVideo, outputPath) {
  console.log('\n🔀 Шаг 4/4: Наложение субтитров на видео...');

  // Если субтитры с alpha: overlay поверх оригинала
  // Если без alpha: scale субтитры и overlay с colorkey
  const cmd = [
    `"${FFMPEG}" -y`,
    `-i "${originalVideo}"`,
    `-i "${subtitlesVideo}"`,
    '-filter_complex "[0:v][1:v]overlay=0:0"',
    '-c:v libx264 -preset fast -crf 18',
    '-c:a copy',
    `"${outputPath}"`,
  ].join(' ');

  execSync(cmd, { stdio: 'pipe' });

  try { unlinkSync(subtitlesVideo); } catch(e) {}
  console.log(`   ✅ Готово: ${outputPath}`);
}

// ── Альтернативный путь: ASS субтитры (если Remotion не сработал) ─
function generateASS(wordTimings, opts) {
  console.log('\n📝 Генерация ASS субтитров...');

  function toASS(s) {
    const h   = Math.floor(s / 3600);
    const m   = Math.floor((s % 3600) / 60);
    const sec = Math.floor(s % 60);
    const cs  = Math.floor((s % 1) * 100);
    return `${h}:${String(m).padStart(2,'0')}:${String(sec).padStart(2,'0')}.${String(cs).padStart(2,'0')}`;
  }

  const hexToAss = (hex) => {
    hex = hex.replace('#', '');
    // ASS цвет: &H00BBGGRR (обратный порядок)
    return `&H00${hex.slice(4,6)}${hex.slice(2,4)}${hex.slice(0,2)}`;
  };

  const style   = opts.style;
  const primaryColor = hexToAss(style.highlightColor);
  const textColor    = hexToAss(style.textColor);
  const strokeColor  = hexToAss(style.strokeColor);

  let ass = `[Script Info]
ScriptType: v4.00+
PlayResX: 1080
PlayResY: 1920
WrapStyle: 1

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Default,${style.fontFamily.split(',')[0].trim()},${style.fontSize},${textColor},${primaryColor},${strokeColor},&H80000000,-1,0,0,0,100,100,0,0,1,${style.strokeWidth},3,2,50,50,280,1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
`;

  // Группируем слова
  const groups = [];
  for (let i = 0; i < wordTimings.length; i += opts.words) {
    const chunk = wordTimings.slice(i, i + opts.words);
    groups.push({ words: chunk, start: chunk[0].start, end: chunk[chunk.length-1].end });
  }

  groups.forEach(group => {
    // Karaoke: каждое слово подсвечивается в своё время
    // {\k<сотые доли секунды>}слово
    let karaokeText = '';
    group.words.forEach((w, i) => {
      const dur = Math.round((w.end - w.start) * 100);
      karaokeText += `{\\kf${dur}}${w.word}`;
      if (i < group.words.length - 1) karaokeText += ' ';
    });

    // Pop-анимация: scale 80→120→100 за первые 150мс
    const popAnim = '{\\fscx80\\fscy80\\t(0,150,\\fscx120\\fscy120)\\t(150,250,\\fscx100\\fscy100)}';

    ass += `Dialogue: 0,${toASS(group.start)},${toASS(group.end)},Default,,0,0,0,,${popAnim}${karaokeText}\n`;
  });

  const assPath = path.join(os.tmpdir(), `viral_${Date.now()}.ass`);
  writeFileSync(assPath, ass, 'utf8');
  console.log(`   ✅ ASS: ${assPath}`);
  return assPath;
}

function burnASSSubtitles(videoPath, assPath, outputPath) {
  console.log('\n🔥 Вжигание ASS субтитров в видео...');

  // Копируем ASS в простой путь без спецсимволов, чтобы избежать проблем с экранированием
  const simpleAssPath = path.join(os.tmpdir(), 'viral_burn.ass');
  const { copyFileSync } = require('fs');
  try { copyFileSync(assPath, simpleAssPath); } catch(e) {}

  // Экранируем только обратные слеши и двоеточия для libass фильтра
  const escapedPath = simpleAssPath.replace(/\\/g, '/').replace(/:/g, '\\:');

  const { spawnSync } = require('child_process');
  const result = spawnSync(FFMPEG, [
    '-y',
    '-i', videoPath,
    '-vf', `ass=${escapedPath}`,
    '-c:v', 'libx264',
    '-preset', 'fast',
    '-crf', '18',
    '-c:a', 'copy',
    outputPath,
  ], { stdio: 'inherit' });

  try { unlinkSync(assPath); } catch(e) {}
  try { unlinkSync(simpleAssPath); } catch(e) {}

  if (result.status !== 0) {
    throw new Error(`ffmpeg завершился с кодом ${result.status}`);
  }
  console.log(`   ✅ Готово: ${outputPath}`);
}

// ── Главная функция ───────────────────────────────────────────────
async function main() {
  const opts = parseArgs();

  console.log('⚡ Viral Subtitles Generator');
  console.log('═'.repeat(50));
  console.log(`   Входной файл: ${opts.input}`);
  console.log(`   Выходной файл: ${opts.output}`);
  console.log(`   Язык: ${opts.lang} | Модель: ${opts.model} | Слов/группе: ${opts.words}`);

  if (!existsSync(opts.input)) {
    console.error(`❌ Файл не найден: ${opts.input}`);
    process.exit(1);
  }

  const startTime = Date.now();

  try {
    // Шаг 1: Извлекаем аудио
    const wavPath = extractAudio(opts.input);

    // Шаг 2: Транскрибируем
    const wordTimings = transcribeLocal(wavPath, opts);
    try { unlinkSync(wavPath); } catch(e) {}

    if (wordTimings.length === 0) {
      console.error('❌ Whisper не распознал ни одного слова. Проверьте аудио.');
      process.exit(1);
    }

    // Шаг 3+4: ASS субтитры через ffmpeg-full (libass)
    console.log('\n🎬 Шаг 3/4: Генерация ASS субтитров с анимацией...');
    const assPath = generateASS(wordTimings, opts);
    burnASSSubtitles(opts.input, assPath, opts.output);

    const elapsed = ((Date.now() - startTime) / 1000).toFixed(1);
    console.log('\n' + '═'.repeat(50));
    console.log(`🎉 Готово за ${elapsed}с!`);
    console.log(`📁 Файл: ${opts.output}`);
    console.log(`🖥️  Открыть: open "${opts.output}"`);

  } catch(e) {
    console.error('\n❌ Ошибка:', e.message);
    process.exit(1);
  }
}

main();
