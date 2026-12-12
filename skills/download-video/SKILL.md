---
name: download-video
description: Download a TikTok or Instagram video (reel, post, story link) into ~/Downloads/ from just its link. Use when the user pastes a tiktok.com / vm.tiktok.com / instagram.com link or says "نزّل الفيديو ده", "حمّل", "download this video".
---

# Download a TikTok / Instagram video

1. Take every TikTok / Instagram link from the message.
2. From the repo root run `bash setup.sh --run download-video <url> [url ...]` on Mac or
   `.\setup.cmd --run download-video <url> [url ...]` in Windows PowerShell.
3. Report the saved path(s) it prints (`~/Downloads/YYYY-MM-DD-<site>-<account>-<id>.<ext>`).
4. If the platform requires a signed-in session, confirm which browser the user wants to use,
   then retry with `--cookies <browser>` before the URL.
   Never ask for passwords; cookies are read from the browser locally.

Notes
- Best quality MP4. TikTok: the no-watermark stream when the platform offers it.
- The platform installer supplies yt-dlp and FFmpeg.
- Use downloads only as edit material or reference the team has the right to use. Do not re-post
  other people's videos.
