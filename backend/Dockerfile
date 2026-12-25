FROM eclipse-temurin:21-jdk-jammy AS build

WORKDIR /workspace

COPY .mvn .mvn
COPY mvnw pom.xml ./
COPY backend/pom.xml backend/pom.xml
COPY backend/bootstrap/pom.xml backend/bootstrap/pom.xml
COPY backend/modules/identity/pom.xml backend/modules/identity/pom.xml
COPY backend/modules/inspection/pom.xml backend/modules/inspection/pom.xml

COPY backend backend

RUN --mount=type=cache,target=/root/.m2 \
    sed -i 's/\r$//' mvnw \
    && chmod +x mvnw \
    && ./mvnw -B -pl :bootstrap -am package -DskipTests

FROM eclipse-temurin:21-jre-jammy

WORKDIR /app

ARG UBUNTU_MIRROR
RUN --mount=type=cache,target=/var/cache/apt/archives,sharing=locked \
    sed -i "s|http://archive.ubuntu.com/ubuntu|${UBUNTU_MIRROR:-https://archive.ubuntu.com/ubuntu}|g; s|http://security.ubuntu.com/ubuntu|${UBUNTU_MIRROR:-https://security.ubuntu.com/ubuntu}|g" /etc/apt/sources.list \
    && apt-get -o Acquire::Retries=3 update \
    && apt-get -o Acquire::Retries=3 install -y --no-install-recommends ffmpeg \
    && ffmpeg -hide_banner -encoders | grep -q 'libx264 ' \
    && ffprobe -version \
    && rm -rf /var/lib/apt/lists/*

RUN groupadd --system spring \
    && useradd --system --gid spring --home-dir /app --shell /usr/sbin/nologin spring \
    && install -d -m 0750 -o spring -g spring /app/data/ops-media

COPY --from=build /workspace/backend/bootstrap/target/bootstrap-*.jar /app/app.jar

# Fixed DINOv2 Small CPU model. The running service never downloads weights or sends photos off-site.
ADD --checksum=sha256:3afdc8bc63b50558d6e5770f5b799bb82455c2311183a2de43803f343a29d917 --chmod=0444 https://huggingface.co/Xenova/dinov2-small/resolve/c2bb04a51fab207c420665f1946016107bffc701/onnx/model_quantized.onnx /app/models/dinov2-small.onnx
ENV MALL_IMAGE_SEARCH_MODEL=/app/models/dinov2-small.onnx

USER spring

EXPOSE 8080

HEALTHCHECK --interval=15s --timeout=5s --start-period=45s --retries=6 CMD bash -ec 'exec 3<>/dev/tcp/127.0.0.1/8080; printf "GET /actuator/health HTTP/1.1\r\nHost: localhost\r\nConnection: close\r\n\r\n" >&3; grep -q "\"status\":\"UP\"" <&3'

ENTRYPOINT ["java", "-jar", "/app/app.jar"]
