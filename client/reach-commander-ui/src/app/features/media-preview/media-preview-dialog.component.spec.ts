import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MediaPreviewState } from '../../core/state/media-preview.models';
import { MediaPreviewStore } from '../../core/state/media-preview.store';
import { MediaPreviewDialogComponent } from './media-preview-dialog.component';

const hlsConfigs = vi.hoisted(() => [] as unknown[]);
const hlsInstances = vi.hoisted(() => [] as Array<{
  pauseBuffering: ReturnType<typeof vi.fn>;
  resumeBuffering: ReturnType<typeof vi.fn>;
  stopLoad: ReturnType<typeof vi.fn>;
  startLoad: ReturnType<typeof vi.fn>;
  recoverMediaError: ReturnType<typeof vi.fn>;
  emitError: (data: unknown) => void;
}>);

vi.mock('hls.js', () => ({
  default: class FakeHls {
    static readonly Events = { ERROR: 'error' };
    static readonly ErrorTypes = { MEDIA_ERROR: 'mediaError' };
    static isSupported(): boolean { return true; }

    readonly pauseBuffering = vi.fn();
    readonly resumeBuffering = vi.fn();
    readonly stopLoad = vi.fn();
    readonly startLoad = vi.fn();
    readonly recoverMediaError = vi.fn();
    private errorHandler: ((event: string, data: unknown) => void) | null = null;

    constructor(config: unknown) {
      hlsConfigs.push(config);
      hlsInstances.push(this);
    }

    on(event: string, handler: (event: string, data: unknown) => void): void {
      if (event === FakeHls.Events.ERROR) {
        this.errorHandler = handler;
      }
    }
    loadSource(): void {}
    attachMedia(): void {}
    destroy(): void {}

    emitError(data: unknown): void {
      this.errorHandler?.(FakeHls.Events.ERROR, data);
    }
  },
}));

describe('MediaPreviewDialogComponent', () => {
  let fixture: ComponentFixture<MediaPreviewDialogComponent>;
  const store = {
    state: signal<MediaPreviewState>(readyState()),
    activeCue: signal({
      index: 0, startMilliseconds: 1_000, endMilliseconds: 2_000, text: 'Hello',
    }),
    adjustedCues: signal([]),
    canPlanSave: signal(true),
    canExecuteSave: signal(false),
    canStartRepair: signal(true),
    repairActive: signal(false),
    subtitleSelectionError: signal(null),
    repairAvailabilityMessage: signal(null),
    mediaUrl: signal<string | null>(null),
    recordPlaybackChange: vi.fn(),
    setOffset: vi.fn(),
    setVideoTime: vi.fn(),
    selectSubtitle: vi.fn(() => Promise.resolve()),
    confirmSubtitleEncoding: vi.fn(() => Promise.resolve()),
    startRepair: vi.fn(() => Promise.resolve()),
    cancelRepair: vi.fn(() => Promise.resolve()),
    planSave: vi.fn(() => Promise.resolve()),
    executeSave: vi.fn(() => Promise.resolve()),
    retryWithFallback: vi.fn(() => Promise.resolve()),
    close: vi.fn(() => Promise.resolve()),
  };

  beforeEach(async () => {
    vi.clearAllMocks();
    hlsConfigs.length = 0;
    hlsInstances.length = 0;
    vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => undefined);
    vi.spyOn(HTMLMediaElement.prototype, 'load').mockImplementation(() => undefined);
    store.state.set(readyState());
    store.activeCue.set({
      index: 0, startMilliseconds: 1_000, endMilliseconds: 2_000, text: 'Hello',
    });
    store.canPlanSave.set(true);
    store.canExecuteSave.set(false);
    store.repairActive.set(false);
    store.mediaUrl.set(null);
    await TestBed.configureTestingModule({
      imports: [MediaPreviewDialogComponent],
      providers: [{ provide: MediaPreviewStore, useValue: store }],
    }).compileComponents();
    fixture = TestBed.createComponent(MediaPreviewDialogComponent);
    fixture.detectChanges();
  });

  afterEach(() => {
    fixture.destroy();
    vi.restoreAllMocks();
  });

  it('displays errors even if repair could not open the preview session', () => {
    store.state.set(readyState({
      session: null, phase: 'failed',
      error: { code: 'media_probe_failed', detail: 'The video could not be inspected.' },
    }));
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('[role=alert]')?.textContent).toContain('could not be inspected');
  });

  it('renders the selected same-name SRT and subtitle text as DOM text', () => {
    const dialog = fixture.nativeElement.querySelector('dialog');
    expect(dialog.getAttribute('aria-modal')).toBe('true');
    expect(fixture.nativeElement.textContent).toContain('/Movies/movie.srt');
    expect(fixture.nativeElement.querySelector('.subtitle-overlay').textContent).toBe('Hello');
  });

  it('offers same-directory SRT files and selects one immediately', () => {
    const picker = fixture.nativeElement.querySelector(
      '[data-testid="subtitle-picker"]',
    ) as HTMLSelectElement;

    expect([...picker.options].map((option) => option.text)).toEqual([
      'Alternate.srt',
      'movie.srt',
    ]);
    expect(picker.value).toBe('/Movies/movie.srt');

    picker.value = '/Movies/Alternate.srt';
    picker.dispatchEvent(new Event('change', { bubbles: true }));

    expect(store.selectSubtitle).toHaveBeenCalledWith('/Movies/Alternate.srt');
    expect(buttonOrNull('Load')).toBeNull();
    expect(fixture.nativeElement.querySelector('#subtitle-path[type="text"]')).toBeNull();
  });

  it('updates offset presets and the exact millisecond field', () => {
    button('+500 ms').click();
    expect(store.setOffset).toHaveBeenCalledWith(500);

    const field = fixture.nativeElement.querySelector(
      '[data-testid="offset-field"]',
    ) as HTMLInputElement;
    field.value = '-1250';
    field.dispatchEvent(new Event('input', { bubbles: true }));
    expect(store.setOffset).toHaveBeenCalledWith(-1_250);
  });

  it('previews the decoded sample and offers confirmation and explicit source encoding', () => {
    store.state.set(readyState({
      session: { ...readyState().session!, subtitleEncoding: {
        sourceEncoding: 'windows1251', requiresReview: true, conversionNeeded: true, previewText: 'Привет <em>',
      } },
    }));
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelector('.encoding-sample').textContent).toBe('Привет <em>');
    expect(fixture.nativeElement.querySelector('.encoding-sample em')).toBeNull();
    button('Confirm decoded text').click();
    expect(store.confirmSubtitleEncoding).toHaveBeenCalledOnce();
    const encoding = fixture.nativeElement.querySelector('#subtitle-source-encoding') as HTMLSelectElement;
    encoding.value = 'big5';
    encoding.dispatchEvent(new Event('change', { bubbles: true }));
    expect(store.selectSubtitle).toHaveBeenCalledWith('/Movies/movie.srt', 'big5');
  });

  it('hides manual controls in Repair until the review and offers one optional offset', () => {
    const context = { ...readyState().context!, automaticRepair: true };
    store.state.set(readyState({ context }));
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.offset-controls')).toBeNull();
    expect(fixture.nativeElement.querySelector('#offset-field')).toBeNull();
    expect(fixture.nativeElement.querySelector('.subtitle-options').open).toBe(false);
    expect(buttonOrNull('Repair subtitles')).toBeNull();

    store.state.set(readyState({
      context, phase: 'review', offsetMilliseconds: -200, timeScale: 1.05,
      repair: { state: 'completed', stage: 'Ready', percent: 100, offsetMilliseconds: -200, timeScale: 1.05 },
      savePlan: {
        planId: 'plan', expiresAt: '2026-09-01T10:10:00Z',
        subtitlePath: '/Movies/movie.srt', backupPath: '/Movies/movie_original.srt',
        offsetMilliseconds: -200, canExecute: true,
      },
    }));
    store.canExecuteSave.set(true);
    fixture.detectChanges();
    expect(buttonOrNull('+500 ms')).toBeNull();
    const field = fixture.nativeElement.querySelector('.save-review details #offset-field') as HTMLInputElement;
    expect(field.value).toBe('-200');
    field.value = '';
    field.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    expect(button('Save corrected subtitle').disabled).toBe(true);
    expect(store.setOffset).not.toHaveBeenCalled();
    field.value = '-350';
    field.dispatchEvent(new Event('input'));
    expect(store.setOffset).toHaveBeenCalledWith(-350);
  });

  it('shows cancellable progress and hides manual controls while repair is running', () => {
    store.state.set(readyState({ repair: { state: 'running', stage: 'Analyzing audio', percent: 35 } }));
    store.repairActive.set(true);
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('progress').value).toBe(35);
    expect(fixture.nativeElement.querySelector('.offset-controls')).toBeNull();
    expect(fixture.nativeElement.querySelector('#subtitle-path').disabled).toBe(true);
    button('Cancel repair').click();
    expect(store.cancelRepair).toHaveBeenCalledOnce();
  });

  it('seeks to the beginning, middle, and end of the video', () => {
    const video = fixture.nativeElement.querySelector('video') as HTMLVideoElement;
    Object.defineProperty(video, 'duration', { configurable: true, value: 100 });

    button('Beginning').click();
    expect(video.currentTime).toBe(0);
    button('Middle').click();
    expect(video.currentTime).toBe(50);
    button('End').click();
    expect(video.currentTime).toBeCloseTo(99.9);
  });

  it('uses Space for playback only inside the dialog', async () => {
    const video = fixture.nativeElement.querySelector('video') as HTMLVideoElement;
    const play = vi.spyOn(video, 'play').mockResolvedValue();
    const event = new KeyboardEvent('keydown', {
      key: ' ', bubbles: true, cancelable: true,
    });

    fixture.nativeElement.querySelector('dialog').dispatchEvent(event);

    expect(event.defaultPrevented).toBe(true);
    expect(play).toHaveBeenCalledOnce();
  });

  it('asks before discarding a non-zero unsaved offset on Escape', () => {
    store.state.set(readyState({ offsetMilliseconds: 500 }));
    fixture.detectChanges();
    vi.spyOn(window, 'confirm').mockReturnValue(false);

    fixture.componentInstance.handleDialogKeydown(
      new KeyboardEvent('keydown', { key: 'Escape' }),
    );
    expect(store.close).not.toHaveBeenCalled();

    vi.mocked(window.confirm).mockReturnValue(true);
    fixture.componentInstance.handleDialogKeydown(
      new KeyboardEvent('keydown', { key: 'Escape' }),
    );
    expect(store.close).toHaveBeenCalledOnce();
  });

  it('hides save execution for a read-only source', () => {
    store.state.set(readyState({
      session: { ...readyState().session!, sourceReadOnly: true },
    }));
    store.canPlanSave.set(false);
    fixture.detectChanges();

    expect(buttonOrNull('Review save')).toBeNull();
    expect(fixture.nativeElement.textContent).toContain('read-only');
  });

  it('offers explicit compatible playback after direct playback fails', () => {
    const video = fixture.nativeElement.querySelector('video') as HTMLVideoElement;

    video.dispatchEvent(new Event('error'));
    fixture.detectChanges();

    expect(fixture.nativeElement.textContent).toContain('Direct playback failed');
    store.state.set(readyState({ phase: 'review' }));
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('Direct playback failed');
    expect(store.retryWithFallback).not.toHaveBeenCalled();
    button('Prepare compatible preview').click();
    expect(store.retryWithFallback).toHaveBeenCalledOnce();
  });

  it('clears a transient playback warning once the video becomes playable', () => {
    const video = fixture.nativeElement.querySelector('video') as HTMLVideoElement;

    video.dispatchEvent(new Event('error'));
    video.dispatchEvent(new Event('error'));
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('Direct playback failed');

    video.dispatchEvent(new Event('canplay'));
    fixture.detectChanges();

    expect(fixture.nativeElement.textContent).not.toContain('Direct playback failed');
    expect(store.recordPlaybackChange.mock.calls).toEqual([['failed'], ['recovered']]);
  });

  it('keeps the current media attached when unrelated preview state changes', async () => {
    store.mediaUrl.set('/api/media-previews/session/content');
    fixture.detectChanges();
    await fixture.whenStable();
    vi.mocked(HTMLMediaElement.prototype.load).mockClear();

    store.state.update((state) => ({ ...state, videoTimeMilliseconds: 1_000 }));
    fixture.detectChanges();
    await fixture.whenStable();

    expect(HTMLMediaElement.prototype.load).not.toHaveBeenCalled();
  });

  it('starts an in-progress HLS preview at the beginning', async () => {
    store.state.set(readyState({
      session: { ...readyState().session!, playbackMode: 'hls' },
    }));
    store.mediaUrl.set('/api/media-previews/session/hls/index.m3u8');
    fixture.detectChanges();
    await fixture.whenStable();

    expect(hlsConfigs.at(-1)).toMatchObject({ startPosition: 0 });
  });

  it('resumes HLS playback from the captured pause position', async () => {
    store.state.set(readyState({
      session: { ...readyState().session!, playbackMode: 'hls' },
    }));
    store.mediaUrl.set('/api/media-previews/session/hls/index.m3u8');
    fixture.detectChanges();
    await fixture.whenStable();
    const hls = hlsInstances.at(-1)!;
    const video = fixture.nativeElement.querySelector('video') as HTMLVideoElement;

    video.currentTime = 29;
    video.dispatchEvent(new Event('pause'));
    video.currentTime = 39;
    video.dispatchEvent(new Event('play'));

    expect(hls.stopLoad).toHaveBeenCalledOnce();
    expect(hls.startLoad).toHaveBeenCalledWith(29);
    expect(video.currentTime).toBe(29);
  });

  it('recovers the first fatal HLS media error instead of ending playback', async () => {
    store.state.set(readyState({
      session: { ...readyState().session!, playbackMode: 'hls' },
    }));
    store.mediaUrl.set('/api/media-previews/session/hls/index.m3u8');
    fixture.detectChanges();
    await fixture.whenStable();
    const hls = hlsInstances.at(-1)!;

    hls.emitError({ fatal: true, type: 'mediaError' });
    fixture.detectChanges();

    expect(hls.recoverMediaError).toHaveBeenCalledOnce();
    expect(fixture.nativeElement.textContent).not.toContain('Direct playback failed');
  });

  it('shows queued work separately and lets the user cancel it', () => {
    store.state.set(readyState({
      phase: 'queued',
      session: { ...readyState().session!, phase: 'queued', playbackMode: 'hls' },
    }));
    fixture.detectChanges();

    expect(fixture.nativeElement.textContent).toContain('Waiting for preview worker');
    const close = fixture.nativeElement.querySelector(
      '[aria-label="Close subtitle synchronization"]',
    ) as HTMLButtonElement;
    expect(close.disabled).toBe(false);

    close.click();
    expect(store.close).toHaveBeenCalledOnce();
  });

  it('lets the user cancel an active transcode', () => {
    store.state.set(readyState({
      phase: 'transcoding',
      session: { ...readyState().session!, phase: 'transcoding', playbackMode: 'hls' },
    }));
    fixture.detectChanges();

    const close = fixture.nativeElement.querySelector(
      '[aria-label="Close subtitle synchronization"]',
    ) as HTMLButtonElement;
    expect(close.disabled).toBe(false);
    close.click();
    expect(store.close).toHaveBeenCalledOnce();
  });

  it('shows the exact original-to-backup mapping and confirms execution', () => {
    store.state.set(readyState({
      phase: 'review',
      savePlan: {
        planId: 'plan', expiresAt: '2026-09-01T10:10:00Z',
        subtitlePath: '/Movies/movie.srt', backupPath: '/Movies/movie_original.srt',
        offsetMilliseconds: 500, canExecute: true,
      },
    }));
    store.canExecuteSave.set(true);
    fixture.detectChanges();

    expect(fixture.nativeElement.textContent).toContain('/Movies/movie.srt');
    expect(fixture.nativeElement.textContent).toContain('/Movies/movie_original.srt');
    expect(fixture.nativeElement.textContent).toContain('video is not modified');
    button('Save corrected subtitle').click();
    expect(store.executeSave).toHaveBeenCalledOnce();
  });

  function button(label: string): HTMLButtonElement {
    return buttonOrNull(label) ?? null as never;
  }

  function buttonOrNull(label: string): HTMLButtonElement | null {
    return [...fixture.nativeElement.querySelectorAll('button')]
      .find((candidate: HTMLButtonElement) => candidate.textContent?.trim() === label) ?? null;
  }
});

function readyState(overrides: Partial<MediaPreviewState> = {}): MediaPreviewState {
  return {
    phase: 'ready',
    context: {
      sourceId: 'media', videoPath: '/Movies/movie.mp4',
      videoName: 'movie.mp4', sourceReadOnly: false,
    },
    session: {
      sessionId: 'session', phase: 'ready', playbackMode: 'direct', videoName: 'movie.mp4',
      videoPath: '/Movies/movie.mp4', durationMilliseconds: 100_000,
      subtitlePath: '/Movies/movie.srt',
      cues: [{ index: 0, startMilliseconds: 1_000, endMilliseconds: 2_000, text: 'Hello' }],
      sourceReadOnly: false, expiresAt: '2026-09-01T10:20:00Z',
      failureCode: null, failureDetail: null, transcodeActive: false,
    },
    subtitleCandidates: [
      { name: 'Alternate.srt', path: '/Movies/Alternate.srt' },
      { name: 'movie.srt', path: '/Movies/movie.srt' },
    ],
    subtitleSelectionPath: null,
    subtitleSelectionFailed: false,
    offsetMilliseconds: 0,
    timeScale: 1,
    repair: null,
    repairStatusUnknown: false,
    repairRetrying: false,
    repairCapabilities: null,
    checkingRepairCapabilities: false,
    videoTimeMilliseconds: 0,
    savePlan: null,
    saveResult: null,
    error: null,
    requestToken: 1,
    ...overrides,
  };
}
