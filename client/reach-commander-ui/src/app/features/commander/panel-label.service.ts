import { BreakpointObserver } from '@angular/cdk/layout';
import { inject, Injectable } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { PanelSide } from '../../core/state/commander.models';

@Injectable({ providedIn: 'root' })
export class PanelLabelService {
  // Match the breakpoint that stacks the panes in commander-shell.component.scss.
  private readonly layout = toSignal(inject(BreakpointObserver).observe([
    '(max-width: 559px)',
    '(max-width: 900px) and (min-height: 520px)',
  ]), { requireSync: true });

  label(side: PanelSide): string {
    return this.layout().matches ? (side === 'left' ? 'top' : 'bottom') : side;
  }
}
