import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import { OpenApiGeneratorV31 } from '@asteasolutions/zod-to-openapi';
import { env } from './env.js';
import { problemHandler, notFound } from './lib/errors.js';
import { registry } from './lib/route.js';
import { authRouter } from './modules/auth.js';
import { oidcRouter } from './modules/oidc.js';
import { thirdPartiesRouter } from './modules/third-parties.js';
import { productsRouter } from './modules/products.js';
import { adminRouter } from './modules/admin.js';
import { inventoryRouter } from './modules/inventory.js';
import { salesRouter } from './modules/sales.js';
import { accountingRouter } from './modules/accounting.js';
import { dashboardRouter } from './modules/dashboard.js';
import { forecastRouter } from './modules/forecast.js';

export function createApp() {
  const app = express();
  app.disable('x-powered-by');
  app.use(helmet({ contentSecurityPolicy: false }));
  app.use(cors({ origin: env.frontendUrl, credentials: true }));
  app.use(express.json({ limit: '1mb' }));

  app.get('/health', (_req, res) => {
    res.json({ status: 'ok', service: 'bussiness-api' });
  });

  app.use('/api/v1/auth', authRouter);
  app.use('/api/v1/auth', oidcRouter);
  for (const r of [thirdPartiesRouter, productsRouter, adminRouter, inventoryRouter, salesRouter, accountingRouter, dashboardRouter, forecastRouter]) app.use('/api/v1', r);

  let spec: unknown;
  app.get('/api/v1/openapi.json', (_req, res) => {
    spec ??= new OpenApiGeneratorV31(registry.definitions).generateDocument({
      openapi: '3.1.0',
      info: { title: 'CuadraERP API', version: '0.1.0', description: 'API REST de CuadraERP. Única capa de reglas de negocio (SPEC-03).' },
      servers: [{ url: `http://localhost:${env.port}` }],
    });
    res.json(spec);
  });
  app.get('/docs', (_req, res) => {
    res.type('html').send(`<!doctype html><html><head><meta charset="utf-8"><title>CuadraERP API</title>
<link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/swagger-ui-dist@5.18.2/swagger-ui.css"></head>
<body><div id="ui"></div><script src="https://cdn.jsdelivr.net/npm/swagger-ui-dist@5.18.2/swagger-ui-bundle.js"></script>
<script>SwaggerUIBundle({url:'/api/v1/openapi.json',dom_id:'#ui'})</script></body></html>`);
  });

  app.use((_req, _res, next) => next(notFound('Ruta')));
  app.use(problemHandler);
  return app;
}
