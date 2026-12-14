import { Router, type Request, type Response, type RequestHandler } from 'express';
import { OpenAPIRegistry, extendZodWithOpenApi } from '@asteasolutions/zod-to-openapi';
import { z, type ZodTypeAny } from 'zod';
import type { Permission, ModuleKey } from '@cuadra/shared';
import { authenticate } from '../middleware/authenticate.js';
import { forbidden } from './errors.js';

extendZodWithOpenApi(z);
export const registry = new OpenAPIRegistry();
registry.registerComponent('securitySchemes', 'bearer', { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' });
registry.registerComponent('securitySchemes', 'apiKey', { type: 'apiKey', in: 'header', name: 'X-API-Key' });

type Method = 'get' | 'post' | 'patch' | 'delete';

interface RouteDef<B extends ZodTypeAny | undefined, Q extends ZodTypeAny | undefined> {
  method: Method;
  path: string;
  /** null = público; 'authenticated' = cualquier usuario autenticado; si no, permiso exacto (BR-RBAC-002). */
  permission: Permission | 'authenticated' | null;
  module?: ModuleKey;
  summary: string;
  tag: string;
  body?: B;
  query?: Q;
  status?: number;
}

type Infer<T> = T extends ZodTypeAny ? z.infer<T> : undefined;

export interface HandlerArgs<B, Q> {
  req: Request;
  res: Response;
  body: B;
  query: Q;
  params: Record<string, string>;
}

/** Declara una ruta: auth + permiso + módulo + validación Zod + documentación OpenAPI en un solo lugar. */
export function defineRoute<B extends ZodTypeAny | undefined = undefined, Q extends ZodTypeAny | undefined = undefined>(
  router: Router,
  prefix: string,
  def: RouteDef<B, Q>,
  handler: (a: HandlerArgs<Infer<B>, Infer<Q>>) => Promise<unknown>,
) {
  const chain: RequestHandler[] = [];
  if (def.permission !== null) chain.push(authenticate);
  if (def.module) {
    const mod = def.module;
    chain.push((req, _res, next) => (req.ctx.planModules.has(mod) ? next() : next(forbidden(`El módulo "${mod}" no está en su plan`, 'module_not_in_plan'))));
  }
  if (def.permission && def.permission !== 'authenticated') {
    const perm = def.permission;
    chain.push((req, _res, next) => (req.ctx.permissions.has(perm) ? next() : next(forbidden(`Requiere el permiso ${perm}`))));
  }
  router[def.method](def.path, ...chain, async (req: Request, res: Response) => {
    const body = def.body ? def.body.parse(req.body ?? {}) : undefined;
    const query = def.query ? def.query.parse(req.query) : undefined;
    const out = await handler({ req, res, body: body as Infer<B>, query: query as Infer<Q>, params: req.params as Record<string, string> });
    if (!res.headersSent) res.status(def.status ?? (def.method === 'post' ? 201 : 200)).json(out ?? { ok: true });
  });

  const oaPath = (prefix + def.path).replace(/:(\w+)/g, '{$1}');
  const pathParams = [...oaPath.matchAll(/\{(\w+)\}/g)].map((m) => m[1]);
  registry.registerPath({
    method: def.method,
    path: oaPath,
    tags: [def.tag],
    summary: def.summary,
    description: def.permission ? `Permiso requerido: \`${def.permission}\`` : 'Público',
    security: def.permission ? [{ bearer: [] }, { apiKey: [] }] : [],
    request: {
      ...(def.body ? { body: { content: { 'application/json': { schema: def.body } } } } : {}),
      ...(def.query ? { query: def.query as never } : {}),
      ...(pathParams.length ? { params: z.object(Object.fromEntries(pathParams.map((p) => [p, z.string()]))) } : {}),
    },
    responses: {
      [def.status ?? (def.method === 'post' ? 201 : 200)]: { description: 'OK' },
      400: { description: 'validation_error' },
      401: { description: 'unauthorized' },
      403: { description: 'forbidden | company_not_allowed | module_not_in_plan' },
    },
  });
}

export const newRouter = () => Router();
