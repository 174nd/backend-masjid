FROM oven/bun:alpine AS builder

WORKDIR /app

COPY package.json bun.lockb* ./


RUN bun install

COPY . .

# COPY .env.example .env

EXPOSE 3000

CMD ["bun", "run", "start"]