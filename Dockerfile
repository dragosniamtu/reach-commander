# syntax=docker/dockerfile:1.7

FROM node:24-alpine AS client-build
ARG REACHCOMMANDER_PATH_BASE=""
WORKDIR /client
COPY client/reach-commander-ui/package.json client/reach-commander-ui/package-lock.json ./
RUN npm ci
COPY client/reach-commander-ui/ ./
RUN npm run build -- --base-href "${REACHCOMMANDER_PATH_BASE}/" \
    && npm run verify:pwa -- "${REACHCOMMANDER_PATH_BASE}/"

FROM mcr.microsoft.com/dotnet/sdk:10.0-alpine AS server-build
WORKDIR /src
COPY global.json Directory.Build.props ReachCommander.slnx ./
COPY src/ReachCommander.Domain/ReachCommander.Domain.csproj src/ReachCommander.Domain/
COPY src/ReachCommander.Application/ReachCommander.Application.csproj src/ReachCommander.Application/
COPY src/ReachCommander.ArchiveProtocol/ReachCommander.ArchiveProtocol.csproj src/ReachCommander.ArchiveProtocol/
COPY src/ReachCommander.ArchiveWorker/ReachCommander.ArchiveWorker.csproj src/ReachCommander.ArchiveWorker/
COPY src/ReachCommander.Infrastructure/ReachCommander.Infrastructure.csproj src/ReachCommander.Infrastructure/
COPY src/ReachCommander.Api/ReachCommander.Api.csproj src/ReachCommander.Api/
RUN dotnet restore src/ReachCommander.Api/ReachCommander.Api.csproj
COPY src/ src/
COPY --from=client-build /client/dist/reach-commander-ui/browser/ src/ReachCommander.Api/wwwroot/
RUN dotnet publish src/ReachCommander.Api/ReachCommander.Api.csproj --configuration Release --no-restore --output /app/publish -p:BuildAngularOnPublish=false
RUN test -f /app/publish/archive-worker/ReachCommander.ArchiveWorker.dll

FROM mcr.microsoft.com/dotnet/aspnet:10.0-alpine3.22 AS runtime
ARG REACHCOMMANDER_PATH_BASE=""
ARG FFMPEG_PACKAGE_VERSION=6.1.2-r2
WORKDIR /app
ENV ASPNETCORE_HTTP_PORTS=8080 \
    DOTNET_EnableDiagnostics=0 \
    Authentication__DataPath=/data \
    ReachCommander__PathBase=${REACHCOMMANDER_PATH_BASE} \
    ReachCommander__SourcesPath=/config/sources.json
EXPOSE 8080
RUN apk add --no-cache "ffmpeg=${FFMPEG_PACKAGE_VERSION}" \
    && ffmpeg -version | grep -F 'ffmpeg version 6.1.2' \
    && ffprobe -version | grep -F 'ffprobe version 6.1.2'
COPY --from=server-build --chown=1000:1000 /app/publish/ ./
COPY THIRD-PARTY-NOTICES-FFMPEG.md /usr/share/doc/reachcommander/THIRD-PARTY-NOTICES-FFMPEG.md
RUN mkdir -p /host/proc/net /host/sys /data \
    && chown 1000:1000 /data
USER 1000:1000
HEALTHCHECK --interval=15s --timeout=3s --start-period=10s --retries=3 \
  CMD wget --quiet --tries=1 --spider "http://127.0.0.1:8080${ReachCommander__PathBase}/health" || exit 1
ENTRYPOINT ["dotnet", "ReachCommander.Api.dll"]
