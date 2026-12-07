FROM golang:1.24-alpine AS build
WORKDIR /app
COPY go.mod go.sum* ./
RUN go mod download
COPY . .
RUN CGO_ENABLED=0 GOOS=linux go build -ldflags="-s -w" -o /app/server ./cmd/server

FROM alpine:3.21
RUN addgroup -S physiqlab && adduser -S physiqlab -G physiqlab
WORKDIR /app
COPY --from=build /app/server /app/server
USER physiqlab
EXPOSE 8080
CMD ["/app/server"]
