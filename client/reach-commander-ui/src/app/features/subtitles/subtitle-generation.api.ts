import { ApplicationUrls } from '../../core/api/application-urls';
import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import {
  SubtitleCapabilities,
  SubtitleJobRequest,
  SubtitleJobStatus,
} from './subtitle-generation.models';

@Injectable({ providedIn: 'root' })
export class SubtitleGenerationApi {
  private readonly apiBase = inject(ApplicationUrls).apiBase;

  private readonly http = inject(HttpClient);

  capabilities(): Promise<SubtitleCapabilities> {
    return firstValueFrom(this.http.get<SubtitleCapabilities>(`${this.apiBase}/subtitle-jobs/capabilities`));
  }

  list(): Promise<readonly SubtitleJobStatus[]> {
    return firstValueFrom(this.http.get<SubtitleJobStatus[]>(`${this.apiBase}/subtitle-jobs`));
  }

  create(request: SubtitleJobRequest): Promise<SubtitleJobStatus> {
    return firstValueFrom(this.http.post<SubtitleJobStatus>(`${this.apiBase}/subtitle-jobs`, request));
  }

  cancel(jobId: string): Promise<SubtitleJobStatus> {
    return firstValueFrom(
      this.http.post<SubtitleJobStatus>(
        `${this.apiBase}/subtitle-jobs/${encodeURIComponent(jobId)}/cancel`,
        null,
      ),
    );
  }
}
