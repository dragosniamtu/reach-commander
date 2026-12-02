import { HttpClient, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { ReachCommanderApi } from '../api/reach-commander-api';
import { SubtitleGenerationApi } from '../../features/subtitles/subtitle-generation.api';
import { AuthenticationApi } from './authentication-api';
import { AuthenticationChannel } from './authentication-channel';
import { authenticationInterceptor } from './authentication.interceptor';

describe('hosting under /rc/', () => {
  let base: HTMLBaseElement;
  let http: HttpTestingController;
  let client: HttpClient;
  let channel: AuthenticationChannel;

  beforeEach(() => {
    TestBed.resetTestingModule();
    base = document.createElement('base');
    base.href = '/rc/';
    document.head.prepend(base);
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withInterceptors([authenticationInterceptor])),
        provideHttpClientTesting(),
      ],
    });
    http = TestBed.inject(HttpTestingController);
    client = TestBed.inject(HttpClient);
    channel = TestBed.inject(AuthenticationChannel);
  });

  afterEach(() => {
    base.remove();
    http.verify();
  });

  it('resolves auth, file, subtitle and media URLs below the document base', async () => {
    const auth = TestBed.inject(AuthenticationApi);
    const api = TestBed.inject(ReachCommanderApi);
    const subtitles = TestBed.inject(SubtitleGenerationApi);
    const session = auth.getSession();
    http.expectOne('/rc/api/auth/session').flush({ state: 'unauthenticated' });
    await session;
    const sources = api.getSources();
    http.expectOne('/rc/api/sources').flush([]);
    await sources;
    const jobs = subtitles.list();
    http.expectOne('/rc/api/subtitle-jobs').flush([]);
    await jobs;
    const repair = api.getSubtitleRepair('session/id');
    http.expectOne('/rc/api/media-previews/session%2Fid/repair').flush({});
    await repair;
    expect(api.mediaPreviewContentUrl('session/id')).toBe('/rc/api/media-previews/session%2Fid/content');
    expect(api.mediaPreviewHlsUrl('session/id', 'index.m3u8'))
      .toBe('/rc/api/media-previews/session%2Fid/hls/index.m3u8');
  });

  it.each(['/rc/api/auth/login', 'api/auth/login'])('adds CSRF to %s', (url) => {
    channel.setAntiforgeryToken('csrf-token');
    client.post(url, {}).subscribe();
    const request = http.expectOne(url);
    expect(request.request.withCredentials).toBe(true);
    expect(request.request.headers.get('X-ReachCommander-CSRF')).toBe('csrf-token');
    request.flush({});
  });

  it.each(['/api/auth/login', '/rc-other/api/data', '//example.com/rc/api/data', 'https://example.com/rc/api/data'])
    ('does not attach credentials or CSRF outside the application API: %s', (url) => {
      channel.setAntiforgeryToken('csrf-token');
      client.post(url, {}).subscribe();
      const request = http.expectOne(url);
      expect(request.request.withCredentials).toBe(false);
      expect(request.request.headers.has('X-ReachCommander-CSRF')).toBe(false);
      request.flush({});
    });

  it('preserves expected credential errors while locking for an expired scoped session', () => {
    const notified = vi.fn();
    channel.unauthorized$.subscribe(notified);
    client.post('/rc/api/auth/login', {}).subscribe({ error: () => undefined });
    http.expectOne('/rc/api/auth/login').flush({ code: 'invalid_credentials' }, { status: 401, statusText: 'Unauthorized' });
    expect(notified).not.toHaveBeenCalled();
    client.get('/rc/api/sources').subscribe({ error: () => undefined });
    http.expectOne('/rc/api/sources').flush({}, { status: 401, statusText: 'Unauthorized' });
    expect(notified).toHaveBeenCalledOnce();
  });
});
