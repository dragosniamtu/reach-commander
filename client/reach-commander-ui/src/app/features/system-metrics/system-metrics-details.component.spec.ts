import { ComponentFixture, TestBed } from '@angular/core/testing';
import { SystemMetricsDto } from '../../core/api/api.models';
import { SystemMetricsDetailsComponent } from './system-metrics-details.component';

describe('SystemMetricsDetailsComponent', () => {
  let fixture: ComponentFixture<SystemMetricsDetailsComponent>;
  let opener: HTMLButtonElement;

  beforeEach(async () => {
    await TestBed.configureTestingModule({ imports: [SystemMetricsDetailsComponent] }).compileComponents();
    opener = document.createElement('button');
    document.body.appendChild(opener);
    fixture = TestBed.createComponent(SystemMetricsDetailsComponent);
    fixture.componentRef.setInput('snapshot', snapshot());
    fixture.componentRef.setInput('effectiveState', 'partial');
    fixture.componentRef.setInput('nowEpochMilliseconds', Date.parse('2026-08-19T12:00:05Z'));
    fixture.componentRef.setInput('opener', opener);
    fixture.detectChanges();
  });

  afterEach(() => opener.remove());

  it('renders every metric family and collector availability without inventing values', () => {
    const text = screenText();

    expect(text).toContain('System metrics');
    expect(text).toContain('CPU');
    expect(text).toContain('Memory');
    expect(text).toContain('Storage');
    expect(text).toContain('Graphics');
    expect(text).toContain('Fans');
    expect(text).toContain('Network');
    expect(text).toContain('Uptime');
    expect(text).toContain('unavailable');
    expect(text).toContain('—');
  });

  it('groups partitions under their disk and only shows usage for visible filesystems', () => {
    const storage = fixture.nativeElement.querySelector('[aria-labelledby="metrics-storage-title"]');
    expect(storage.querySelector('.disk').textContent).toContain('sda · ADATA SU650');
    expect(storage.querySelectorAll('.partition')).toHaveLength(2);
    expect(storage.querySelector('.partition').textContent).toContain('sda1');
    expect(storage.querySelector('.partition').textContent).toContain('512.0 MiB');
    expect(storage.querySelectorAll('progress')).toHaveLength(1);
    expect(storage.querySelector('progress').getAttribute('aria-label')).toBe('sda2 storage utilization');
    expect(storage.textContent).toContain('75%');
    expect(storage.textContent).not.toContain('—');
  });

  it('distinguishes GPU detection from telemetry and keeps real zero values visible', () => {
    const graphics = fixture.nativeElement.querySelector('[aria-labelledby="metrics-graphics-title"]');
    const [intel, nvidia] = graphics.querySelectorAll('article');
    expect(intel.textContent).toContain('Detected');
    expect(intel.textContent).not.toContain('—');
    expect(nvidia.textContent).toContain('NVIDIA GeForce GTX 1050');
    expect(nvidia.textContent).not.toContain('NVIDIA · NVIDIA');
    expect(nvidia.textContent).toContain('0%');
    expect(nvidia.textContent).toContain('53.0 MiB / 2.0 GiB');
    expect(nvidia.textContent).toContain('55°C');
    expect(screenText()).not.toContain('nvidia-nvml');
  });

  it('is a named modal dialog and auto-focuses its close button', () => {
    const dialog = fixture.nativeElement.querySelector('[role="dialog"]');
    expect(dialog.getAttribute('aria-modal')).toBe('true');
    expect(dialog.getAttribute('aria-labelledby')).toBe('system-metrics-title');
    expect(document.activeElement).toBe(fixture.nativeElement.querySelector('.close-button'));
  });

  it('installs CDK focus anchors to wrap keyboard tab navigation', () => {
    const anchors = fixture.nativeElement.querySelectorAll(
      '.cdk-focus-trap-anchor',
    ) as NodeListOf<HTMLElement>;

    expect(anchors).toHaveLength(2);
    expect(Array.from(anchors).every((anchor) => anchor.getAttribute('tabindex') === '0')).toBe(true);
  });

  it('closes on Escape and restores focus to the opener', () => {
    const closed = vi.fn();
    fixture.componentInstance.closed.subscribe(closed);
    opener.focus();

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));

    expect(closed).toHaveBeenCalledOnce();
    expect(document.activeElement).toBe(opener);
  });

  it('closes from the backdrop and close button', () => {
    const closed = vi.fn();
    fixture.componentInstance.closed.subscribe(closed);

    (fixture.nativeElement.querySelector('.metrics-backdrop') as HTMLElement).click();
    expect(closed).toHaveBeenCalledTimes(1);

    (fixture.nativeElement.querySelector('.close-button') as HTMLButtonElement).click();
    expect(closed).toHaveBeenCalledTimes(2);
  });

  function screenText(): string {
    return fixture.nativeElement.textContent.replace(/\s+/g, ' ');
  }
});

function snapshot(): SystemMetricsDto {
  return {
    sampledAt: '2026-08-19T12:00:00Z',
    state: 'partial',
    hostUptimeSeconds: 3661,
    cpu: {
      utilizationPercent: 25,
      temperatureCelsius: null,
      warningTemperatureCelsius: 85,
      criticalTemperatureCelsius: 95,
      alarm: false,
      fault: false,
    },
    memory: { usedBytes: 60, availableBytes: 40, totalBytes: 100, utilizationPercent: 60 },
    storage: [
      { sourceId: 'disk-sda', name: 'sda · ADATA SU650', isAvailable: true, usedBytes: null, freeBytes: null, totalBytes: 1024 ** 4, utilizationPercent: null },
      { sourceId: 'partition-sda1', parentDiskId: 'disk-sda', name: 'sda1', isAvailable: true, usedBytes: null, freeBytes: null, totalBytes: 512 * 1024 ** 2, utilizationPercent: null },
      { sourceId: 'partition-sda2', parentDiskId: 'disk-sda', name: 'sda2', isAvailable: true, usedBytes: 75, freeBytes: 25, totalBytes: 100, utilizationPercent: 75 },
    ],
    gpus: [
      { id: 'integrated', vendor: 'Intel', name: 'Intel GPU 1', utilizationPercent: null, memoryUsedBytes: null, memoryTotalBytes: null, temperatureCelsius: null, warningTemperatureCelsius: null, criticalTemperatureCelsius: null, alarm: false, fault: false },
      { id: 'discrete', vendor: 'NVIDIA', name: 'NVIDIA GeForce GTX 1050', utilizationPercent: 0, memoryUsedBytes: 53 * 1024 ** 2, memoryTotalBytes: 2 * 1024 ** 3, temperatureCelsius: 55, warningTemperatureCelsius: null, criticalTemperatureCelsius: null, alarm: false, fault: false },
    ],
    fans: [{ id: 'fan-001', name: 'CPU Fan', revolutionsPerMinute: 1400, alarm: false, fault: false }],
    network: { receiveBytesPerSecond: 1024, transmitBytesPerSecond: 512 },
    collectors: [{ collector: 'nvidia-nvml', state: 'unsupported', code: 'collector_unsupported' },
                 { collector: 'hwmon', state: 'unavailable', code: 'sensor_unavailable' }],
  };
}
