#!/usr/bin/env python3
"""
Subtitle renderer using Pillow — no libass required.
Reads video frames from ffmpeg stdin, composites subtitle text, outputs to stdout.

Usage:
  python3 render_subs.py groups.json <width> <height> <fps> <input_video> <output_video>
"""

import sys, json, subprocess, struct, zlib
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont
import os, tempfile, math

def load_font(size, bold=False):
    """Try to load Impact or fallback fonts."""
    candidates = [
        '/System/Library/Fonts/Supplemental/Impact.ttf',
        '/Library/Fonts/Impact.ttf',
        '/usr/share/fonts/truetype/msttcorefonts/Impact.ttf',
        # Arial Black
        '/System/Library/Fonts/Supplemental/Arial Black.ttf',
        '/Library/Fonts/Arial Black.ttf',
    ]
    for path in candidates:
        if os.path.exists(path):
            try:
                return ImageFont.truetype(path, size)
            except:
                pass
    # Default fallback
    try:
        return ImageFont.truetype('/System/Library/Fonts/Helvetica.ttc', size)
    except:
        return ImageFont.load_default()

def hex_to_rgb(hex_color, default=(255,255,255)):
    """Convert #RRGGBB to (R,G,B)."""
    try:
        h = hex_color.lstrip('#')
        return tuple(int(h[i:i+2], 16) for i in (0, 2, 4))
    except:
        return default

def draw_stroke_text(draw, pos, text, font, text_color, stroke_color, stroke_width):
    """Draw text with thick stroke."""
    x, y = pos
    sw = stroke_width
    # Draw stroke (8 directions)
    for dx in range(-sw, sw+1):
        for dy in range(-sw, sw+1):
            if dx == 0 and dy == 0:
                continue
            dist = math.sqrt(dx*dx + dy*dy)
            if dist <= sw:
                draw.text((x+dx, y+dy), text, font=font, fill=stroke_color)
    # Draw main text
    draw.text((x, y), text, font=font, fill=text_color)

def render_subtitle_overlay(width, height, fps, groups, style, input_video, output_path):
    """
    Main renderer: generate subtitle frames and overlay on video.
    Strategy: for each subtitle group, generate a PNG overlay,
    then use ffmpeg filter_complex to composite at the right time range.
    """
    font_size = style.get('fontSize', 110)
    text_color = hex_to_rgb(style.get('textColor', '#FFFFFF'))
    highlight_color = hex_to_rgb(style.get('highlightColor', '#FFE600'))
    stroke_color = hex_to_rgb(style.get('strokeColor', '#000000'))
    stroke_width = style.get('strokeWidth', 8)

    font = load_font(font_size, bold=True)
    font_highlight = load_font(int(font_size * 1.18), bold=True)

    # For each group, create frames at key animation points
    # We'll generate an overlay video with all subtitle frames

    # Get video duration
    probe = subprocess.run(
        ['ffprobe', '-v', 'quiet', '-print_format', 'json', '-show_streams', input_video],
        capture_output=True, text=True
    )
    probe_data = json.loads(probe.stdout)
    video_stream = next((s for s in probe_data['streams'] if s['codec_type'] == 'video'), None)
    duration = float(video_stream.get('duration', 10))
    actual_fps = eval(video_stream.get('r_frame_rate', '30/1'))
    total_frames = int(math.ceil(duration * actual_fps))

    print(f"   Video: {width}x{height} @ {actual_fps}fps, {total_frames} frames", file=sys.stderr)
    print(f"   Rendering subtitle frames...", file=sys.stderr)

    # Create temp directory for overlay frames
    tmpdir = tempfile.mkdtemp(prefix='viral_subs_')

    try:
        # Generate one overlay PNG per subtitle group (for performance)
        # Each PNG is RGBA with transparent background
        overlay_specs = []

        for gi, group in enumerate(groups):
            start_frame = int(group['start'] * actual_fps)
            end_frame = int(group['end'] * actual_fps)
            words = group['words']

            # Build karaoke frames: 1 image per word-change
            keyframes = []

            # Frame at group start (all words, first word highlighted)
            for wi, active_word in enumerate(words):
                word_start_frame = int(active_word['start'] * actual_fps)
                word_end_frame = int(active_word['end'] * actual_fps)

                # Build the text layout
                img = Image.new('RGBA', (width, height), (0, 0, 0, 0))
                draw = ImageDraw.Draw(img)

                # Calculate total text width to center
                parts = []
                for j, w in enumerate(words):
                    is_active = (j == wi)
                    f = font_highlight if is_active else font
                    color = highlight_color if is_active else text_color
                    text = w['word']
                    try:
                        bbox = draw.textbbox((0, 0), text, font=f)
                        tw = bbox[2] - bbox[0]
                    except:
                        tw = len(text) * font_size * 0.6
                    parts.append({'text': text, 'font': f, 'color': color, 'width': tw, 'is_active': is_active})

                # Space between words
                space_w = font_size * 0.3
                total_w = sum(p['width'] for p in parts) + space_w * (len(parts) - 1)

                # Vertical center position (70% down for vertical video)
                cx = width / 2
                cy = height * 0.70

                x_start = cx - total_w / 2
                x = x_start

                max_h = 0
                for p in parts:
                    try:
                        bbox = draw.textbbox((0, 0), p['text'], font=p['font'])
                        ph = bbox[3] - bbox[1]
                    except:
                        ph = font_size
                    max_h = max(max_h, ph)

                y = cy - max_h / 2

                for pi, p in enumerate(parts):
                    try:
                        bbox = draw.textbbox((0, 0), p['text'], font=p['font'])
                        ph = bbox[3] - bbox[1]
                    except:
                        ph = font_size

                    draw_stroke_text(
                        draw, (x, y + (max_h - ph)/2),
                        p['text'], p['font'],
                        p['color'] + (255,),
                        stroke_color + (255,),
                        stroke_width
                    )
                    x += p['width'] + space_w

                # Save this keyframe
                frame_path = os.path.join(tmpdir, f'g{gi:04d}_w{wi:04d}.png')
                img.save(frame_path, 'PNG')
                keyframes.append({
                    'path': frame_path,
                    'start_frame': word_start_frame,
                    'end_frame': word_end_frame,
                })

            overlay_specs.append({
                'keyframes': keyframes,
                'group_start': start_frame,
                'group_end': end_frame,
            })

        print(f"   Generated {sum(len(g['keyframes']) for g in overlay_specs)} overlay images", file=sys.stderr)

        # Now build ffmpeg command with filter_complex
        # For each keyframe, add it as an input and overlay at specific time
        # This can get complex with many inputs, so let's use a simpler approach:
        # Generate a full overlay video (same duration as source) frame by frame

        # Build frame index: for each frame, which overlay PNG to use
        frame_map = {}
        for spec in overlay_specs:
            for kf in spec['keyframes']:
                for f in range(kf['start_frame'], min(kf['end_frame'], total_frames)):
                    frame_map[f] = kf['path']

        # Create overlay video by piping PNGs to ffmpeg
        # Use a transparent frame for frames with no subtitle
        blank_path = os.path.join(tmpdir, 'blank.png')
        blank = Image.new('RGBA', (width, height), (0, 0, 0, 0))
        blank.save(blank_path, 'PNG')

        print(f"   Building overlay video...", file=sys.stderr)

        # Write frame list file for ffmpeg concat
        frame_list_path = os.path.join(tmpdir, 'frames.txt')
        with open(frame_list_path, 'w') as fl:
            current_png = None
            current_start = 0

            for fi in range(total_frames + 1):
                new_png = frame_map.get(fi, blank_path)
                if new_png != current_png:
                    if current_png is not None and fi > current_start:
                        duration_sec = (fi - current_start) / actual_fps
                        fl.write(f"file '{current_png}'\n")
                        fl.write(f"duration {duration_sec:.6f}\n")
                    current_png = new_png
                    current_start = fi
            # Last frame
            if current_png is not None:
                fl.write(f"file '{current_png}'\n")
                fl.write(f"duration {1/actual_fps:.6f}\n")

        # Generate overlay video (RGBA → use mov/qtrle for alpha support)
        overlay_video = os.path.join(tmpdir, 'overlay.mov')
        subprocess.run([
            'ffmpeg', '-y',
            '-f', 'concat', '-safe', '0', '-i', frame_list_path,
            '-c:v', 'qtrle',
            '-r', str(actual_fps),
            overlay_video
        ], check=True, capture_output=True)

        print(f"   Compositing final video...", file=sys.stderr)

        # Composite: overlay on original video
        subprocess.run([
            'ffmpeg', '-y',
            '-i', input_video,
            '-i', overlay_video,
            '-filter_complex', '[0:v][1:v]overlay=0:0:format=auto',
            '-c:v', 'libx264', '-preset', 'fast', '-crf', '18',
            '-c:a', 'copy',
            output_path
        ], check=True)

        print(f"   ✅ Done: {output_path}", file=sys.stderr)
        return True

    finally:
        # Cleanup temp files
        import shutil
        try:
            shutil.rmtree(tmpdir)
        except:
            pass

if __name__ == '__main__':
    if len(sys.argv) < 7:
        print("Usage: render_subs.py groups.json width height fps input_video output_video")
        sys.exit(1)

    groups_path = sys.argv[1]
    width = int(sys.argv[2])
    height = int(sys.argv[3])
    fps = float(sys.argv[4])
    input_video = sys.argv[5]
    output_path = sys.argv[6]

    with open(groups_path) as f:
        data = json.load(f)

    groups = data['groups']
    style = data['style']

    success = render_subtitle_overlay(width, height, fps, groups, style, input_video, output_path)
    sys.exit(0 if success else 1)
