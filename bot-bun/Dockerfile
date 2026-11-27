FROM oven/bun:1.4-slim
WORKDIR /app
COPY package.json bun.lock ./
RUN bun install --frozen-lockfile --production
COPY src ./src
# eigener, unprivilegierter Benutzer des Basis-Images
RUN mkdir /data && chown bun:bun /data
USER bun
ENV HOST=0.0.0.0 DATA_DIR=/data ENV_FILE=/nicht-vorhanden
EXPOSE 8790
CMD ["bun", "src/main.ts"]
