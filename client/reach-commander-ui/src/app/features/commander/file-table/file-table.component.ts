import { DatePipe } from '@angular/common';
import { CdkMenuModule } from '@angular/cdk/menu';
import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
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
  readonly panel = input.required<PanelState>();
  readonly sortRequested = output<PanelState['sortColumn']>();
  readonly rowSelected = output<PointerSelection>();
  readonly rowOpened = output<FileTableRow>();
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
    (event.currentTarget as HTMLElement | null)?.focus();
    if (!this.isSelected(row)) this.rowSelected.emit({ rowIndex, mode: 'replace' });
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
