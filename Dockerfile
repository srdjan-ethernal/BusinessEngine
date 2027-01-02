FROM node:24-bookworm-slim
ENV NODE_ENV=production PORT=4173 BUSINESS_ENGINE_DB=/data/business-engine.sqlite
WORKDIR /app
COPY --chown=node:node package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts --no-fund
COPY --chown=node:node forge-workspace.js forge-workspace.css project-finance.js project-finance.css market-experiments.js market-experiments.css my-work.js my-work.css decision-log.js crm-workspace.js crm-workspace.css knowledge-review.js project-knowledge.js project-knowledge.css comparative-pilots.js comparative-pilots.css project-operations.js project-operations.css project-insights.js project-insights.css index.html styles.css business.css navigation.css evaluations.css ai-logs.css agents.js business-data.js business.js evaluations.js ai-logs.js app.js runtime-config.js server-client.js marketing.html investment.html project-pages.css marketing-workspace.js marketing-dashboard.js marketing-workspace.css domain-workspace.js starting-workspace.js project-pitches.js project-pitches.css sales-workspace.js sales-workspace.css ./
COPY --chown=node:node renewal-offers.js annual-term.js customer-success.js annual-onboarding.js forge-annual.js pilot-assessment.js pilot-dossier.js ./
COPY --chown=node:node server/ ./server/
COPY --chown=node:node downloads/ ./downloads/
COPY --chown=node:node login.html login.js company.html company.js tenant-client.js saas.css ./
COPY --chown=node:node admin.html admin.js admin.css ./
COPY --chown=node:node scripts/assets.mjs scripts/verify-backup.mjs scripts/export-team-crm-neon.sql ./scripts/
USER node
EXPOSE 4173
CMD ["node", "server/hetzner.mjs"]
