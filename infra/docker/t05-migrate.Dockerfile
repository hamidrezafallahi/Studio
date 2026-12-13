# syntax=docker/dockerfile:1
# Named context is Luca's existing Dockerfile.prod build target, not a registry image.
FROM luca-build
RUN dotnet tool install --tool-path /opt/ef dotnet-ef --version 10.0.16
ENV PATH="/opt/ef:${PATH}"
WORKDIR /src
