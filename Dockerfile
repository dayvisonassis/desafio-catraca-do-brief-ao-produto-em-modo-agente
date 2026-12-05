# Imagem única do app e dos gates. Node 24 executa TypeScript direto (type stripping).
FROM node:24-alpine

WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund

COPY . .

EXPOSE 3000
CMD ["node", "src/server.ts"]
