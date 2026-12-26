FROM node:22-bookworm-slim

ENV DEBIAN_FRONTEND=noninteractive

RUN apt-get update && apt-get install -y --no-install-recommends \
    ca-certificates \
    dbus-x11 \
    dpkg \
    fakeroot \
    fonts-liberation \
    fonts-noto-core \
    g++ \
    git \
    libasound2 \
    libatk-bridge2.0-0 \
    libatk1.0-0 \
    libcairo2 \
    libcups2 \
    libdrm2 \
    libfuse2 \
    libgbm1 \
    libgtk-3-0 \
    libnss3 \
    libpango-1.0-0 \
    libxcomposite1 \
    libxdamage1 \
    libxfixes3 \
    libxkbcommon0 \
    libxrandr2 \
    libxshmfence1 \
    libxss1 \
    libxtst6 \
    make \
    python3 \
    rpm \
    squashfs-tools \
    xauth \
    xvfb \
    xz-utils \
  && rm -rf /var/lib/apt/lists/*

RUN mkdir -p /workspace /home/node/.cache /home/node/.config /home/node/.npm \
  && chown -R 1000:1000 /workspace /home/node

USER 1000:1000
WORKDIR /workspace

ENV HOME=/home/node
ENV npm_config_cache=/home/node/.npm
ENV ELECTRON_CACHE=/home/node/.cache/electron
ENV ELECTRON_BUILDER_CACHE=/home/node/.cache/electron-builder
ENV PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1

CMD ["bash"]
