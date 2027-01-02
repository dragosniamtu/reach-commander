import { DatePipe } from '@angular/common';
import {
  AfterViewInit, ChangeDetectionStrategy, Component, ElementRef, OnInit,
  computed, inject, input, output, signal, viewChild,
} from '@angular/core';
import { ApplicationLogEntry, CommanderApiPort } from '../../core/api/api.models';

@Component({
  selector: 'app-application-logs',
  imports: [DatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './application-logs.component.html',
  styleUrl: './application-logs.component.scss',
})
export class ApplicationLogsComponent implements OnInit, AfterViewInit {
  private readonly api = inject(CommanderApiPort);
  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');
  private readonly serverEvents = signal<readonly ApplicationLogEntry[]>([]);
  readonly browserEvents = input.required<readonly ApplicationLogEntry[]>();
  readonly closed = output<void>();
  readonly pending = signal(false);
  readonly failed = signal(false);
  readonly query = signal('');
  readonly level = signal('all');

  private readonly events = computed(() => [
    ...this.serverEvents().map(entry => ({ ...entry, source: 'Server' })),
    ...this.browserEvents().map(entry => ({ ...entry, source: 'This tab' })),
  ].sort((a, b) => Date.parse(b.timestamp) - Date.parse(a.timestamp)));

  readonly visible = computed(() => {
    const text = this.query().trim().toLowerCase();
    const level = this.level();
    return this.events().filter(entry =>
      (level === 'all' || (level === 'issues' ? entry.level !== 'info' : entry.level === level)) &&
      [entry.area, entry.source, entry.code, entry.message].some(field => field.toLowerCase().includes(text)));
  });

  ngOnInit(): void {
    void this.refresh();
  }

  ngAfterViewInit(): void {
    this.dialog().nativeElement.showModal();
  }

  async refresh(): Promise<void> {
    if (this.pending()) return;
    this.pending.set(true);
    this.failed.set(false);
    try {
      this.serverEvents.set(await this.api.getApplicationLogs());
    } catch {
      this.failed.set(true);
    } finally {
      this.pending.set(false);
    }
  }
}
