FROM node:22-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends python3 python3-venv \
    && rm -rf /var/lib/apt/lists/* && python3 -m venv /opt/leakguard
ENV LEAKGUARD_PYTHON=/opt/leakguard/bin/python HOST=0.0.0.0 PORT=3000 NODE_ENV=production
WORKDIR /app
COPY requirements.txt package.json package-lock.json ./
RUN /opt/leakguard/bin/pip install --no-cache-dir -r requirements.txt && npm ci --omit=dev
COPY examples/ledger ./examples/ledger
COPY src ./src
COPY web ./web
RUN mkdir -p /data/workbooks && chown -R node:node /data
ENV LEAKGUARD_WORKBOOK_DIR=/data/workbooks
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s CMD node -e "fetch('http://127.0.0.1:'+process.env.PORT+'/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node","src/api/index.js"]
