import { A11yModule } from '@angular/cdk/a11y';
import {
  ChangeDetectionStrategy,
  Component,
  HostListener,
  inject,
  output,
  signal,
} from '@angular/core';
import { FileOperationConflictDecision } from '../../../core/api/api.models';
import { DialogFocusDirective } from '../../../shared/directives/dialog-focus.directive';
import { FileSizePipe } from '../../../shared/pipes/file-size.pipe';
import { FileOperationStore } from './file-operation.store';

@Component({
  selector: 'app-copy-move-dialog',
  imports: [A11yModule, DialogFocusDirective, FileSizePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './copy-move-dialog.component.html',
  styleUrl: './copy-move-dialog.component.scss',
})
export class CopyMoveDialogComponent {
  readonly store = inject(FileOperationStore);
  readonly lastDecision = signal<FileOperationConflictDecision | null>(null);
  readonly editingDestination = signal(false);
  readonly closed = output<void>();

  destinationChanged(event: Event): void {
    this.lastDecision.set(null);
    void this.store.setDestination((event.target as HTMLInputElement).value);
  }

  editName(input: HTMLInputElement): void {
    const path = input.value;
    const start = Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\')) + 1;
    const extension = path.lastIndexOf('.');
    input.focus();
    input.setSelectionRange(start, extension > start ? extension : path.length);
  }

  decisionChanged(conflictId: string, event: Event): void {
    const value = (event.target as HTMLSelectElement).value;
    if (!isConflictDecision(value)) {
      return;
    }
    this.editingDestination.set(false);
    this.lastDecision.set(value);
    this.store.setConflictDecision(conflictId, value);
  }

  applyRemainingChanged(event: Event): void {
    if (!(event.target as HTMLInputElement).checked) {
      return;
    }
    const decision = this.lastDecision();
    if (decision) {
      this.store.applyDecisionToRemaining(decision);
    }
  }

  start(): void {
    void this.store.submit();
  }

  cancel(): void {
    this.store.closeConfirmation();
    this.closed.emit();
  }

  basename(path: string): string {
    return path.split('/').at(-1) || path;
  }

  operationLabel(): string {
    return this.store.context()?.kind === 'move' ? 'Move' : 'Copy';
  }

  @HostListener('keydown', ['$event'])
  handleKeydown(event: KeyboardEvent): void {
    event.stopPropagation();
    if (event.key === 'Escape') {
      event.preventDefault();
      this.cancel();
    } else if (event.key === 'Enter' && !event.isComposing &&
        event.target instanceof HTMLInputElement && event.target.type === 'text' && this.store.canSubmit()) {
      event.preventDefault();
      this.start();
    }
  }
}

function isConflictDecision(value: string): value is FileOperationConflictDecision {
  return value === 'overwrite' || value === 'skip' || value === 'createUniqueName';
}
