FROM node:22-bookworm-slim

WORKDIR /app

RUN apt-get update \
    && apt-get install -y --no-install-recommends build-essential python3 python3-venv python3-pip libgomp1 \
    && rm -rf /var/lib/apt/lists/*

COPY package.json package-lock.json ./
RUN npm ci --include=dev

COPY ml_service/requirements.txt ./ml_service/requirements.txt
RUN python3 -m venv /app/.venv \
    && /app/.venv/bin/pip install --no-cache-dir --upgrade pip \
    && /app/.venv/bin/pip install --no-cache-dir -r ml_service/requirements.txt

COPY . .
RUN npm run build

ENV NODE_ENV=production
ENV DATA_DIR=/tmp/data
EXPOSE 3000

CMD ["npm", "run", "start"]
