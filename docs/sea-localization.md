# SEA localization
16 UI locales: vi, th, fil, ms added. Vietnamese 62 dialogue lines, same keys as ja/en. Native iOS and browser system voice fallback if available; bundled MP3 preferred. To generate the production Vietnamese MP3 assets: `pip install edge-tts numpy`, install ffmpeg, run `python3 tools/gen_voices.py vi`, then `npm run www` and `npm test`. Native voice fallback depends on installed system voices; verify on actual devices. Other three languages use English character audio and matching English speech bubbles, as before for non-Japanese languages. Do not release until native playback and regression tests have passed.

## Build 12 release gate
- `npm run voices:vi` generates missing Vietnamese MP3 assets using the existing JA/EN generator, verifies all 186 clips and writes tools/build12-vi-voices-report.json. Existing JA/EN clips are not changed.
- `npm test` on CI prepares audio first; `npm run www:release` also prepares audio before packaging. Missing or invalid clips cause the build to fail. Both jobs of the existing iOS workflow can run this without editing workflow permissions. The release uses the existing two voice profiles with Vietnamese voice IDs, 24kHz mono, 32 kbps, -17 LUFS target.
- iOS workflow: select feat/sea-localization-vi, confirm jp.signlink.KachiCatch, Build 12, upload_to_testflight true only after licensing and regression review. Existing marketing version remains 1.0.2. The release runner may require access to the TTS endpoint; no generated audio or TestFlight upload is implied by this commit.
- Added all-stage hint regression: cached principal-line responses are used on the matching path to prevent random deep-stage hint divergence. Off-path behavior is unchanged.
- Browser/device layout and listening QA are required; verify all 16 locales, Vietnamese 62 dialogue files, voice toggle, background/resume and purchase restoration. Native speaker review and permission to distribute the generated speech assets are release checks.

Short clips (<450 ms) are assessed by true peak when integrated LUFS is undefined. The report uses JSON null for such clips, not an invented loudness value.

The iOS workflow now transfers the preflight-generated MP3 bundle and SHA-256 report to its macOS signing job. It checks all 186 audio hashes and script hash before packaging; it does not require generating new clips on macOS. The separate SEA verification workflow runs the browser test suite and exports the audio report. Both are workflow-dispatch capable; no successful execution is claimed until a run is observed.
