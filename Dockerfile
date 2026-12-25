# Atrium sync server with Atrium in the browser (docs/web.md). The build context is the
# repository root, because the page is built from app/ and the server from core/:
#   docker build -t atrium-sync .
#
# For the server alone, without the page, use core/Dockerfile. Keep the server part of both
# the same.

ARG GO_VERSION=1.27
ARG NODE_VERSION=22

FROM node:${NODE_VERSION}-alpine AS web
WORKDIR /app
COPY app/package.json app/package-lock.json ./
# Only the page is built here: no Electron download and no other install scripts.
RUN npm ci --ignore-scripts
RUN apk add --no-cache git
COPY scripts/changelog.mjs scripts/next-version.mjs /scripts/
COPY app/ ./
# "What's new" is made from the history and its tags, which are not in the build context. It comes
# after the app, so that a new page also gets a new list. Without GitHub the list stays empty.
ARG ATRIUM_COMMIT=main
RUN if timeout 120 git clone --quiet --bare --filter=tree:0 https://github.com/IAMichan/Atrium.git /tmp/history \
  && GIT_DIR=/tmp/history node /scripts/changelog.mjs json next "$ATRIUM_COMMIT" > /tmp/changelog.json; \
  then cp /tmp/changelog.json src/renderer/src/changelog.json; \
  else echo "No history: the page links to GitHub for what is new."; fi
RUN npm run build:web

FROM golang:${GO_VERSION}-alpine AS build
WORKDIR /src
COPY core/go.mod core/go.sum ./
COPY core/third_party ./third_party
RUN go mod download
COPY core/ ./
ENV CGO_ENABLED=0
RUN go build -trimpath -ldflags="-s -w" -o /out/atrium-sync ./cmd/atrium-sync \
 && mkdir -p /out/data && chown 10001:10001 /out/data && chmod 700 /out/data

FROM scratch
LABEL org.opencontainers.image.title="Atrium sync server" \
      org.opencontainers.image.description="Sync server of Atrium, with Atrium in the browser" \
      org.opencontainers.image.source="https://github.com/IAMichan/Atrium" \
      org.opencontainers.image.licenses="AGPL-3.0-only"
# Checking a sign-in fetches the keys of Infaris Auth over https.
COPY --from=build /etc/ssl/certs/ca-certificates.crt /etc/ssl/certs/
COPY --from=build /out/atrium-sync /atrium-sync
COPY --from=web /app/out-web /web
COPY --from=build --chown=10001:10001 /out/data /data
USER 10001:10001
ENV ATRIUM_SYNC_DATA=/data \
    ATRIUM_SYNC_WEB=/web \
    PORT=8080
EXPOSE 8080
VOLUME ["/data"]
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD ["/atrium-sync", "-healthcheck"]
STOPSIGNAL SIGTERM
ENTRYPOINT ["/atrium-sync"]
