FROM node:20-alpine
RUN apk add --no-cache curl
WORKDIR /app
COPY apps/api/package*.json ./
RUN npm ci
COPY apps/api .
RUN npm run build
CMD ["node", "dist/index.js"]
