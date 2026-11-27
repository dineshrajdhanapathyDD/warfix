# Demo video pipeline

Builds the demo video from three parts: narration from Amazon Polly, a recording of the live dashboard from Playwright, and the final file from ffmpeg. The script for the voice is [`narration.json`](narration.json).

```powershell
cd video
npm install                 # playwright and ffmpeg-static stay in this folder, not in the main project
node make-audio.mjs         # Amazon Polly: one clip per scene, measures each clip's real length
node record.mjs             # records the live site, places each clip on the same clock, writes out/warfix-demo.mp4 and .srt
node measure-sync.mjs       # optional: how far the picture is from the audio at each scene change
```

- **Needs** AWS credentials with `polly:SynthesizeSpeech` (about 1,900 characters per run) and network access to the live site.
- **Output** goes to `video/out/`, which is not committed. The video is a build product, not source.
- **Clock.** The picture comes from Chrome's screencast, where every frame has its own timestamp. Playwright's built-in `recordVideo` does not keep a steady clock, and audio placed from wall-clock times drifted by up to about 4 seconds. With the screencast the offset at each scene change is 0.04 to 0.39 seconds.
- **Captions** (`warfix-demo.srt`) are generated from the same script for upload.
- **Re-recording** is safe to repeat: it reads the live dashboard and changes nothing in AWS.
