# Repair existing subtitles

Select an MP4, MKV or AVI video and open **Menu → Subtitles → Repair subtitles**.
ReachCommander loads the same-name SRT and starts timing analysis automatically.
If the video has no matching SRT, select one from the video's directory. Repair
keeps the original wording, language and video intact.

UTF-8 and BOM-marked UTF-16 are recognized directly. When a legacy encoding needs
review, select the source encoding whose preview shows
the correct characters, then confirm the text. Options cover Windows Central and
Eastern European, Cyrillic, Greek, Turkish, Hebrew, Arabic, Baltic and Vietnamese
encodings, Thai, Shift-JIS, GBK, Big5, Korean and Latin-1/2. Any language already
encoded as valid Unicode can retain its text. Unsupported byte encodings and
malformed SRT timestamps produce separate errors; changing encoding cannot repair
missing or corrupt subtitle content.

**Auto-sync** compares the subtitle intervals with speech activity in the video's
default audio track (or first audio track when no default is marked). It estimates
a constant offset and a global timing rate, allowing correction of progressive
drift. It uses local WebRTC speech detection and the pinned ffsubsync aligner on
CPU. It requires neither Whisper transcription nor downloaded translation models,
internet access during processing, an API key or a GPU.

The review opens automatically after analysis. Play the video at several points
to check alignment. To fine-tune the estimate, expand **Adjust timing (optional)**
at the end of the review and edit the offset in milliseconds. Negative values
show subtitles earlier and positive values show them later. The preview and save
review update automatically, keeping the estimated timing rate.

If a status check is interrupted, the dialog briefly shows **Retrying repair status**.
ReachCommander checks the same job again. It does not restart the analysis.
After closing the dialog, open **Menu → Logs** in the same tab and search for
`repair` to see server results and connection interruptions. A completed analysis
means the correction was ready for review. Look for `subtitle_saved` to confirm a save.

Noise, sparse dialogue or subtitles for a different edit can produce an inaccurate
estimate. A single timing adjustment cannot repair arbitrary missing or inserted
scenes. Cancelling or closing the preview leaves the file unchanged.

The review shows the target and its unique backup name. **Save corrected subtitle** writes UTF-8 to
the original subtitle path and preserves its original bytes as `<stem>_original.srt`,
then `<stem>_original (2).srt` when needed. An encoding-only repair is also possible.
Read-only sources allow preview but cannot save. File changes after loading or
review invalidate the operation rather than overwrite a newer file.

## Deployment

Automatic repair requires the matching application and updated subtitle worker
image. **Existing installations must first refresh the host tools using the
checksum-verified installer from the release that includes repair.** Follow
[Upgrade host tools without reconfiguration](deployment/ubuntu.md#upgrade-host-tools-without-reconfiguration)
and run `sudo ./install.sh --keep-config` from that verified bundle. This preserves
configuration, accounts, media mappings and downloaded models. It also updates the
storage allowlist to recognize repair requests, results and readiness files.

An image-only `reachcommander update` does not refresh that allowlist. If an enabled
installation has already received the new images, old host tools can report
unexpected subtitle storage and block later updates. Refresh the verified
installer with `--keep-config`, then run `sudo reachcommander doctor`; retain the
mailbox and model files.

The refreshed installer selects the pinned worker image from the application
release. If the service is not already enabled, enable it with:

```bash
sudo reachcommander subtitles enable
```

No model download is required for repair. Model downloads remain necessary for
**Generate Subtitles**. A running older worker does not advertise synchronization;
the repair UI explains that it must be updated. To adjust timing manually without
the worker, open the video with Enter or a double-click.

The single supervisor consumes generation and repair requests sequentially. Repair
uses separate `repair-requests` and `repair-results` mailboxes so generation cleanup
cannot cancel repairs, plus a model-independent `repair-status.json` heartbeat.
Only normalized timing cues enter the alignment request; the original decoded text
remains in the API. Only the API can save subtitles beside videos.

Temporary extracted audio is removed after completion, failure or cancellation;
the supervisor removes abandoned job directories on restart. Closing a browser
without closing the workspace leaves its existing session inactivity timeout to
cancel abandoned work. Repair has bounded file sizes, cue count, offset, timing
scale, worker runtime and CPU use. Updating or reconfiguring sources is blocked
while repair work remains active.

## Verification

Run worker contracts with `python -m unittest discover -s worker/subtitles/tests`.
With FFmpeg (including its flite test source) and the pinned synchronization
dependencies installed, `python tools/subtitle_sync_smoke.py` exercises the actual
worker mailbox against synthesized speech with known positive/negative shifts and
rate mismatches, and rejects silent audio. The worker image build checks the native
WebRTC dependency under its nonroot runtime identity.
