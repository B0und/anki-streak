FROM oven/bun:1.4.4-debian@sha256:93d5032fe06d163427822dc1598f420363759bb18155c9cc90eb1be05a64a19e AS base

FROM base AS compiler
RUN apt-get update && apt-get install -y --no-install-recommends clang git curl libc6-dev
RUN set -eu; \
    case "$(dpkg --print-architecture)" in \
      amd64) arch=x86_64; sha=48d8559540831112ae35d5699db990eec5176566eee8e3ac29505fd34e62c1e6 ;; \
      arm64) arch=arm64; sha=5dfb7513c951b806aa32caf6c2bfedefd07e509571634624f5f27062ad219870 ;; \
      *) exit 1 ;; \
    esac; \
    curl -fsSL --retry 3 "https://github.com/anomalyco/blood/releases/download/v0.0.26/blood-0.0.26-linux-$arch.tar.gz" -o /tmp/blood.tar.gz; \
    echo "$sha  /tmp/blood.tar.gz" | sha256sum -c -; \
    mkdir /opt/blood; tar -xzf /tmp/blood.tar.gz -C /opt/blood
ENV PATH="/opt/blood:$PATH"
WORKDIR /src
COPY workspace.blood package.lock ./
COPY blood/ blood/
COPY tools/widget/ tools/widget/
RUN cp package.lock /tmp/pinned.lock && blood pkg fetch && cmp package.lock /tmp/pinned.lock && \
    blood test blood/server --frozen && \
    blood build streak.server.main --release --frozen -o /tmp/streak-server

FROM base
WORKDIR /app
COPY --chmod=0644 package.json bun.lock ./
RUN bun install --production --frozen-lockfile --ignore-scripts && install -d -o bun -g bun /data
# COPY --chmod also applies to a newly created destination directory.
COPY server/transport.ts server/agentOAuth.ts server/native.ts server/
COPY --from=compiler --chmod=0755 /tmp/streak-server /app/streak-server
USER bun
RUN test -r server/transport.ts && test -r server/agentOAuth.ts && test -r server/native.ts && test -x /app/streak-server
ENV HOST=0.0.0.0 PORT=3000 LEADERBOARD_DB=/data/leaderboard.db STREAK_SERVER_BINARY=/app/streak-server
CMD ["bun", "server/transport.ts"]
