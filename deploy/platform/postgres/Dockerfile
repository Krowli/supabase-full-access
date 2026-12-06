# The database image of the platform's projects: Supabase's image plus wal-g, built once per Postgres
# major from the images listed in ./images. Point-in-time recovery (deploy/platform/SPEC.md §22) runs
# /usr/local/bin/wal-g in the database container (archive_command, backup-push, backup-fetch for the
# read-only copy at a moment), and Supabase's images no longer ship it: 15.8.1.085 had wal-g 3.0.5
# there, 15.20.0.006 and the 17 images (17.6.1.136, 17.12.0.006) have none (checked 2026-11-06 and
# 2026-12-06).
#
# wal-g is built here from its release tag, statically (musl), with libsodium for the encryption
# the platform uses (WALG_LIBSODIUM_KEY): it runs on the image's Alpine base whatever its libc.
# The image's tag is the base image's tag plus -walg<version>, so bumping either gives a new tag:
#   docker buildx build --build-arg POSTGRES_IMAGE=supabase/postgres:17.12.0.006 deploy/platform/postgres
ARG POSTGRES_IMAGE
ARG WALG_VERSION=v3.0.5

# Go 1.22: wal-g 3.0.5's go.mod; its vendored dependencies predate Go 1.23's linkname rules.
FROM golang:1.22-alpine AS walg
ARG WALG_VERSION
RUN apk add --no-cache bash build-base curl git linux-headers
RUN git clone --depth 1 --branch "${WALG_VERSION}" https://github.com/wal-g/wal-g /src
WORKDIR /src
# A static libsodium in tmp/libsodium, where the crypter's cgo flags look (internal/crypto/libsodium).
RUN ./link_libsodium.sh && go mod vendor
WORKDIR /src/main/pg
RUN CGO_ENABLED=1 go build -mod vendor -trimpath -tags "libsodium netgo osusergo" \
      -ldflags "-s -w -linkmode external -extldflags -static \
        -X github.com/wal-g/wal-g/cmd/pg.walgVersion=${WALG_VERSION#v} \
        -X github.com/wal-g/wal-g/cmd/pg.gitRevision=$(git rev-parse --short HEAD)" \
      -o /wal-g . \
 && /wal-g --version

FROM ${POSTGRES_IMAGE}
COPY --from=walg /wal-g /usr/local/bin/wal-g
