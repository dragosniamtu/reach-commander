import { DatePipe, DOCUMENT } from '@angular/common';
import { CdkMenuModule } from '@angular/cdk/menu';
import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, input, output } from '@angular/core';
import { PanelState } from '../../../core/state/commander.models';
import { FileSizePipe } from '../../../shared/pipes/file-size.pipe';
import {
  buildVisibleRows,
  fileTableRowExplanation,
  FileTableRow,
} from '../../../core/state/file-table.viewmodel';

export interface PointerSelection {
  readonly rowIndex: number;
  readonly mode: 'replace' | 'toggle' | 'range';
}

@Component({
  selector: 'app-file-table',
  imports: [DatePipe, FileSizePipe, CdkMenuModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './file-table.component.html',
  styleUrl: './file-table.component.scss',
})
export class FileTableComponent {
  private readonly document = inject(DOCUMENT);
  private pendingHold: { pointerId: number; x: number; y: number; timer: ReturnType<typeof setTimeout> } | null = null;
  private suppressReleaseClick = false;
  readonly panel = input.required<PanelState>();
  readonly sortRequested = output<PanelState['sortColumn']>();
  readonly rowSelected = output<PointerSelection>();
  readonly rowOpened = output<FileTableRow>();
  readonly renameDisabledReason = input<string | null>('Rename is unavailable.');
  readonly renameRequested = output<FileTableRow>();
  readonly subtitleDisabledReason = input<string | null>('Select videos or focus one video or folder.');
  readonly subtitleReadinessMessage = input<string | null>(null);
  readonly subtitlesRequested = output<FileTableRow>();
  readonly rows = computed(() => buildVisibleRows(this.panel()));
  readonly sortColumns = [
    { value: 'name', label: 'Name' },
    { value: 'extension', label: 'Extension' },
    { value: 'size', label: 'Size' },
    { value: 'modifiedAt', label: 'Modified' },
    { value: 'attributes', label: 'Attributes' },
  ] as const;

  constructor() {
    // Cancel a hold when another finger touches, the pointer ends, or any ancestor scrolls.
    const resetTouch = () => {
      this.suppressReleaseClick = false;
      this.cancelLongPress();
    };
    const cancelHold = () => this.cancelLongPress();
    const suppressClick = (event: MouseEvent) => {
      if (this.suppressReleaseClick && event.detail > 0) {
        // Capture before the overlay's outside-click listener sees the finger lifting.
        this.suppressReleaseClick = false;
        event.preventDefault();
        event.stopImmediatePropagation();
      }
    };
    this.document.addEventListener('pointerdown', resetTouch, true);
    this.document.addEventListener('pointerup', cancelHold, true);
    this.document.addEventListener('pointercancel', cancelHold, true);
    this.document.addEventListener('scroll', cancelHold, true);
    this.document.addEventListener('click', suppressClick, true);
    inject(DestroyRef).onDestroy(() => {
      this.cancelLongPress();
      this.document.removeEventListener('pointerdown', resetTouch, true);
      this.document.removeEventListener('pointerup', cancelHold, true);
      this.document.removeEventListener('pointercancel', cancelHold, true);
      this.document.removeEventListener('scroll', cancelHold, true);
      this.document.removeEventListener('click', suppressClick, true);
    });
  }

  startLongPress(event: PointerEvent): void {
    if (event.pointerType !== 'touch' || !event.isPrimary) return;
    const element = event.currentTarget as HTMLElement;
    const { pointerId, clientX: x, clientY: y } = event;
    this.cancelLongPress();
    this.pendingHold = { pointerId, x, y, timer: setTimeout(() => {
      this.pendingHold = null;
      if (!element.isConnected) return;
      this.suppressReleaseClick = true;
      // Reuse the right-click path, including menu positioning and row selection.
      element.dispatchEvent(new MouseEvent('contextmenu', {
        bubbles: true, cancelable: true, button: 2, clientX: x, clientY: y,
      }));
    }, 550) };
  }

  moveLongPress(event: PointerEvent): void {
    const hold = this.pendingHold;
    if (hold && event.pointerId === hold.pointerId &&
      Math.hypot(event.clientX - hold.x, event.clientY - hold.y) > 10) {
      this.cancelLongPress();
    }
  }

  private cancelLongPress(): void {
    if (this.pendingHold) clearTimeout(this.pendingHold.timer);
    this.pendingHold = null;
  }

  changeSort(value: string): void {
    const column = this.sortColumns.find((candidate) => candidate.value === value);
    if (column && column.value !== this.panel().sortColumn) {
      this.sortRequested.emit(column.value);
    }
  }

  ariaSort(column: PanelState['sortColumn']): 'ascending' | 'descending' | 'none' {
    return this.panel().sortColumn === column ? this.panel().sortDirection : 'none';
  }

  select(rowIndex: number, event: MouseEvent): void {
    (event.currentTarget as HTMLElement | null)?.focus();
    const mode = event.shiftKey ? 'range' : event.ctrlKey || event.metaKey ? 'toggle' : 'replace';
    this.rowSelected.emit({ rowIndex, mode });
  }

  selectContextRow(rowIndex: number, row: FileTableRow, event: MouseEvent): void {
    // Some touch browsers emit their own contextmenu before our hold timer fires.
    if (this.pendingHold) {
      this.suppressReleaseClick = true;
      this.cancelLongPress();
    }
    (event.currentTarget as HTMLElement | null)?.focus();
    if (!this.isSelected(row)) this.rowSelected.emit({ rowIndex, mode: 'replace' });
  }

  renameReason(row: FileTableRow): string | null {
    if (row.isParent) return 'The parent folder cannot be renamed.';
    if (this.renameDisabledReason()) return this.renameDisabledReason();
    if (row.isSymbolicLink) return 'Symbolic links cannot be renamed.';
    if (row.isReadOnly) return 'This item is read-only.';
    if (row.type !== 'file' && row.type !== 'directory') return 'This item type cannot be renamed.';
    return null;
  }

  open(row: FileTableRow, event: MouseEvent): void {
    (event.currentTarget as HTMLElement | null)?.focus();
    this.rowOpened.emit(row);
  }

  isSelected(row: FileTableRow): boolean {
    return !row.isParent && this.panel().selectedItems.has(row.relativePath);
  }

  iconKind(row: FileTableRow): 'parent' | 'folder' | 'archive' | 'volume' | 'file' {
    if (row.isParent) return 'parent';
    if (row.type === 'directory') return 'folder';
    if (row.archiveRole === 'secondary') return 'volume';
    if (row.archiveFormatHint) return 'archive';
    return 'file';
  }

  rowExplanation(row: FileTableRow): string | null {
    return fileTableRowExplanation(this.panel(), row);
  }

  rowTooltip(row: FileTableRow): string {
    const explanation = this.rowExplanation(row);
    return explanation ? `${row.name}\n${explanation}` : row.name;
  }
}
