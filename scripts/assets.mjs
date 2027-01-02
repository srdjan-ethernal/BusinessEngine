// Public downloads are explicitly named; no directory-level access is granted.
export const publicDownloads = ['downloads/FORGE-Product-Brochure.pdf'];
export const assets = [
  ...publicDownloads,
  'scripts/export-team-crm-neon.sql',
  'login.html','login.js','company.html','company.js','tenant-client.js','saas.css',
  'admin.html','admin.js','admin.css',
  'renewal-offers.js','annual-term.js','customer-success.js','annual-onboarding.js','forge-annual.js','pilot-assessment.js','pilot-dossier.js','forge-workspace.js','forge-workspace.css','project-finance.js','project-finance.css','market-experiments.js','market-experiments.css','my-work.js','my-work.css','decision-log.js','crm-workspace.js','crm-workspace.css','knowledge-review.js','project-knowledge.js','project-knowledge.css','comparative-pilots.js','comparative-pilots.css','project-operations.js','project-operations.css','project-insights.js','project-insights.css','index.html', 'styles.css', 'business.css', 'navigation.css', 'evaluations.css', 'ai-logs.css',
  'agents.js', 'business-data.js', 'business.js', 'evaluations.js', 'ai-logs.js', 'app.js',
  'sales-workspace.js','sales-workspace.css','marketing-workspace.js','marketing-dashboard.js','marketing-workspace.css','domain-workspace.js','starting-workspace.js','project-pitches.js','project-pitches.css',
  'runtime-config.js', 'server-client.js', 'marketing.html', 'investment.html', 'project-pages.css'
];
export const contentType = name => name.endsWith('.pdf') ? 'application/pdf' : name.endsWith('.sql') ? 'text/plain; charset=utf-8' : name.endsWith('.html') ? 'text/html; charset=utf-8'
  : name.endsWith('.css') ? 'text/css; charset=utf-8' : 'text/javascript; charset=utf-8';
export const assetHeaders = name => ({'Content-Type':contentType(name),...(publicDownloads.includes(name)?{'Content-Disposition':'attachment; filename="'+name.split('/').at(-1)+'"'}:{})});
