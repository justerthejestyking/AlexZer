FROM node:22-slim
WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev
COPY dist ./dist
COPY assets ./assets
COPY index.js ./
ENV NODE_ENV=production
CMD ["node", "--enable-source-maps", "dist/index.js"]
