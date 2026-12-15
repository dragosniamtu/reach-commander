import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  ViewChild,
  computed,
  inject,
  input,
  output,
} from '@angular/core';
import { SourceDto } from '../../../core/api/api.models';
import { CommanderStore } from '../../../core/state/commander-store';
import { MediaPreviewContext } from '../../../core/state/media-preview.models';
import { captureSubtitleContext } from '../../subtitles/subtitle-generation.models';
import {
  locationDisplayPath,
  locationSourceId,
  PanelSide,
  PanelState,
} from '../../../core/state/commander.models';
import { FileTableRow } from '../file-table/file-table.viewmodel';
import {
  buildVisibleRows,
  fileTableRowExplanation,
} from '../../../core/state/file-table.viewmodel';
import {
  SourceRemovalRequest,
  SourceSelectorComponent,
} from '../source-selector/source-selector.component';
import { DirectoryTabsComponent } from '../directory-tabs/directory-tabs.component';
import { PathBarComponent } from '../path-bar/path-bar.component';
import { FileTableComponent, PointerSelection } from '../file-table/file-table.component';
import { PanelLabelService } from '../panel-label.service';

export interface MediaPreviewRequest {
  readonly side: PanelSide;
  readonly context: MediaPreviewContext;
  readonly opener: HTMLElement | null;
}

export interface SubtitleGenerationRequest {
  readonly side: PanelSide;
  readonly opener: HTMLElement | null;
}

@Component({
  selector: 'app-commander-panel',
  imports: [SourceSelectorComponent, DirectoryTabsComponent, PathBarComponent, FileTableComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './commander-panel.component.html',
  styleUrl: './commander-panel.component.scss',
})
export class CommanderPanelComponent {
  private readonly panelLabels = inject(PanelLabelService);
  readonly side = input.required<PanelSide>();
  readonly positionLabel = computed(() => this.panelLabels.label(this.side()));
  readonly panel = input.required<PanelState>();
  readonly sources = input.required<readonly SourceDto[]>();
  readonly active = input.required<boolean>();
  readonly sourceRemovalEnabled = input(false);
  readonly sourceRemovalPending = input(false);
  readonly sourceRemovalRequested = output<SourceRemovalRequest>();
  readonly renameRequested = output<HTMLElement | null>();
  readonly mediaPreviewRequested = output<MediaPreviewRequest>();
  readonly subtitlesRequested = output<SubtitleGenerationRequest>();
  readonly subtitleReadinessMessage = input<string | null>(null);
  readonly subtitleContext = computed(() => captureSubtitleContext(this.side(), this.panel(), this.sources()));
  readonly activeTab = computed(() =>
    this.panel().tabs.find((tab) => tab.id === this.panel().activeTabId),
  );
  readonly currentSource = computed(() =>
    this.sources().find((source) => {
      const tab = this.activeTab();
      return tab && source.id === locationSourceId(tab.location);
    }),
  );
  readonly isArchive = computed(() => this.activeTab()?.location.kind === 'archive');
  readonly renameDisabledReason = computed(() => {
    const source = this.currentSource();
    if (this.isArchive()) return 'Archive entries are read-only.';
    if (!source) return 'Choose a filesystem folder.';
    if (!source.isAvailable) return `${source.name} is unavailable.`;
    if (source.isReadOnly) return `${source.name} is read-only.`;
    return null;
  });
  readonly displayPath = computed(() => {
    const tab = this.activeTab();
    return tab
      ? locationDisplayPath(tab.location, this.currentSource()?.name ?? 'Source')
      : 'Source:/';
  });
  readonly pathBarPath = computed(() => {
    const location = this.activeTab()?.location;
    return location?.kind === 'filesystem' ? location.path : this.displayPath();
  });
  readonly statusAnnouncement = computed(() => {
    const panel = this.panel();
    if (panel.loading) return 'Reading location.';
    if (panel.errorCode) return panel.errorDetail ?? this.errorMessage();
    const rows = buildVisibleRows(panel);
    if (rows.length === 0) return 'This location is empty.';
    const activeRow = rows[panel.cursorIndex];
    if (!activeRow) return `${panel.entries.length} items.`;
    const explanation = fileTableRowExplanation(panel, activeRow);
    return `${activeRow.name}. ${explanation ? `${explanation} ` : ''}${panel.entries.length} items.`;
  });

  @ViewChild(PathBarComponent) private pathBar?: PathBarComponent;
  @ViewChild('panelRoot', { read: ElementRef })
  private panelRoot?: ElementRef<HTMLElement>;

  constructor(readonly store: CommanderStore) {}

  focusPath(): void {
    this.pathBar?.focusEditor();
  }

  focusPanel(): void {
    this.panelRoot?.nativeElement.focus();
  }

  selectRow(selection: PointerSelection): void {
    this.store.selectWithPointer(this.side(), selection.rowIndex, selection.mode);
  }

  openRow(row: FileTableRow): void {
    const context = this.store.createMediaPreviewContext(this.side(), row);
    if (context) {
      this.mediaPreviewRequested.emit({
        side: this.side(),
        context,
        opener: this.openerFor(row.relativePath),
      });
      return;
    }
    // Focus before navigation so a late directory response cannot steal focus from a dialog.
    this.focusPanel();
    void this.store.openEntry(this.side(), row);
  }

  requestSubtitles(row: FileTableRow): void {
    if (this.subtitleContext().context) {
      this.subtitlesRequested.emit({ side: this.side(), opener: this.openerFor(row.relativePath) });
    }
  }

  requestRename(row: FileTableRow): void {
    const rowIndex = buildVisibleRows(this.panel()).findIndex(
      (candidate) => !candidate.isParent && candidate.relativePath === row.relativePath,
    );
    if (row.isParent || rowIndex < 0) return;
    // The context-menu target may differ from the cursor within a multi-selection.
    this.store.selectWithPointer(this.side(), rowIndex, 'replace');
    this.renameRequested.emit(this.openerFor(row.relativePath));
  }

  openerFor(relativePath: string): HTMLElement | null {
    const root = this.panelRoot?.nativeElement ?? null;
    const row = root
      ? [...root.querySelectorAll<HTMLElement>('tbody tr[data-path]')]
          .find((candidate) => candidate.dataset['path'] === relativePath) ?? null
      : null;
    const opener = row ?? root;
    opener?.focus();
    return opener;
  }

  async closeTab(tabId: string): Promise<void> {
    if (tabId !== this.panel().activeTabId) {
      await this.store.activateTab(this.side(), tabId);
    }
    await this.store.closeActiveTab(this.side());
  }

  errorMessage(): string {
    switch (this.panel().errorCode) {
      case 'source_unavailable':
        return 'This source is not currently mounted or accessible.';
      case 'invalid_path':
        return 'That logical path is not valid.';
      case 'request_failed':
        return 'The directory could not be loaded.';
      default:
        return this.panel().errorDetail ?? 'The location could not be loaded.';
    }
  }

  errorTitle(): string {
    return this.isArchive() || this.panel().errorCode?.startsWith('archive_')
      ? 'Archive unavailable'
      : 'Source unavailable';
  }
}
