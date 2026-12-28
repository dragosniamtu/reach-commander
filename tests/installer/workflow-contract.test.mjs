import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const workflowUrl = new URL('../../.github/workflows/ci.yml', import.meta.url);
const installerUrl = new URL('../../deploy/install.sh', import.meta.url);
const commandUrl = new URL('../../deploy/reachcommander', import.meta.url);
const dockerignoreUrl = new URL('../../.dockerignore', import.meta.url);
const containerOperationsSmokeUrl = new URL(
  '../../tools/container_file_operations_smoke.py',
  import.meta.url,
);
const containerMediaPreviewSmokeUrl = new URL(
  '../../tools/container_media_preview_smoke.py',
  import.meta.url,
);
const dockerfileUrl = new URL('../../Dockerfile', import.meta.url);
const ffmpegNoticeUrl = new URL('../../THIRD-PARTY-NOTICES-FFMPEG.md', import.meta.url);

async function workflow() {
  return readFile(workflowUrl, 'utf8');
}

test('push triggers include master and semantic-looking version tags', async () => {
  const content = await workflow();
  assert.match(content, /push:\s*\n\s+branches:\s*\[master\]/);
  assert.match(content, /tags:\s*\['v\*'\]/);
  assert.match(content, /pull_request:\s*\n\s+branches:\s*\[master\]/);
});

test('diagnostic uploads use the current Node 24 artifact action', async () => {
  const content = await workflow();
  const uploads = content.match(/uses: actions\/upload-artifact@v7/g) ?? [];

  assert.equal(uploads.length, 4);
  assert.doesNotMatch(content, /uses: actions\/upload-artifact@v4/);
});

test('updater socket polling uses its bounded arithmetic counter', async () => {
  const installer = await readFile(installerUrl, 'utf8');

  assert.match(
    installer,
    /for \(\( attempt = 0; attempt < 100; attempt\+\+ \)\); do/,
  );
  assert.doesNotMatch(installer, /for attempt in \{1\.\.100\}; do/);
});

test('application data validation narrowly accepts generated media preview assets', async () => {
  const installer = await readFile(installerUrl, 'utf8');
  const command = await readFile(commandUrl, 'utf8');

  assert.match(installer, /auth \| keys \| file-operations \| media-previews/);
  assert.match(
    installer,
    /\^media-previews\/\[0-9a-f\]\{32\}\$/,
  );
  assert.match(
    installer,
    /\^media-previews\/\[0-9a-f\]\{32\}\/\(index\\\.m3u8\|segment-\[0-9\]\{6\}\\\.ts\)\$/,
  );
  assert.match(command, /data\/media-previews\|/);
  assert.match(command, /\^data\/media-previews\/\[0-9a-f\]\{32\}\$/);
  assert.match(
    command,
    /\^data\/media-previews\/\[0-9a-f\]\{32\}\/\(index\\\.m3u8\|segment-\[0-9\]\{6\}\\\.ts\)\$/,
  );
  assert.match(
    command,
    /find "\$RC_INSTALL_ROOT\/data\/media-previews" \\\n\s+-xdev -mindepth 1 -maxdepth 1 -type d -print0/,
  );
});

test('installer verification runs inside acceptance before publication', async () => {
  const content = await workflow();
  const acceptanceStart = content.indexOf('  acceptance:');
  const smokeStart = content.indexOf('  container-smoke:');
  assert.notEqual(acceptanceStart, -1);
  assert.notEqual(smokeStart, -1);
  const acceptance = content.slice(acceptanceStart, smokeStart);
  for (const command of [
    'python3 -m unittest tests/installer/test_lan_address.py -v',
    'python3 -m unittest tests/installer/test_render_config.py -v',
    'python3 -m unittest tests/installer/test_source_management.py tests/installer/test_support_bundle.py tests/installer/test_updater_protocol.py tests/installer/test_updater_service.py tests/installer/test_updater_trace.py tests/installer/test_nvidia_metrics.py -v',
    'systemd-analyze verify deploy/systemd/reachcommander-updater.service',
    'bash tests/installer/test_common.sh',
    'bash tests/installer/test_install.sh',
    'bash tests/installer/test_command.sh',
    'bash tests/installer/test_package.sh',
    'node --test tests/installer/release-tags.test.mjs tests/installer/workflow-contract.test.mjs',
    'shellcheck -x --source-path=SCRIPTDIR \\',
  ]) {
    assert.ok(content.includes(command), `missing acceptance command: ${command}`);
  }
  assert.match(
    content,
    /shellcheck -x --source-path=SCRIPTDIR[\s\S]*?deploy\/package-installer\.sh[\s\S]*?tests\/installer\/test_common\.sh[\s\S]*?tests\/installer\/test_install\.sh[\s\S]*?tests\/installer\/test_command\.sh[\s\S]*?tests\/installer\/test_package\.sh/,
  );
  assert.ok(
    content.includes(
      'python3 tools/run_with_annotations.py "Installer ShellCheck failed" shellcheck -x --source-path=SCRIPTDIR',
    ),
  );
  assert.ok(
    content.includes(
      'run: python3 ../../tools/run_with_annotations.py "Browser acceptance failed" npm test',
    ),
  );
  assert.match(content, /sudo apt-get install[^\n]*shellcheck/);
  assert.ok(
    content.includes(
      'python3 tools/run_with_annotations.py "Installer LAN address discovery failed" python3 -m unittest tests/installer/test_lan_address.py -v',
    ),
  );
  assert.ok(
    content.includes(
      'python3 tools/run_with_annotations.py "Installer render configuration failed" python3 -m unittest tests/installer/test_render_config.py -v',
    ),
  );
  assert.ok(
    content.includes(
      'python3 -m unittest tests/ci/test_report_trx.py tests/ci/test_run_with_annotations.py -v',
    ),
  );
  for (const [title, script] of [
    ['Installer common contracts failed', 'test_common.sh'],
    ['Installer installation contracts failed', 'test_install.sh'],
    ['Installer command contracts failed', 'test_command.sh'],
    ['Installer package contracts failed', 'test_package.sh'],
  ]) {
    assert.ok(
      content.includes(
        `python3 tools/run_with_annotations.py "${title}" bash tests/installer/${script}`,
      ),
    );
  }
  const orderedSteps = [
    'name: Test installer LAN address discovery',
    'name: Test installer render configuration',
    'name: Test CI diagnostic reporter',
    'name: Test installer common contracts',
    'name: Test installer installation contracts',
    'name: Test installer command contracts',
    'name: Test installer package contracts',
    'name: Test release workflow and documentation contracts',
    'name: Lint Ubuntu installer scripts',
    'name: Restore .NET dependencies',
  ];
  for (const step of orderedSteps) {
    assert.notEqual(acceptance.indexOf(step), -1, `missing acceptance step: ${step}`);
  }
  for (let index = 1; index < orderedSteps.length; index += 1) {
    assert.ok(
      acceptance.indexOf(orderedSteps[index - 1]) < acceptance.indexOf(orderedSteps[index]),
    );
  }
});

test('failed Ubuntu backend tests are exposed as public TRX annotations', async () => {
  const content = await workflow();
  const backendStart = content.indexOf('  backend:');
  const acceptanceStart = content.indexOf('  acceptance:');
  assert.notEqual(backendStart, -1);
  assert.notEqual(acceptanceStart, -1);
  const backend = content.slice(backendStart, acceptanceStart);

  assert.match(backend, /name: Report failing Ubuntu backend tests/);
  assert.match(backend, /if: failure\(\) && matrix\.os == 'ubuntu-latest'/);
  assert.match(backend, /LogFilePrefix=backend-\$\{\{ matrix\.os \}\}/);
  assert.doesNotMatch(backend, /LogFileName=/);
  assert.match(
    backend,
    /run: python tools\/report_trx\.py "artifacts\/test-results\/\$\{\{ matrix\.os \}\}\/backend-\*\.trx"/,
  );
  assert.ok(
    backend.indexOf('name: Test .NET') <
      backend.indexOf('name: Report failing Ubuntu backend tests') &&
      backend.indexOf('name: Report failing Ubuntu backend tests') <
        backend.indexOf('name: Upload backend diagnostics'),
  );
  assert.ok(
    content.includes(
      'python3 -m unittest tests/ci/test_report_trx.py tests/ci/test_run_with_annotations.py -v',
    ),
  );
});

test('macOS installer contracts run before container publication', async () => {
  const content = await workflow();
  for (const required of [
    'macos-installer:',
    'runs-on: macos-latest',
    'bash tests/installer/macos/test_helpers.sh',
    'bash tests/installer/macos/test_install.sh',
    'deploy/macos/install.sh',
    'tests/installer/macos/test_helpers.sh',
    'tests/installer/macos/test_install.sh',
    'tests/installer/macos/fake-bin/plutil',
    'needs: [backend, acceptance, macos-installer, subtitle-worker]',
  ]) {
    assert.ok(content.includes(required), `CI is missing macOS contract: ${required}`);
  }
});

test('smoke and publication jobs depend on all required gates', async () => {
  const content = await workflow();
  assert.match(
    content,
    /container-smoke:[\s\S]*?needs:\s*\[backend, acceptance, macos-installer, subtitle-worker\]/,
  );
  assert.match(
    content,
    /container-publish:[\s\S]*?needs:\s*\[backend, acceptance, container-smoke, subtitle-inference\]/,
  );
  assert.doesNotMatch(content.slice(content.indexOf('  container-smoke:'), content.indexOf('  container-publish:')),
    /if: github\.event_name == 'push'/);
  assert.match(content, /container-publish:[\s\S]*?if:\s*github\.event_name == 'push'/);
});

test('real offline subtitle container inference gates application publication', async () => {
  const content = await workflow();
  const start = content.indexOf('  subtitle-inference:');
  const end = content.indexOf('  container-publish:');
  assert.ok(start >= 0 && start < end, 'real subtitle inference job must exist');
  const inference = content.slice(start, end);
  assert.match(inference, /tools\/subtitle_container_smoke\.sh/);
  assert.match(inference, /tools\/subtitle_sync_smoke\.py/);
  const inferenceScript = await readFile(new URL('../../tools/subtitle_container_smoke.sh', import.meta.url), 'utf8');
  assert.match(inferenceScript, /tools\/subtitle_generation_timing_smoke\.py/);
  assert.match(inferenceScript, /timing-result\.json/);
  assert.match(inference, /docker build[^\n]*worker\/subtitles/);
  assert.match(inference, /name: subtitle-inference-diagnostics/);
  assert.match(content.slice(end), /needs: \[backend, acceptance, container-smoke, subtitle-inference\]/);
});

test('application publication pins and verifies the worker from the same revision', async () => {
  const content = await workflow();
  const publish = content.slice(content.indexOf('  container-publish:'));
  assert.match(publish, /WORKER_IMAGE: ghcr\.io\/dragosniamtu\/reach-commander\n/);
  assert.match(publish, /:subtitles-candidate-/);
  assert.match(publish, /worker_arguments\+=\(--tag "\$WORKER_IMAGE:subtitles-/);
  assert.match(publish, /id: worker_build/);
  assert.match(publish, /context: worker\/subtitles/);
  assert.match(publish, /io\.reachcommander\.subtitle-worker-image=\$\{\{ env\.WORKER_IMAGE \}\}@\$\{\{ steps\.worker_build\.outputs\.digest \}\}/);
  assert.match(publish, /Verify selected application worker/);
  assert.match(publish, /tools\/verify_worker_publication\.py/);
  assert.match(publish, /tools\/subtitle_installed_smoke\.py/);
  assert.ok(publish.indexOf('id: worker_build') < publish.indexOf('id: build'));
  assert.ok(publish.indexOf('Verify selected application worker') < publish.indexOf('Promote verified image tags'));
  assert.ok(publish.indexOf('Verify installed subtitle lifecycle before promotion') < publish.indexOf('Promote verified image tags'));
});

test('write permissions are scoped only to the publication job', async () => {
  const content = await workflow();
  const publishStart = content.indexOf('  container-publish:');
  assert.notEqual(publishStart, -1);
  const beforePublish = content.slice(0, publishStart);
  const publish = content.slice(publishStart);
  for (const permission of [
    'contents: write',
    'packages: write',
    'attestations: write',
    'id-token: write',
  ]) {
    assert.doesNotMatch(beforePublish, new RegExp(permission));
    assert.match(publish, new RegExp(permission));
  }
  assert.match(content, /^permissions:\s*\n\s+contents: read/m);
});

test('multi-platform publication enables SBOM and maximum provenance', async () => {
  const content = await workflow();
  assert.match(content, /docker\/setup-qemu-action@v3/);
  assert.match(content, /docker\/setup-buildx-action@v3/);
  assert.match(content, /docker\/login-action@v3/);
  assert.match(content, /docker\/build-push-action@v6/);
  assert.match(content, /platforms:\s*linux\/amd64,linux\/arm64/);
  assert.match(content, /sbom:\s*true/);
  assert.match(content, /provenance:\s*mode=max/);
  assert.match(content, /cache-from:\s*type=gha/);
  assert.match(content, /cache-to:\s*type=gha,mode=max/);
});

test('tag builds must belong to master and stable assets stay stable-only', async () => {
  const content = await workflow();
  assert.match(content, /git fetch[^\n]*origin master/);
  assert.match(content, /git merge-base --is-ancestor "\$GITHUB_SHA" origin\/master/);
  assert.match(content, /steps\.release\.outputs\.stableRelease == 'true'/);
  assert.match(content, /gh release upload[^\n]*--clobber/);
  assert.match(content, /reachcommander-installer\.tar\.gz/);
  assert.match(content, /SHA256SUMS/);
});

test('manifest verification requires runnable platforms and attestations', async () => {
  const content = await workflow();
  assert.match(content, /docker buildx imagetools inspect/);
  assert.match(content, /linux\/amd64/);
  assert.match(content, /linux\/arm64/);
  assert.match(content, /attestation-manifest/);
  assert.match(content, /unknown/);
});

test('publication verifies a unique candidate before globally serialized promotion', async () => {
  const content = await workflow();
  assert.match(
    content,
    /concurrency:\s*\n\s+group: ci-\$\{\{ github\.workflow \}\}-\$\{\{ github\.ref \}\}\s*\n\s+cancel-in-progress: \$\{\{ !startsWith\(github\.ref, 'refs\/tags\/v'\) \}\}/,
  );
  const publishStart = content.indexOf('  container-publish:');
  assert.notEqual(publishStart, -1);
  const publish = content.slice(publishStart);
  assert.match(publish, /concurrency:\s*\n\s+group: reachcommander-container-publication\s*\n\s+cancel-in-progress: false/);
  assert.match(publish, /candidate-\$\{GITHUB_RUN_ID\}-\$\{GITHUB_RUN_ATTEMPT\}/);
  assert.match(publish, /tags: \$\{\{ steps\.candidate\.outputs\.tag \}\}/);
  assert.doesNotMatch(publish, /tags: \$\{\{ steps\.release\.outputs\.tags \}\}/);
  assert.match(publish, /resolve-promotion-tags/);
  assert.match(publish, /docker buildx imagetools create/);
  assert.match(publish, /id: publication_source/);
  assert.match(publish, /org\.opencontainers\.image\.revision/);
  assert.match(publish, /GITHUB_SHA/);
  assert.match(publish, /existing_digest/);
  assert.match(publish, /steps\.publication_source\.outputs\.digest/);
  assert.match(publish, /id: promotion_tags/);
  assert.match(publish, /REUSED_IMMUTABLE/);
  assert.match(
    publish,
    /Resolve retry-safe promotion tags[\s\S]*?git fetch --no-tags origin master[\s\S]*?git fetch --tags origin[\s\S]*?resolve-promotion-tags/,
  );
  assert.match(publish, /steps\.promotion_tags\.outputs\.tags/);
  assert.doesNotMatch(publish, /already exists; immutable version tags cannot be replaced/);

  const buildPosition = publish.indexOf('uses: docker/build-push-action@v6');
  const sourcePosition = publish.indexOf('Select retry-safe publication source');
  const promotionTagsPosition = publish.indexOf('Resolve retry-safe promotion tags');
  const verifyPosition = publish.indexOf('Verify publication source platforms and attestations');
  const promotePosition = publish.indexOf('Promote verified image tags');
  assert.ok(
    buildPosition >= 0 &&
      sourcePosition > buildPosition &&
      promotionTagsPosition > sourcePosition &&
      verifyPosition > promotionTagsPosition &&
      promotePosition > verifyPosition,
  );
});

test('runtime image context excludes release-only and test content', async () => {
  const content = await readFile(dockerignoreUrl, 'utf8');
  for (const entry of ['deploy', 'docs', 'tests', '.github']) {
    assert.match(content, new RegExp(`^${entry}$`, 'm'));
  }
  assert.doesNotMatch(content, /^src$/m);
  assert.doesNotMatch(content, /^client$/m);
  assert.doesNotMatch(content, /^global\.json$/m);
});

test('container smoke uses the real rendered non-root configuration', async () => {
  const content = await workflow();
  const smokeStart = content.indexOf('  container-smoke:');
  const publishStart = content.indexOf('  container-publish:');
  assert.notEqual(smokeStart, -1);
  assert.notEqual(publishStart, -1);
  const smoke = content.slice(smokeStart, publishStart);
  assert.match(smoke, /render_config\.py[\s\S]*create-request/);
  assert.match(smoke, /render_config\.py[\s\S]*add-source/);
  assert.match(smoke, /render_config\.py[\s\S]*render/);
  assert.match(smoke, /--access-mode[\s\\]+secure-https/);
  assert.match(smoke, /--access-mode[\s\\]+trusted-lan-http/);
  assert.match(smoke, /--cpu-limit[\s\\]+3\.0/);
  assert.match(smoke, /REACHCOMMANDER_BIND_ADDRESS=0\.0\.0\.0/);
  assert.match(smoke, /REACHCOMMANDER_CPU_LIMIT=3\.0/);
  assert.match(smoke, /REACHCOMMANDER_ALLOW_INSECURE_HTTP=true/);
  assert.match(smoke, /Authentication__AllowInsecureHttp/);
  assert.match(smoke, /--user 1000:1000/);
  assert.match(smoke, /mkdir -p "\$smoke_root\/data\/auth" "\$smoke_root\/data\/keys"/);
  assert.match(smoke, /chown -R 1000:1000 "\$smoke_root\/data"/);
  assert.match(smoke, /type=bind,source=\$smoke_root\/data,target=\/data/);
  for (const hardening of ['--read-only', '--cap-drop ALL', '--security-opt no-new-privileges']) {
    assert.ok(smoke.includes(hardening), `missing hardened smoke option: ${hardening}`);
  }
  assert.match(smoke, /--env ReverseProxy__TrustNetworkGateways=true/);
  assert.doesNotMatch(smoke, /cat >[^\n]*sources\.json/);
  assert.doesNotMatch(smoke, /chmod 0644[^\n]*sources\.json/);
});

test('container smoke proves Copy, Trash, Restore, and host-path redaction', async () => {
  const content = await workflow();
  const smokeStart = content.indexOf('  container-smoke:');
  const publishStart = content.indexOf('  container-publish:');
  assert.notEqual(smokeStart, -1);
  assert.notEqual(publishStart, -1);
  const smoke = content.slice(smokeStart, publishStart);
  const lifecycle = await readFile(containerOperationsSmokeUrl, 'utf8');

  for (const marker of [
    '--id source-a',
    '--id source-b',
    '--access rw',
    'type=bind,source=$smoke_root/source-a,target=/sources/source-a',
    'type=bind,source=$smoke_root/source-b,target=/sources/source-b',
    'tools/container_file_operations_smoke.py',
  ]) {
    assert.ok(smoke.includes(marker), `container smoke is missing: ${marker}`);
  }
  for (const endpoint of [
    '/api/file-operations/preview',
    '/api/file-operations',
    '/api/trash/preview-delete',
    '/api/trash/delete',
    '/api/trash?sourceId=source-b',
    '/api/trash/preview-restore',
    '/api/trash/restore',
  ]) {
    assert.ok(lifecycle.includes(endpoint), `container lifecycle is missing: ${endpoint}`);
  }
  assert.match(lifecycle, /assert_no_host_paths/);
  assert.match(lifecycle, /copy-canary\.txt/);
  assert.match(lifecycle, /trash-canary\.txt/);
  assert.match(lifecycle, /"X-Forwarded-Proto": "https"/);
  assert.match(lifecycle, /DefaultCookiePolicy/);
  assert.match(lifecycle, /secure_protocols=\("https", "http", "wss"\)/);
});

test('runtime pins FFmpeg and the container smoke proves the media lifecycle', async () => {
  const content = await workflow();
  const dockerfile = await readFile(dockerfileUrl, 'utf8');
  const lifecycle = await readFile(containerMediaPreviewSmokeUrl, 'utf8');
  const notice = await readFile(ffmpegNoticeUrl, 'utf8');
  const smokeStart = content.indexOf('  container-smoke:');
  const publishStart = content.indexOf('  container-publish:');
  const smoke = content.slice(smokeStart, publishStart);

  assert.match(dockerfile, /FROM mcr\.microsoft\.com\/dotnet\/aspnet:10\.0-alpine3\.22 AS runtime/);
  assert.match(dockerfile, /ARG FFMPEG_PACKAGE_VERSION=6\.1\.2-r2/);
  assert.match(dockerfile, /apk add --no-cache "ffmpeg=\$\{FFMPEG_PACKAGE_VERSION\}"/);
  assert.match(dockerfile, /ffmpeg -version \| grep -F 'ffmpeg version 6\.1\.2'/);
  assert.match(dockerfile, /ffprobe -version \| grep -F 'ffprobe version 6\.1\.2'/);
  assert.match(dockerfile, /THIRD-PARTY-NOTICES-FFMPEG\.md/);
  assert.match(notice, /GPL-2\.0-or-later AND LGPL-2\.1-or-later/);
  assert.match(notice, /6\.1\.2-r2/);
  assert.match(notice, /Corresponding Source/i);

  for (const marker of [
    'container_media_preview_smoke.py',
    'media-smoke.mp4',
    'media-smoke.srt',
    'docker exec reachcommander-smoke ffmpeg',
  ]) {
    assert.ok(smoke.includes(marker), `container media smoke is missing: ${marker}`);
  }
  assert.doesNotMatch(smoke, /target=\/data\/media-previews/);
  for (const endpoint of [
    '/api/auth/login',
    '/api/media-previews',
    '/content',
    '/subtitle-save-plans',
    '/execute',
  ]) {
    assert.ok(lifecycle.includes(endpoint), `media lifecycle is missing: ${endpoint}`);
  }
  assert.match(lifecycle, /Range/);
  assert.match(lifecycle, /media-smoke_original\.srt/);
  assert.match(lifecycle, /00:00:02,000 --> 00:00:02,500/);
});

test('container smoke preserves and annotates runtime diagnostics before cleanup', async () => {
  const content = await workflow();
  const smokeStart = content.indexOf('  container-smoke:');
  const publishStart = content.indexOf('  subtitle-inference:');
  assert.notEqual(smokeStart, -1);
  assert.notEqual(publishStart, -1);
  const smoke = content.slice(smokeStart, publishStart);

  assert.doesNotMatch(smoke, /docker run --rm/);
  assert.match(
    smoke,
    /smoke_root="\$\(mktemp -d "\$\{RUNNER_TEMP:\?\}\/reachcommander-smoke\.XXXXXX"\)"/,
  );
  assert.match(smoke, /"\$RUNNER_TEMP"\/reachcommander-smoke\.\*\)/);
  assert.match(smoke, /sudo rm -rf -- "\$smoke_root"/);
  assert.doesNotMatch(smoke, /\n\s+rm -rf -- "\$smoke_root"/);
  assert.match(smoke, /workflow_escape\(\)/);
  assert.match(smoke, /%25/);
  assert.match(smoke, /%0D/);
  assert.match(smoke, /%0A/);
  assert.match(smoke, /diagnose\(\)/);
  assert.match(
    smoke,
    /::error title=Hardened container smoke failed::Diagnostic handler reached\./,
  );
  assert.match(smoke, /::error title=Hardened container smoke failed::/);
  assert.match(smoke, /diagnostics_path='artifacts\/container-smoke\/diagnostics\.txt'/);
  assert.match(smoke, /printf '%s\\n' "\$detail" >"\$diagnostics_path"/);
  assert.match(smoke, /if \(\( \$\{#application_logs\} > 12000 \)\); then/);
  assert.match(smoke, /if \(\( \$\{#application_logs\} > 3000 \)\); then/);
  assert.match(smoke, /annotation_logs="\$application_logs"/);
  assert.match(smoke, /Application log tail:\\n%s/);
  assert.match(smoke, /annotation_detail="\$\{annotation_detail:0:4000\}"/);
  assert.match(
    smoke,
    /ReachCommander first-run setup code: \)\[A-Za-z0-9_-\]\+\/\\1\[REDACTED\]/,
  );
  assert.match(smoke, /Failed command:\\n%s/);
  assert.match(smoke, /trap 'diagnose "\$\?" "\$BASH_COMMAND"' ERR/);
  assert.match(smoke, /if ! failure_context="\$\(docker compose[^\n]*2>&1\)"; then/);
  assert.match(smoke, /if ! failure_context="\$\(docker run --detach/);
  assert.match(smoke, /curl_output_path="\$smoke_root\/curl-output\.txt"/);
  assert.match(
    smoke,
    /if curl --fail --show-error --silent[^\n]*>"\$curl_output_path" 2>&1; then/,
  );
  assert.match(smoke, /curl_output="\$\(<"\$curl_output_path"\)"/);
  assert.match(smoke, /Published mapping:\\n%s\\nResolved port:\\n%s\\nCurl output:\\n%s/);
  assert.doesNotMatch(smoke, /rm -f -- "\$curl_output_path"/);
  assert.match(smoke, /docker inspect --format 'status=/);
  assert.match(smoke, /docker inspect --format '\{\{json \.State\.Health\.Log\}\}'/);
  assert.match(smoke, /docker logs --tail 200 reachcommander-smoke/);
  assert.match(smoke, /name: Upload hardened container diagnostics/);
  assert.match(smoke, /name: hardened-container-diagnostics/);
  assert.match(smoke, /path: artifacts\/container-smoke/);
  assert.match(
    smoke,
    /if \[\[ "\$status" == unhealthy \|\| "\$status" == missing \]\]; then\s+diagnose 1/,
  );
  assert.ok(
    smoke.indexOf('trap \'diagnose "$?" "$BASH_COMMAND"\' ERR') <
      smoke.indexOf('trap cleanup EXIT'),
    'failure diagnostics must be installed before cleanup',
  );
});

test('Ubuntu source/updater contracts and hardened socket boundary gate publication', async () => {
  const content = await workflow();
  const acceptanceStart = content.indexOf('  acceptance:');
  const smokeStart = content.indexOf('  container-smoke:');
  const publishStart = content.indexOf('  container-publish:');
  const acceptance = content.slice(acceptanceStart, smokeStart);
  const smoke = content.slice(smokeStart, publishStart);

  assert.match(
    acceptance,
    /test_source_management\.py tests\/installer\/test_support_bundle\.py tests\/installer\/test_updater_protocol\.py tests\/installer\/test_updater_service\.py/,
  );
  assert.match(acceptance, /systemd-analyze verify deploy\/systemd\/reachcommander-updater\.service/);
  assert.match(acceptance, /Browser acceptance failed/);
  assert.match(smoke, /\/run\/reachcommander-updater/);
  assert.match(smoke, /if grep -Fx '\/var\/run\/docker\.sock'/);
  assert.doesNotMatch(smoke, /--mount[^\n]*\/var\/run\/docker\.sock/);
  assert.ok(
    acceptance.indexOf('test_updater_protocol.py') < acceptance.indexOf('name: Restore .NET dependencies'),
    'updater contracts must run before application and publication gates',
  );
});
