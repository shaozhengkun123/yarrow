FROM node:20-slim

WORKDIR /app

COPY npm/yarrow-mcp/package*.json ./
RUN npm ci --omit=dev

COPY npm/yarrow-mcp/bin ./bin

ENV NODE_ENV=production

CMD ["node", "bin/yarrow-mcp.js"]
