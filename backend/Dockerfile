# syntax=docker/dockerfile:1
#
# The DriftWatch backend. Build from this directory:
#
#   docker build -t driftwatch-backend backend
#
# The build stage packages the Spring Boot jar with the Maven wrapper and
# splits it into layers (dependencies change rarely, the application often),
# so a code change only rebuilds the small top layer. The runtime stage has
# only a JRE. Base images are pinned by digest; the tag is for humans.
#
# Tests do not run here: they need Docker (Testcontainers) and run in the
# backend CI workflow (`./mvnw verify`). This image only packages that code.

ARG JDK_IMAGE=eclipse-temurin:21-jdk-noble@sha256:43151467884a80872f6b3683c08969a8d07188ce3d0c357da52bb7e931c350c1
ARG JRE_IMAGE=eclipse-temurin:21-jre-noble@sha256:d8c4be3c3bfbb003cf84ce7ad32dd73533cee8f21bd8a0a1f9a38eaddcdfd443

FROM ${JDK_IMAGE} AS build
# The Maven wrapper downloads Maven with curl and unpacks it with unzip; the
# JDK image has neither. Build stage only: they do not reach the runtime image.
RUN apt-get update \
 && apt-get install --yes --no-install-recommends curl unzip \
 && rm -rf /var/lib/apt/lists/*
WORKDIR /src
COPY mvnw pom.xml ./
COPY .mvn ./.mvn
# Dependencies first, in their own layer, cached between builds.
RUN --mount=type=cache,target=/root/.m2 \
    ./mvnw --batch-mode --no-transfer-progress dependency:go-offline
COPY src ./src
RUN --mount=type=cache,target=/root/.m2 \
    ./mvnw --batch-mode --no-transfer-progress -DskipTests package \
 && cp target/driftwatch-backend-*.jar app.jar \
 && java -Djarmode=tools -jar app.jar extract --layers --launcher --destination extracted

FROM ${JRE_IMAGE}
# A fixed, unprivileged user. The only place it writes is the dataset store.
RUN groupadd --system --gid 10001 driftwatch \
 && useradd --system --uid 10001 --gid driftwatch --no-create-home --shell /usr/sbin/nologin driftwatch \
 && mkdir -p /var/lib/driftwatch/datasets \
 && chown -R 10001:10001 /var/lib/driftwatch
WORKDIR /app
COPY --from=build /src/extracted/dependencies/ ./
COPY --from=build /src/extracted/spring-boot-loader/ ./
COPY --from=build /src/extracted/snapshot-dependencies/ ./
COPY --from=build /src/extracted/application/ ./
ENV DRIFTWATCH_DATASETS_STORAGE_ROOT=/var/lib/driftwatch/datasets \
    JAVA_TOOL_OPTIONS="-XX:MaxRAMPercentage=75"
VOLUME ["/var/lib/driftwatch/datasets"]
USER 10001:10001
EXPOSE 8080
# Liveness only: readiness includes the database, and an outage should not
# mark the container unhealthy (see management.endpoint.health in application.yml).
HEALTHCHECK --interval=30s --timeout=5s --start-period=60s --retries=3 \
    CMD ["curl", "--fail", "--silent", "--output", "/dev/null", "http://127.0.0.1:8080/actuator/health/liveness"]
ENTRYPOINT ["java", "org.springframework.boot.loader.launch.JarLauncher"]
