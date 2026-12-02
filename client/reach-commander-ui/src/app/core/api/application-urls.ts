import { DOCUMENT, inject, Injectable } from '@angular/core';

/** URLs use the compiled Angular base href, including direct media/HLS requests. */
@Injectable({ providedIn: 'root' })
export class ApplicationUrls {
  private readonly document = inject(DOCUMENT);
  readonly apiBase = new URL('api', this.document.baseURI).pathname;

  /** Returns an app-relative API route only for this origin and this app's base. */
  apiRoute(url: string): string | null {
    try {
      const parsed = new URL(url, this.document.baseURI);
      return parsed.origin === this.document.location.origin &&
        parsed.pathname.startsWith(`${this.apiBase}/`)
        ? `/api${parsed.pathname.slice(this.apiBase.length)}`
        : null;
    } catch {
      return null;
    }
  }
}
