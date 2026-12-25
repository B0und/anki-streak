FROM oven/bun:1.4.4-debian
WORKDIR /app
COPY --chmod=0644 package.json bun.lock ./
RUN bun install --production --frozen-lockfile --ignore-scripts
COPY --chmod=0644 main.js ./
RUN install -d -o bun -g bun /data
USER bun
ENV HOST=0.0.0.0 PORT=3000 LEADERBOARD_DB=/data/leaderboard.db
CMD ["bun", "main.js"]
