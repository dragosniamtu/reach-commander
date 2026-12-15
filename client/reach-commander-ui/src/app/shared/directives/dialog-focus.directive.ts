import { Directive, ElementRef, afterRenderEffect, booleanAttribute, inject, input } from '@angular/core';

/**
 * Give the focus trap an initial target, and handle actions that only become
 * available after a preview or a running operation finishes.
 */
@Directive({
  selector: '[appDialogFocus]',
  host: { '[attr.cdkFocusInitial]': "appDialogFocus() ? '' : null" },
})
export class DialogFocusDirective {
  readonly appDialogFocus = input(true, { transform: booleanAttribute });

  constructor() {
    const target = inject(ElementRef<HTMLElement>).nativeElement;
    afterRenderEffect(() => {
      if (this.appDialogFocus()) target.focus();
    });
  }
}
