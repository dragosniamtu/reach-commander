import { ApplicationUrls } from './application-urls';
import {
  HttpClient,
  HttpEvent,
  HttpEventType,
  HttpParams,
  HttpRequest,
  HttpResponse,
  HttpUploadProgressEvent,
} from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { filter, firstValueFrom, map, Observable } from 'rxjs';
import {
  CommanderApiPort,
  ArchiveDirectoryDto,
  ArchiveFormat,
  ArchiveExtractionOperationDto,
  ArchiveExtractionPreviewDto,
  ArchiveExtractionPreviewRequestDto,
  BatchRenameOperationDto,
  BatchRenamePreviewDto,
  BatchRenamePreviewRequestDto,
  CreateDirectoryRequestDto,
  DeletePreviewDto,
  DeletePreviewRequestDto,
  DeleteSubmissionDto,
  EmptyTrashRequestDto,
  ExactRenamePreviewRequestDto,
  FileEntryDto,
  FileOperationPreviewDto,
  FileOperationPreviewRequestDto,
  FileOperationStatusDto,
  FileOperationSubmissionDto,
  CreateMediaPreviewRequestDto,
  MediaPreviewDto,
  SubtitleRepairCapabilitiesDto,
  SubtitleRepairStatusDto,
  TextEncodingKind,
  SubtitleSavePlanDto,
  SubtitleSaveResultDto,
  RestorePreviewDto,
  RestorePreviewRequestDto,
  RestoreSubmissionDto,
  SourceAddRequestDto,
  SourceDto,
  SourceManagementCapabilityDto,
  SourceManagementOperationDto,
  SystemMetricsDto,
  SystemUpdateStatusDto,
  SystemUpdateSupportBundleDownload,
  UploadEvent,
  UploadLimitsDto,
  UploadResultDto,
  UploadTarget,
  TrashEntryDto,
  TrashPermanentDeleteRequestDto,
  TextEncodingOperationDto,
  TextEncodingPreviewDto,
  TextEncodingPreviewRequestDto,
} from './api.models';

@Injectable({ providedIn: 'root' })
export class ReachCommanderApi extends CommanderApiPort {
  private readonly apiBase = inject(ApplicationUrls).apiBase;

  constructor(private readonly http: HttpClient) {
    super();
  }

  getSystemMetrics(): Promise<SystemMetricsDto> {
    return firstValueFrom(this.http.get<SystemMetricsDto>(`${this.apiBase}/system-metrics`));
  }

  getSystemUpdate(): Promise<SystemUpdateStatusDto> {
    return firstValueFrom(this.http.get<SystemUpdateStatusDto>(`${this.apiBase}/system-update`));
  }

  checkSystemUpdate(): Promise<SystemUpdateStatusDto> {
    return firstValueFrom(this.http.post<SystemUpdateStatusDto>(`${this.apiBase}/system-update/check`, null));
  }

  applySystemUpdate(): Promise<SystemUpdateStatusDto> {
    return firstValueFrom(this.http.post<SystemUpdateStatusDto>(`${this.apiBase}/system-update/apply`, null));
  }

  async downloadSystemUpdateSupportBundle(): Promise<SystemUpdateSupportBundleDownload> {
    const response = await firstValueFrom(
      this.http.post(`${this.apiBase}/system-update/support-bundle`, null, {
        observe: 'response',
        responseType: 'blob',
      }),
    );
    return {
      blob: response.body ?? new Blob([], { type: 'application/zip' }),
      fileName: supportBundleFileName(response.headers.get('Content-Disposition')),
    };
  }

  getSourceManagementStatus(): Promise<SourceManagementCapabilityDto> {
    return firstValueFrom(
      this.http.get<SourceManagementCapabilityDto>(`${this.apiBase}/source-management/status`),
    );
  }

  addSource(request: SourceAddRequestDto): Promise<SourceManagementOperationDto> {
    return firstValueFrom(
      this.http.post<SourceManagementOperationDto>(`${this.apiBase}/source-management/sources`, request),
    );
  }

  removeSource(sourceId: string): Promise<SourceManagementOperationDto> {
    return firstValueFrom(
      this.http.delete<SourceManagementOperationDto>(
        `${this.apiBase}/source-management/sources/${encodeURIComponent(sourceId)}`,
      ),
    );
  }

  getSourceManagementOperation(operationId: string): Promise<SourceManagementOperationDto> {
    return firstValueFrom(
      this.http.get<SourceManagementOperationDto>(
        `${this.apiBase}/source-management/operations/${encodeURIComponent(operationId)}`,
      ),
    );
  }

  getSources(): Promise<readonly SourceDto[]> {
    return firstValueFrom(this.http.get<readonly SourceDto[]>(`${this.apiBase}/sources`));
  }

  listFiles(sourceId: string, path: string): Promise<readonly FileEntryDto[]> {
    const params = new HttpParams().set('sourceId', sourceId).set('path', path);
    return firstValueFrom(this.http.get<readonly FileEntryDto[]>(`${this.apiBase}/files`, { params }));
  }

  async listArchive(
    sourceId: string,
    archivePath: string,
    internalPath: string,
  ): Promise<ArchiveDirectoryDto> {
    const params = new HttpParams()
      .set('sourceId', sourceId)
      .set('archivePath', archivePath)
      .set('path', internalPath);
    const response = await firstValueFrom(
      this.http.get<ArchiveDirectoryTransport>(`${this.apiBase}/archives/entries`, { params }),
    );
    return {
      sourceId: response.sourceId,
      archivePath: response.archivePath,
      path: response.path,
      format: response.format,
      volumeCount: response.volumeCount,
      isReadOnly: true,
      entries: response.entries.map((entry) => ({
        name: entry.name,
        relativePath: entry.path,
        type: entry.type,
        size: entry.size,
        modifiedAt: entry.modifiedAt,
        extension: entry.extension,
        isReadOnly: true,
        isSymbolicLink: false,
        attributes: entry.attributes,
        archiveFormatHint: null,
        archiveRole: null,
      })),
    };
  }

  getInfo(sourceId: string, path: string): Promise<FileEntryDto> {
    const params = new HttpParams().set('sourceId', sourceId).set('path', path);
    return firstValueFrom(this.http.get<FileEntryDto>(`${this.apiBase}/files/info`, { params }));
  }

  getUploadLimits(): Promise<UploadLimitsDto> {
    return firstValueFrom(this.http.get<UploadLimitsDto>(`${this.apiBase}/uploads/limits`));
  }

  uploadFiles(target: UploadTarget, files: readonly File[]): Observable<UploadEvent> {
    const formData = new FormData();
    for (const file of files) {
      formData.append('files', file, file.name);
    }

    const params = new HttpParams()
      .set('sourceId', target.sourceId)
      .set('path', target.directoryPath);
    const request = new HttpRequest('POST', `${this.apiBase}/uploads`, formData, {
      params,
      reportProgress: true,
    });

    return this.http.request<UploadResultDto>(request).pipe(
      filter(isUploadTransportEvent),
      map((event): UploadEvent =>
        event.type === HttpEventType.UploadProgress
          ? {
              kind: 'progress',
              loadedBytes: event.loaded,
              totalBytes: event.total ?? null,
            }
          : {
              kind: 'completed',
              result: event.body ?? missingUploadResult(),
            },
      ),
    );
  }

  previewBatchRename(request: BatchRenamePreviewRequestDto): Promise<BatchRenamePreviewDto> {
    return firstValueFrom(
      this.http.post<BatchRenamePreviewDto>(`${this.apiBase}/batch-renames/preview`, request),
    );
  }

  previewRename(request: ExactRenamePreviewRequestDto): Promise<BatchRenamePreviewDto> {
    return firstValueFrom(this.http.post<BatchRenamePreviewDto>(`${this.apiBase}/renames/preview`, request));
  }

  executeBatchRename(planId: string): Promise<BatchRenameOperationDto> {
    return firstValueFrom(
      this.http.post<BatchRenameOperationDto>(
        `${this.apiBase}/batch-renames/${encodeURIComponent(planId)}/execute`,
        {},
      ),
    );
  }

  undoBatchRename(operationId: string): Promise<BatchRenameOperationDto> {
    return firstValueFrom(
      this.http.post<BatchRenameOperationDto>(
        `${this.apiBase}/batch-renames/${encodeURIComponent(operationId)}/undo`,
        {},
      ),
    );
  }

  previewArchiveExtraction(
    request: ArchiveExtractionPreviewRequestDto,
  ): Promise<ArchiveExtractionPreviewDto> {
    return firstValueFrom(
      this.http.post<ArchiveExtractionPreviewDto>(`${this.apiBase}/archive-extractions/preview`, request),
    );
  }

  executeArchiveExtraction(planId: string): Promise<ArchiveExtractionOperationDto> {
    return firstValueFrom(
      this.http.post<ArchiveExtractionOperationDto>(
        `${this.apiBase}/archive-extractions/${encodeURIComponent(planId)}/execute`,
        null,
      ),
    );
  }

  getArchiveExtraction(operationId: string): Promise<ArchiveExtractionOperationDto> {
    return firstValueFrom(
      this.http.get<ArchiveExtractionOperationDto>(
        `${this.apiBase}/archive-extractions/${encodeURIComponent(operationId)}`,
      ),
    );
  }

  cancelArchiveExtraction(operationId: string): Promise<ArchiveExtractionOperationDto> {
    return firstValueFrom(
      this.http.post<ArchiveExtractionOperationDto>(
        `${this.apiBase}/archive-extractions/${encodeURIComponent(operationId)}/cancel`,
        null,
      ),
    );
  }

  previewTextEncoding(request: TextEncodingPreviewRequestDto): Promise<TextEncodingPreviewDto> {
    return firstValueFrom(
      this.http.post<TextEncodingPreviewDto>(`${this.apiBase}/text-encodings/preview`, request),
    );
  }

  executeTextEncoding(planId: string): Promise<TextEncodingOperationDto> {
    return firstValueFrom(
      this.http.post<TextEncodingOperationDto>(
        `${this.apiBase}/text-encodings/${encodeURIComponent(planId)}/execute`,
        null,
      ),
    );
  }

  getTextEncodingOperation(operationId: string): Promise<TextEncodingOperationDto> {
    return firstValueFrom(
      this.http.get<TextEncodingOperationDto>(
        `${this.apiBase}/text-encodings/operations/${encodeURIComponent(operationId)}`,
      ),
    );
  }

  cancelTextEncodingOperation(operationId: string): Promise<TextEncodingOperationDto> {
    return firstValueFrom(
      this.http.post<TextEncodingOperationDto>(
        `${this.apiBase}/text-encodings/operations/${encodeURIComponent(operationId)}/cancel`,
        null,
      ),
    );
  }

  previewFileOperation(request: FileOperationPreviewRequestDto): Promise<FileOperationPreviewDto> {
    return firstValueFrom(
      this.http.post<FileOperationPreviewDto>(`${this.apiBase}/file-operations/preview`, request),
    );
  }

  submitFileOperation(request: FileOperationSubmissionDto): Promise<FileOperationStatusDto> {
    return firstValueFrom(this.http.post<FileOperationStatusDto>(`${this.apiBase}/file-operations`, request));
  }

  listFileOperations(): Promise<readonly FileOperationStatusDto[]> {
    return firstValueFrom(this.http.get<readonly FileOperationStatusDto[]>(`${this.apiBase}/file-operations`));
  }

  getFileOperation(operationId: string): Promise<FileOperationStatusDto> {
    return firstValueFrom(
      this.http.get<FileOperationStatusDto>(
        `${this.apiBase}/file-operations/${encodeURIComponent(operationId)}`,
      ),
    );
  }

  cancelFileOperation(operationId: string): Promise<FileOperationStatusDto> {
    return firstValueFrom(
      this.http.post<FileOperationStatusDto>(
        `${this.apiBase}/file-operations/${encodeURIComponent(operationId)}/cancel`,
        null,
      ),
    );
  }

  acknowledgeFileOperation(operationId: string): Promise<void> {
    return firstValueFrom(
      this.http
        .delete<void>(`${this.apiBase}/file-operations/${encodeURIComponent(operationId)}`)
        .pipe(map(() => undefined)),
    );
  }

  createDirectory(request: CreateDirectoryRequestDto): Promise<FileEntryDto> {
    return firstValueFrom(this.http.post<FileEntryDto>(`${this.apiBase}/directories`, request));
  }

  previewDelete(request: DeletePreviewRequestDto): Promise<DeletePreviewDto> {
    return firstValueFrom(this.http.post<DeletePreviewDto>(`${this.apiBase}/trash/preview-delete`, request));
  }

  submitDelete(request: DeleteSubmissionDto): Promise<FileOperationStatusDto> {
    return firstValueFrom(this.http.post<FileOperationStatusDto>(`${this.apiBase}/trash/delete`, request));
  }

  listTrash(sourceId?: string): Promise<readonly TrashEntryDto[]> {
    const options =
      sourceId === undefined ? {} : { params: new HttpParams().set('sourceId', sourceId) };
    return firstValueFrom(this.http.get<readonly TrashEntryDto[]>(`${this.apiBase}/trash`, options));
  }

  previewRestore(request: RestorePreviewRequestDto): Promise<RestorePreviewDto> {
    return firstValueFrom(this.http.post<RestorePreviewDto>(`${this.apiBase}/trash/preview-restore`, request));
  }

  submitRestore(request: RestoreSubmissionDto): Promise<FileOperationStatusDto> {
    return firstValueFrom(this.http.post<FileOperationStatusDto>(`${this.apiBase}/trash/restore`, request));
  }

  permanentlyDeleteTrash(request: TrashPermanentDeleteRequestDto): Promise<FileOperationStatusDto> {
    return firstValueFrom(
      this.http.delete<FileOperationStatusDto>(`${this.apiBase}/trash/items`, { body: request }),
    );
  }

  emptyTrash(request: EmptyTrashRequestDto): Promise<FileOperationStatusDto> {
    return firstValueFrom(
      this.http.delete<FileOperationStatusDto>(`${this.apiBase}/trash`, { body: request }),
    );
  }

  createMediaPreview(request: CreateMediaPreviewRequestDto): Promise<MediaPreviewDto> {
    return firstValueFrom(this.http.post<MediaPreviewDto>(`${this.apiBase}/media-previews`, request));
  }

  getMediaPreview(sessionId: string): Promise<MediaPreviewDto> {
    return firstValueFrom(
      this.http.get<MediaPreviewDto>(`${this.apiBase}/media-previews/${encodeURIComponent(sessionId)}`),
    );
  }

  selectMediaPreviewSubtitle(
    sessionId: string,
    subtitlePath: string,
    sourceEncoding?: TextEncodingKind,
    encodingReviewed?: boolean,
  ): Promise<MediaPreviewDto> {
    return firstValueFrom(
      this.http.put<MediaPreviewDto>(
        `${this.apiBase}/media-previews/${encodeURIComponent(sessionId)}/subtitle`,
        {
          subtitlePath,
          ...(sourceEncoding === undefined ? {} : { sourceEncoding }),
          ...(encodingReviewed === undefined ? {} : { encodingReviewed }),
        },
      ),
    );
  }

  getSubtitleRepairCapabilities(): Promise<SubtitleRepairCapabilitiesDto> {
    return firstValueFrom(this.http.get<SubtitleRepairCapabilitiesDto>(`${this.apiBase}/media-previews/repair-capabilities`));
  }

  startSubtitleRepair(sessionId: string): Promise<SubtitleRepairStatusDto> {
    return firstValueFrom(this.http.post<SubtitleRepairStatusDto>(this.subtitleRepairUrl(sessionId), null));
  }

  getSubtitleRepair(sessionId: string): Promise<SubtitleRepairStatusDto> {
    return firstValueFrom(this.http.get<SubtitleRepairStatusDto>(this.subtitleRepairUrl(sessionId)));
  }

  cancelSubtitleRepair(sessionId: string): Promise<SubtitleRepairStatusDto> {
    return firstValueFrom(this.http.delete<SubtitleRepairStatusDto>(this.subtitleRepairUrl(sessionId)));
  }

  requestMediaPreviewFallback(sessionId: string): Promise<MediaPreviewDto> {
    return firstValueFrom(
      this.http.post<MediaPreviewDto>(
        `${this.apiBase}/media-previews/${encodeURIComponent(sessionId)}/fallback`,
        null,
      ),
    );
  }

  planMediaPreviewSubtitleSave(
    sessionId: string,
    offsetMilliseconds: number,
    timeScale?: number,
  ): Promise<SubtitleSavePlanDto> {
    return firstValueFrom(
      this.http.post<SubtitleSavePlanDto>(
        `${this.apiBase}/media-previews/${encodeURIComponent(sessionId)}/subtitle-save-plans`,
        { offsetMilliseconds, ...(timeScale === undefined ? {} : { timeScale }) },
      ),
    );
  }

  executeMediaPreviewSubtitleSave(planId: string): Promise<SubtitleSaveResultDto> {
    return firstValueFrom(
      this.http.post<SubtitleSaveResultDto>(
        `${this.apiBase}/media-previews/subtitle-save-plans/${encodeURIComponent(planId)}/execute`,
        null,
      ),
    );
  }

  closeMediaPreview(sessionId: string): Promise<void> {
    return firstValueFrom(
      this.http
        .delete<void>(`${this.apiBase}/media-previews/${encodeURIComponent(sessionId)}`)
        .pipe(map(() => undefined)),
    );
  }

  mediaPreviewContentUrl(sessionId: string): string {
    return `${this.apiBase}/media-previews/${encodeURIComponent(sessionId)}/content`;
  }

  mediaPreviewHlsUrl(sessionId: string, assetName: string): string {
    return `${this.apiBase}/media-previews/${encodeURIComponent(sessionId)}/hls/${encodeURIComponent(assetName)}`;
  }
  private subtitleRepairUrl(sessionId: string): string {
    return `${this.apiBase}/media-previews/${encodeURIComponent(sessionId)}/repair`;
  }
}

function isUploadTransportEvent(
  event: HttpEvent<UploadResultDto>,
): event is HttpUploadProgressEvent | HttpResponse<UploadResultDto> {
  return event.type === HttpEventType.UploadProgress || event.type === HttpEventType.Response;
}

function missingUploadResult(): never {
  throw new Error('The upload response did not contain a result.');
}

function supportBundleFileName(contentDisposition: string | null): string {
  const fallback = `reachcommander-support-${new Date()
    .toISOString()
    .replace(/[-:]/g, '')
    .replace(/\.\d{3}Z$/, 'Z')}.zip`;
  const encoded = contentDisposition?.match(/filename\*=UTF-8''([^;]+)/i)?.[1];
  const plain = contentDisposition?.match(/filename="?([^";]+)"?/i)?.[1];
  let candidate = encoded ?? plain ?? '';
  try {
    candidate = decodeURIComponent(candidate);
  } catch {
    return fallback;
  }
  return /^reachcommander-support-\d{8}T\d{6}Z\.zip$/.test(candidate) ? candidate : fallback;
}

interface ArchiveDirectoryTransport {
  readonly sourceId: string;
  readonly archivePath: string;
  readonly path: string;
  readonly format: ArchiveFormat;
  readonly volumeCount: number;
  readonly isReadOnly: true;
  readonly entries: readonly ArchiveEntryTransport[];
}

interface ArchiveEntryTransport {
  readonly path: string;
  readonly name: string;
  readonly type: FileEntryDto['type'];
  readonly size: number | null;
  readonly modifiedAt: string | null;
  readonly extension: string | null;
  readonly attributes: string;
}
