FROM node:22-alpine
WORKDIR /app
COPY package.json ./
RUN npm install --omit=dev --no-audit --no-fund
COPY worker ./worker
ENV NODE_ENV=production
EXPOSE 3000
CMD ["node", "worker/telegram-worker.mjs"]
