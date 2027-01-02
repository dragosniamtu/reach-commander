using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using ReachCommander.Application.Diagnostics;

namespace ReachCommander.Api.Controllers;

[ApiController]
[Authorize]
[Route("api/logs")]
[ResponseCache(NoStore = true, Location = ResponseCacheLocation.None)]
public sealed class LogsController(RecentApplicationLog log) : ControllerBase
{
    [HttpGet]
    public ApplicationLogEntry[] Get() => log.Snapshot();
}
