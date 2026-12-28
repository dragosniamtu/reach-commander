import { DestroyRef } from '@angular/core';
import {
  FileOperationConflictDecision,
  FileOperationPreviewDto,
  FileOperationStatusDto,
} from '../../../core/api/api.models';
import { CommanderApiTestBase } from '../../../testing/commander-api-test-base';
import { CapturedFileOperationContext } from '../../../core/state/file-operation.models';
import { FileOperationScheduler, FileOperationStore } from './file-operation.store';

describe('FileOperationStore', () => {
  let api: FakeFileOperationApi;
  let scheduler: FakeScheduler;
  let store: FileOperationStore;
  let destroy: () => void;

  beforeEach(() => {
    api = new FakeFileOperationApi();
    scheduler = new FakeScheduler();
    const callbacks: Array<() => void> = [];
    destroy = () => callbacks.splice(0).forEach((callback) => callback());
    store = new FileOperationStore(api, scheduler, {
      destroyed: false,
      onDestroy: (callback: () => void) => {
        callbacks.push(callback);
        return () => undefined;
      },
    } as unknown as DestroyRef);
  });

  it('previews an immutable capture and ignores a slower obsolete destination response', async () => {
    const context = operationContext();
    const first = deferred<FileOperationPreviewDto>();
    api.previewResults.push(first.promise, Promise.resolve(preview({
      planId: 'new-plan',
      destinationLogicalDirectory: '/New',
    })));

    const opening = store.open('copy', context);
    context.logicalPaths.push('/later.txt');
    const changing = store.setDestination('/New');
    first.resolve(preview({ planId: 'old-plan', destinationLogicalDirectory: '/Old' }));
    await Promise.all([opening, changing]);

    expect(store.context()?.logicalPaths).toEqual(['/alpha.txt']);
    expect(store.preview()?.planId).toBe('new-plan');
    expect(store.destination()).toBe('/New');
    expect(api.previewRequests[1]?.logicalPaths).toEqual(['/alpha.txt']);
  });

  it('uses the original name by default and submits only the latest edited move plan', async () => {
    api.previewResults.push(Promise.resolve(previewWithConflicts()));
    await store.open('move', operationContext());
    expect(store.destination()).toBe('/Old/alpha.txt');
    expect(api.previewRequests[0].destinationLogicalDirectory).toBe('/Old');
    expect(api.previewRequests[0]).not.toHaveProperty('destinationFileName');
    store.setConflictDecision('one', 'overwrite');

    await store.setDestination('/Old/draft');
    await store.setDestination('/Old/draft.txt');
    expect(store.conflictDecisions().size).toBe(0);
    expect(store.canSubmit()).toBe(false);
    expect(scheduler.pending).toBe(1);
    await store.submit();
    expect(api.submissions).toEqual([]);

    const slow = deferred<FileOperationPreviewDto>();
    api.previewResults.push(slow.promise);
    const started = scheduler.runNext();
    expect(api.previewRequests[1].destinationFileName).toBe('draft.txt');
    await store.setDestination('/New/final.txt');
    api.previewResults.push(Promise.resolve(preview({
      planId: 'final-plan', destinationFileName: 'final.txt', destinationLogicalDirectory: '/New',
    })));
    await scheduler.runNext();
    expect(scheduler.pending).toBe(0);
    slow.resolve(preview({ planId: 'old-plan', destinationFileName: 'draft.txt' }));
    await started;
    expect(api.previewRequests[2]).toMatchObject({
      destinationFileName: 'final.txt', destinationLogicalDirectory: '/New',
    });
    await store.submit();
    expect(api.submissions).toEqual([{ planId: 'final-plan', resolutions: [] }]);
  });

  it('accepts a new folder and name in one edit, including paths at the source root', async () => {
    await store.open('move', { ...operationContext(), destinationLogicalDirectory: '/' });
    expect(store.destination()).toBe('/alpha.txt');
    api.previewResults.push(Promise.resolve(preview({
      destinationLogicalDirectory: '/Shows/Season 1', destinationFileName: 'Pilot.ro.srt',
    })));
    await store.setDestination('\\Shows\\Season 1\\Pilot.ro.srt');
    await scheduler.runNext();
    expect(api.previewRequests.at(-1)).toMatchObject({
      destinationLogicalDirectory: '/Shows/Season 1', destinationFileName: 'Pilot.ro.srt',
    });
    expect(store.canSubmit()).toBe(true);

    await store.setDestination('/Archive/alpha.txt');
    await scheduler.runNext();
    expect(api.previewRequests.at(-1).destinationLogicalDirectory).toBe('/Archive');
    expect(api.previewRequests.at(-1)).not.toHaveProperty('destinationFileName');
  });

  it('blocks missing file names and unsafe paths before requesting a preview', async () => {
    await store.open('move', operationContext());
    for (const invalid of ['', '  ', '/', '/Old/', '/Old/  ', '/Old/.', '/Old/..', '../escape',
        '/Old/../escape.txt', 'C:\\private\\file.txt', '//server/folder/file.txt', '/Old/bad\0file']) {
      await store.setDestination(invalid);
      expect(store.error()).toBeTruthy();
      expect(store.canSubmit()).toBe(false);
      expect(scheduler.pending).toBe(0);
    }
    expect(api.previewRequests).toHaveLength(1);
  });

  it('keeps a bare filename in the default folder and blocks previews that ignore a rename', async () => {
    await store.open('move', operationContext());
    await store.setDestination('new.txt');
    await scheduler.runNext();
    expect(api.previewRequests.at(-1)).toMatchObject({
      destinationLogicalDirectory: '/Old', destinationFileName: 'new.txt',
    });
    expect(store.canSubmit()).toBe(false);
    expect(store.error()).toBeTruthy();

    await store.setDestination('alpha.txt');
    await scheduler.runNext();
    expect(api.previewRequests.at(-1)).not.toHaveProperty('destinationFileName');
    expect(store.canSubmit()).toBe(true);
  });

  it('cancels pending edits on close and keeps a directory-only destination for copies and folders', async () => {
    await store.open('move', operationContext());
    await store.setDestination('/Old/other.txt');
    store.closeConfirmation();
    expect(scheduler.pending).toBe(0);
    await store.open('copy', operationContext());
    expect(store.destination()).toBe('/Old');
    await store.open('move', { ...operationContext(), singleFileName: undefined });
    expect(store.destination()).toBe('/Old');
    await store.setDestination('/New/');
    expect(store.destination()).toBe('/New/');
    await store.setDestination('/New/Folder');
    await scheduler.runNext();
    expect(api.previewRequests.at(-1).destinationLogicalDirectory).toBe('/New/Folder');
    expect(api.previewRequests.at(-1)).not.toHaveProperty('destinationFileName');
  });

  it('requires an explicit root slash for a folder move when the path is cleared', async () => {
    await store.open('move', { ...operationContext(), singleFileName: undefined });
    await store.setDestination('');
    expect(store.canSubmit()).toBe(false);
    expect(store.error()).toBeTruthy();
    await store.setDestination('/');
    await scheduler.runNext();
    expect(store.canSubmit()).toBe(true);
    expect(api.previewRequests.at(-1).destinationLogicalDirectory).toBe('/');
  });

  it('requires every conflict decision and can apply one allowed decision to remaining rows', async () => {
    api.previewResults.push(Promise.resolve(previewWithConflicts()));
    await store.open('copy', operationContext());

    expect(store.canSubmit()).toBe(false);
    store.setConflictDecision('one', 'createUniqueName', true);

    expect([...store.conflictDecisions().entries()]).toEqual([
      ['one', 'createUniqueName'],
      ['two', 'createUniqueName'],
    ]);
    expect(store.canSubmit()).toBe(true);
  });

  it('submits resolutions, blocks in a modal, backgrounds, and restores progress', async () => {
    api.previewResults.push(Promise.resolve(previewWithConflicts()));
    api.submitResult = status({ phase: 'queued' });
    await store.open('copy', operationContext());
    store.setConflictDecision('one', 'skip', true);

    await store.submit();
    expect(api.submissions[0]).toEqual({
      planId: 'plan-id',
      resolutions: [
        { conflictId: 'one', decision: 'skip' },
        { conflictId: 'two', decision: 'skip' },
      ],
    });
    expect(store.dialog()).toBe('progress');
    expect(store.presentation()).toBe('modal');
    expect(scheduler.delays).toEqual([750]);

    store.background();
    expect(store.presentation()).toBe('background');
    store.restoreProgress('operation-id');
    expect(store.presentation()).toBe('modal');
  });

  it.each(['copy', 'move'] as const)('refreshes the captured %s panes after OK closes the result', async (kind) => {
    const refresh = vi.fn();
    store.setRefreshHandler(refresh);
    await store.open(kind, operationContext());
    await store.submit();
    const completed = status({ kind, phase: 'completed' });
    api.statusResults.set(completed.operationId, completed);
    await scheduler.runNext();

    expect(store.dialog()).toBe('progress');
    expect(refresh).not.toHaveBeenCalled();
    await store.acknowledge(completed.operationId);

    expect(store.dialog()).toBe('closed');
    expect(refresh).toHaveBeenCalledExactlyOnceWith(completed, expect.objectContaining({
      kind, sourceId: 'downloads', destinationSourceId: 'media',
    }));
  });

  it.each(['trash', 'permanentDelete'] as const)('refreshes %s on completion and when its result is closed', async (kind) => {
    const refresh = vi.fn();
    store.setRefreshHandler(refresh);
    const completed = status({ kind, phase: 'completed' });
    store.track(status({ kind, phase: 'queued' }));
    api.statusResults.set(completed.operationId, completed);
    await scheduler.runNext();
    expect(refresh).toHaveBeenCalledExactlyOnceWith(completed, null);

    store.restoreProgress(completed.operationId);
    await store.acknowledge(completed.operationId);
    expect(refresh).toHaveBeenCalledTimes(2);
    expect(store.dialog()).toBe('closed');
  });

  it('refreshes restored results only after a successful acknowledgement', async () => {
    const refresh = vi.fn();
    store.setRefreshHandler(refresh);
    const completed = status({ phase: 'completedWithErrors' });
    api.listResult = [completed];
    await store.restoreTasks();
    store.restoreProgress(completed.operationId);
    vi.spyOn(api, 'acknowledgeFileOperation').mockRejectedValueOnce(new Error());
    await store.acknowledge(completed.operationId);
    expect(store.dialog()).toBe('progress');
    expect(refresh).not.toHaveBeenCalled();

    await store.acknowledge(completed.operationId);
    expect(refresh).toHaveBeenCalledExactlyOnceWith(completed, null);
  });

  it('keeps refreshing a backgrounded transfer once it finishes', async () => {
    const refresh = vi.fn();
    store.setRefreshHandler(refresh);
    await store.open('move', operationContext());
    await store.submit();
    store.background();
    expect(refresh).not.toHaveBeenCalled();
    const completed = status({ kind: 'move', phase: 'completed' });
    api.statusResults.set(completed.operationId, completed);
    await scheduler.runNext();
    expect(refresh).toHaveBeenCalledExactlyOnceWith(completed, store.context());
  });

  it('uses one polling timer and refreshes once on a terminal transition', async () => {
    const completed = vi.fn();
    store.setRefreshHandler(completed);
    store.track(status({ phase: 'queued' }));
    store.track(status({ operationId: 'second', phase: 'running' }));
    expect(scheduler.pending).toBe(1);

    api.statusResults.set('operation-id', status({ phase: 'completed' }));
    api.statusResults.set('second', status({ operationId: 'second', phase: 'running' }));
    await scheduler.runNext();

    expect(completed).toHaveBeenCalledOnce();
    expect(completed).toHaveBeenCalledWith(
      expect.objectContaining({ operationId: 'operation-id', phase: 'completed' }),
      null,
    );
    expect(scheduler.pending).toBe(1);

    store.track(status({ phase: 'completed' }));
    expect(completed).toHaveBeenCalledOnce();
  });

  it('restores server jobs and reset clears polling without cancelling them', async () => {
    api.listResult = [status({ phase: 'running' })];
    await store.restoreTasks();

    expect(store.tasks()).toHaveLength(1);
    expect(scheduler.pending).toBe(1);
    store.resetProtectedState();

    expect(store.tasks()).toEqual([]);
    expect(scheduler.pending).toBe(0);
    expect(api.cancelRequests).toEqual([]);
  });

  it('cancels polling on destruction and acknowledges terminal tasks', async () => {
    store.track(status({ phase: 'running' }));
    expect(scheduler.pending).toBe(1);
    destroy();
    expect(scheduler.pending).toBe(0);

    store.track(status({ phase: 'completed' }));
    await store.acknowledge('operation-id');
    expect(api.acknowledgeRequests).toEqual(['operation-id']);
    expect(store.tasks()).toEqual([]);
  });
});

function operationContext(): CapturedFileOperationContext & { logicalPaths: string[] } {
  return {
    kind: 'copy', sourceId: 'downloads', logicalPaths: ['/alpha.txt'],
    destinationSourceId: 'media', destinationLogicalDirectory: '/Old',
    selectedNames: ['alpha.txt'], singleFileName: 'alpha.txt', knownTotalBytes: 1,
  };
}

function preview(overrides: Partial<FileOperationPreviewDto> = {}): FileOperationPreviewDto {
  return {
    kind: 'copy', sourceId: 'downloads', logicalPaths: ['/alpha.txt'],
    destinationSourceId: 'media', destinationLogicalDirectory: '/Old',
    planId: 'plan-id', expiresAt: '2026-08-25T10:00:00Z', totalItems: 1, totalBytes: 1,
    conflicts: [], warnings: [], ...overrides,
  };
}

function previewWithConflicts(): FileOperationPreviewDto {
  return preview({ conflicts: [
    conflict('one', '/one.txt', ['overwrite', 'skip', 'createUniqueName']),
    conflict('two', '/two.txt', ['skip', 'createUniqueName']),
  ] });
}

function conflict(
  conflictId: string,
  destinationLogicalPath: string,
  allowedDecisions: readonly FileOperationConflictDecision[],
) {
  return {
    conflictId, sourceLogicalPath: destinationLogicalPath, destinationLogicalPath,
    sourceType: 'file' as const, destinationType: 'file' as const, allowedDecisions,
  };
}

function status(overrides: Partial<FileOperationStatusDto> = {}): FileOperationStatusDto {
  return {
    operationId: 'operation-id', kind: 'copy', phase: 'running', queuePosition: 0,
    createdAt: '2026-08-25T09:00:00Z', updatedAt: '2026-08-25T09:00:01Z',
    progress: {
      currentLogicalName: 'alpha.txt', completedItems: 0, totalItems: 1,
      completedBytes: 0, totalBytes: 1, percentage: 0, bytesPerSecond: null,
      elapsed: '00:00:01', estimatedRemaining: null,
    },
    outcomes: [], warnings: [], acknowledged: false, ...overrides,
  };
}

class FakeScheduler implements FileOperationScheduler {
  private callbacks: Array<() => Promise<void> | void> = [];
  readonly delays: number[] = [];
  get pending(): number { return this.callbacks.length; }
  schedule(callback: () => Promise<void> | void, delay: number): unknown {
    this.callbacks.push(callback);
    this.delays.push(delay);
    return callback;
  }
  cancel(handle: unknown): void {
    this.callbacks = this.callbacks.filter((callback) => callback !== handle);
  }
  async runNext(): Promise<void> { await this.callbacks.shift()?.(); }
}

class FakeFileOperationApi extends CommanderApiTestBase {
  readonly previewRequests: any[] = [];
  readonly previewResults: Array<Promise<FileOperationPreviewDto>> = [];
  readonly submissions: any[] = [];
  readonly statusResults = new Map<string, FileOperationStatusDto>();
  readonly cancelRequests: string[] = [];
  readonly acknowledgeRequests: string[] = [];
  submitResult = status({ phase: 'queued' });
  listResult: readonly FileOperationStatusDto[] = [];

  override previewFileOperation(request: any): Promise<FileOperationPreviewDto> {
    this.previewRequests.push(request);
    return this.previewResults.shift() ?? Promise.resolve(preview());
  }
  override submitFileOperation(request: any): Promise<FileOperationStatusDto> {
    this.submissions.push(request);
    return Promise.resolve(this.submitResult);
  }
  override listFileOperations(): Promise<readonly FileOperationStatusDto[]> {
    return Promise.resolve(this.listResult);
  }
  override getFileOperation(operationId: string): Promise<FileOperationStatusDto> {
    return Promise.resolve(this.statusResults.get(operationId) ?? status({ operationId }));
  }
  override cancelFileOperation(operationId: string): Promise<FileOperationStatusDto> {
    this.cancelRequests.push(operationId);
    return Promise.resolve(status({ operationId, phase: 'cancelled' }));
  }
  override acknowledgeFileOperation(operationId: string): Promise<void> {
    this.acknowledgeRequests.push(operationId);
    return Promise.resolve();
  }

  override getSystemMetrics(): any { throw new Error('unused'); }
  override getSources(): any { throw new Error('unused'); }
  override listFiles(): any { throw new Error('unused'); }
  override listArchive(): any { throw new Error('unused'); }
  override getInfo(): any { throw new Error('unused'); }
  override getUploadLimits(): any { throw new Error('unused'); }
  override uploadFiles(): any { throw new Error('unused'); }
  override previewBatchRename(): any { throw new Error('unused'); }
  override executeBatchRename(): any { throw new Error('unused'); }
  override undoBatchRename(): any { throw new Error('unused'); }
  override previewArchiveExtraction(): any { throw new Error('unused'); }
  override executeArchiveExtraction(): any { throw new Error('unused'); }
  override getArchiveExtraction(): any { throw new Error('unused'); }
  override cancelArchiveExtraction(): any { throw new Error('unused'); }
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((complete, fail) => { resolve = complete; reject = fail; });
  return { promise, resolve, reject };
}
