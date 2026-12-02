# Hosting under a path

ReachCommander can serve its API, Angular shell, static assets and PWA under a
configured path such as `/rc/`. The default remains root hosting.

Use the same path in both places:

| Setting | Root (default) | Example |
| --- | --- | --- |
| Backend `ReachCommander__PathBase` | empty | `/rc` |
| Angular build `--base-href` / publish `AngularBaseHref` | `/` | `/rc/` |

The backend setting is case-sensitive and accepts slash-separated segments using
letters, digits, hyphens and underscores. It must start with `/` and have no trailing
slash; an empty value selects root hosting. Invalid values stop startup. The frontend
must be rebuilt when this setting changes. No proxy HTML or JavaScript rewriting is
needed or supported.

## Docker source build

From the repository root:

```bash
docker build --build-arg REACHCOMMANDER_PATH_BASE=/rc -t reachcommander:rc .
```

The build argument sets Angular's base href and the image's
`ReachCommander__PathBase` environment default together. The image health check uses
`/rc/health`. With no build argument the existing root behavior is retained. Do not
override the runtime path without building matching frontend assets.

Use this image in your existing deployment-specific Compose configuration. Preserve
its service/container identity, port bindings, source mounts, writable data mount,
UID/GID, read-only filesystem, capability restrictions and resource limits. If that
configuration overrides the image's health check, update its probe to `/rc/health`.
Keep the upstream port on loopback or the private proxy network.

## Native frontend and backend publish

From the repository root, the supported combined publish builds and verifies the
matching Angular production assets automatically:

```powershell
dotnet publish src/ReachCommander.Api -c Release -o artifacts/publish-rc -p:AngularBaseHref=/rc/
$env:ReachCommander__PathBase = '/rc'
# Keep the deployment's existing SourcesPath, Authentication:DataPath and proxy settings.
Push-Location artifacts/publish-rc
dotnet ReachCommander.Api.dll --urls http://127.0.0.1:8092
Pop-Location
```

For a frontend-only build, or when assembling an existing release pipeline:

```powershell
Push-Location client/reach-commander-ui
npm ci
npm test -- --watch=false
npm run test:pwa
npm run build -- --base-href /rc/
npm run verify:pwa -- /rc/
Pop-Location
dotnet publish src/ReachCommander.Api -c Release -o artifacts/publish-rc -p:BuildAngularOnPublish=false
```

The frontend is in `client/reach-commander-ui/dist/reach-commander-ui/browser` and is
copied into the publish directory's `wwwroot`. The archive worker remains in
`archive-worker`. `BuildAngularOnPublish=false` uses the last frontend build, so
verify its base href before packaging. The manifest uses URLs relative to its own
location; `start_url` and `scope` resolve to `/rc/`. Its `id` is intentionally omitted
so the standard identity defaults to the scoped `start_url`; a literal `id: "./"`
would resolve against the origin root and collide with a root PWA. See the
[W3C identity algorithm](https://www.w3.org/TR/appmanifest/#id-member). Angular
generates asset URLs and navigation rules from the same base href. API requests,
including auth, subtitles and direct media/HLS URLs, stay under `/rc/api`.

The test runner uses jsdom storage. On Node versions that provide an incompatible
experimental global `localStorage` (including Node 26), set
`$env:NODE_OPTIONS='--no-experimental-webstorage'` for the test command. The Docker
build uses Node 24.

## Reverse proxy contract

Forward `/rc/...` to the backend **with `/rc` preserved**. Do not strip the prefix or
set `X-Forwarded-Prefix`; the backend uses its fixed configuration. `/rc` redirects
to `/rc/` with a relative 308 response that preserves the query. Requests outside
the configured base return 404, including `/`, `/api/...`, `/health`, and similarly
named paths such as `/rc-other`.

Forward HTTPS scheme information only through the existing trusted-proxy settings:
one `X-Forwarded-Proto: https` hop from loopback or an explicitly configured proxy.
`ReverseProxy__KnownProxies__0` can identify a fixed proxy address. Container
deployments may use the existing exact-network-gateway trust option. Do not enable
insecure HTTP cookies to compensate for a proxy configuration error. A proxy may
send the backend's local Host authority: this path feature does not introduce
forwarded-host trust or relax the existing authentication/antiforgery policies.

Useful deployment probes are `/rc/health` (200), `/rc/api/auth/session` (JSON),
`/rc/api/sources` (401 before login), `/rc/` (HTML), `/` (404), and a mutation without
an antiforgery header (400 after authentication). Validate login/logout and a normal
file listing in a browser before opening access. Building and unit/integration
testing do not replace Docker, browser, or deployment validation.

## Existing installations and rollback

Before moving an existing root installation, log out at its old URL. Unregister its
old root-scoped ReachCommander service worker and remove its old shell cache through
browser application tools; uninstall the old PWA if installed. Its old `/` scope
would otherwise still cover the launcher and sibling apps. Reinstall the PWA from
`/rc/` after the move. Remove only ReachCommander-owned browser artifacts, preserving
other applications' data. Persisted account records and Data Protection keys must be
retained together; a path change does not require account reset or key rotation.

For a custom Compose deployment, record the effective Compose project/files/service,
current image ID/digest, mounts, runtime identity, health check, networks and port
bindings first. Stop active file operations, retain a protected backup of the existing
deployment and application data, then recreate only the ReachCommander service with
the matching image/path. Preserve every source and authentication-data mount. Keep
the previous image and configuration available. Rollback restores the prior image,
runtime path and health check as one unit and verifies the old health URL. Never use
`down -v`, delete account/key files, or recreate unrelated services as part of this
change.

The Ubuntu release installer/updater currently accepts only its trusted published
digest scheme and manages protected current/previous-image state. A locally tagged
path-specific build is a custom source deployment, not an installer update. Do not
rewrite its protected image records or use the UI updater to install a local tag.
Before changing an installer-managed deployment, inspect its exact Compose files,
updater integration and optional subtitle worker pairing and preserve that state.
The stock release images and installer update flow remain root-hosted unless built
and packaged with this configuration. Future root-hosted image updates must not be
applied over a path-hosted frontend/runtime pair.

## Security boundary

Cookie paths and worker scopes do not isolate applications on a shared origin.
JavaScript in any sibling application can make same-origin requests to ReachCommander
using the browser's session and can read shared browser storage. Only mutually
trusted apps should share an origin; use separate origins for isolation. The scoped
build retains HttpOnly/Strict/Secure cookie policy, authentication, rate limiting,
antiforgery validation, and the existing proxy trust boundary.
