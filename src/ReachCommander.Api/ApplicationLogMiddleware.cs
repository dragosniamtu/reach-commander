using Microsoft.AspNetCore.Diagnostics;
using Microsoft.AspNetCore.Mvc.Controllers;
using ReachCommander.Application.Diagnostics;
using ReachCommander.Application.MediaPreviews;

namespace ReachCommander.Api;

public sealed class ApplicationLogMiddleware(RequestDelegate next, RecentApplicationLog log)
{
    public Task InvokeAsync(HttpContext context)
    {
        var action = context.GetEndpoint()?.Metadata.GetMetadata<ControllerActionDescriptor>();
        if (action is not null && action.ControllerName is not ("Authentication" or "Logs"))
        {
            // Read the final status after exception handling. Keep only static action metadata,
            // never a request path, query, payload, response body or exception message.
            context.Response.OnStarting(() =>
            {
                var status = context.Response.StatusCode;
                if (status >= 400)
                {
                    var error = context.Features.Get<IExceptionHandlerFeature>()?.Error as MediaPreviewException;
                    var area = action.ControllerName switch
                    {
                        "SubtitleRepair" => "Subtitle repair",
                        "MediaPreviews" when action.ActionName.Contains("Subtitle", StringComparison.Ordinal) => "Subtitle repair",
                        "MediaPreviews" => "Media preview",
                        "SubtitleJobs" => "Subtitle generation",
                        _ => $"{action.ControllerName} · {action.ActionName}",
                    };
                    log.Failure(area, error?.Code, status);
                }
                else if (status < 300)
                {
                    RecordOperation(action.ControllerName, action.ActionName);
                }
                return Task.CompletedTask;
            });
        }
        return next(context);
    }

    // Exclude successful polling, browsing and media streaming requests.
    private void RecordOperation(string controller, string action)
    {
        switch (controller, action)
        {
            case ("MediaPreviews", "ExecuteSubtitleSave"):
                log.Info("Subtitle repair", "subtitle_saved", "Saved the corrected subtitle and backed up the original.");
                break;
            case ("MediaPreviews", "Fallback"):
                log.Info("Media preview", "preview_fallback", "Requested browser-compatible playback.");
                break;
            case ("SubtitleJobs", "Submit"):
                log.Info("Subtitles", "subtitle_job_submitted", "Submitted a subtitle generation job.");
                break;
            case ("SystemUpdates", "Apply"):
                log.Info("System", "update_requested", "Requested a system update.");
                break;
            default:
                var operation = (controller, action) switch
                {
                    ("FileOperations", "Submit") => "File operation",
                    ("ArchiveExtractions", "Execute") => "Archive extraction",
                    ("BatchRenames", "Execute") => "Rename",
                    ("BatchRenames", "Undo") => "Undo rename",
                    ("TextEncodings", "Execute") => "Text conversion",
                    ("Trash", "SubmitDelete") => "Delete",
                    ("Trash", "SubmitRestore") => "Restore from trash",
                    ("Trash", "PermanentlyDelete") => "Permanent deletion",
                    ("Trash", "EmptyTrash") => "Empty trash",
                    ("SourceManagement", "Add") => "Add source",
                    ("SourceManagement", "Remove") => "Remove source",
                    ("Uploads", "Upload") => "Upload",
                    ("Directories", "Create") => "Create directory",
                    _ => null,
                };
                if (operation is not null) log.Info("Files", "operation_requested", $"{operation} request accepted.");
                break;
        }
    }
}
