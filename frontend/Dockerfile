# syntax=docker/dockerfile:1
#
# The DriftWatch dashboard. Build from this directory:
#
#   docker build -t driftwatch-frontend frontend
#
# The build stage installs the locked dependencies and builds the static
# site; the runtime stage is nginx, running as an unprivileged user on port
# 8080, serving the site and forwarding /api/ to the backend
# (DRIFTWATCH_BACKEND_URL). Base images are pinned by digest; the tag is
# for humans.
#
# Format, lint, type-check and tests run in the frontend CI workflow; the
# build here runs the type check again as part of `npm run build`.

ARG NODE_IMAGE=node:24-trixie-slim@sha256:83079001d4ca6bf276035aa1c7b819b9542fc87a858a4fdc52ccc014bbf92143
ARG NGINX_IMAGE=nginxinc/nginx-unprivileged:1.29-alpine@sha256:0c79d56aee561a1d81c63f00eee5fb5fe29279560cdc55e91425133104c7fbe6

FROM ${NODE_IMAGE} AS build
WORKDIR /src
COPY package.json package-lock.json ./
RUN --mount=type=cache,target=/root/.npm \
    npm ci --no-audit --no-fund
# The rest of the sources, as allow-listed by .dockerignore. One COPY of the
# whole context, not one per directory: public/ is optional (empty, so not
# in git), and a COPY of a missing directory fails the build.
COPY . .
RUN npm run build

FROM ${NGINX_IMAGE}
# The base image's default server is replaced by the template, rendered at start-up.
USER root
RUN rm -f /etc/nginx/conf.d/default.conf
USER 101:101
COPY docker/default.conf.template /etc/nginx/templates/default.conf.template
COPY --from=build /src/dist /usr/share/nginx/html
# Where the backend is reached from this container: scheme, host and port, no path.
ENV DRIFTWATCH_BACKEND_URL=http://backend:8080
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
    CMD ["wget", "--quiet", "--spider", "http://127.0.0.1:8080/healthz"]
