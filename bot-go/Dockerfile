FROM golang:1.27-bookworm AS build
WORKDIR /src
COPY go.mod go.sum ./
RUN go mod download
COPY cmd ./cmd
COPY internal ./internal
RUN CGO_ENABLED=0 go build -trimpath -ldflags "-s -w" -o /out/relay-bot ./cmd/relay-bot && mkdir /out/data

# nur die Datei und die Wurzelzertifikate: keine Shell, kein Paketverwalter
FROM gcr.io/distroless/static-debian12
COPY --from=build /out/relay-bot /relay-bot
# dieselbe Kennung wie im Image der Bun-Variante: beide können dasselbe Datenvolume benutzen
COPY --from=build --chown=1000:1000 /out/data /data
USER 1000:1000
ENV HOST=0.0.0.0 DATA_DIR=/data ENV_FILE=/nicht-vorhanden
EXPOSE 8790
ENTRYPOINT ["/relay-bot"]
