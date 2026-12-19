import 'express-async-errors';
import express, { type ErrorRequestHandler } from 'express';
import cors from 'cors';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import { ZodError } from 'zod';
import type { Config } from './config.js';
import { requireAuth } from './middleware/auth.js';
import { apiRouter } from './routes/api.js';
import { memoryRouter } from './memory/routes.js';
import { devicesRouter, type Sessions } from './devices/routes.js';
import type { Authenticator, StoreFactory } from './store/types.js';
import type { VoiceStore } from './voice/store.js';
import type { Registry } from './voice/engine.js';
import { voiceRouter } from './voice/routes.js';
import type { SttRegistry } from './voice/stt/types.js';
import type { AiStore } from './ai/store.js';
import type { AiEnv, AiRegistry } from './ai/service.js';
import { aiRouter } from './ai/routes.js';
import { AiError } from './ai/types.js';

export type Deps = { config: Pick<Config, 'corsOrigins'> & Partial<Pick<Config, 'trustProxy' | 'logRequests'>>; authenticate: Authenticator; storeFor: StoreFactory; voice?: { store: VoiceStore; registry: Registry; stt?: SttRegistry }; sessions?: Sessions; ai?: { store: AiStore; registry: AiRegistry; env: AiEnv; contextBudget?: number } };

const disabledAi: express.RequestHandler = (req, res, next) =>
  /^\/ai(\/|$)|^\/conversations\/[^/]+\/chat$/.test(req.path) ? void res.status(503).json({ error: 'AI is disabled: set SUPABASE_SERVICE_ROLE_KEY on the server.', code: 'ai_disabled' }) : next();

export function createApp({ config, authenticate, storeFor, voice, ai, sessions }: Deps) {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', config.trustProxy ?? 1);
  app.use(helmet());
  app.use(
    cors({
      origin: (origin, cb) => {
        // Non-browser clients (Android, Electron main, curl) send no Origin header.
        if (!origin || config.corsOrigins.includes(origin)) return cb(null, true);
        cb(new Error('Origin not allowed'));
      },
      allowedHeaders: ['Authorization', 'Content-Type'],
      methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'],
    }),
  );
  app.use(express.json({ limit: '256kb' }));
  // One log line per API request: method, path (no query string), status, duration. Never headers, bodies or tokens.
  if (config.logRequests) app.use((req, res, next) => { const t0 = Date.now(); res.on('finish', () => { if (req.path !== '/health') console.log(JSON.stringify({ t: new Date().toISOString(), m: req.method, p: req.path, s: res.statusCode, ms: Date.now() - t0 })); }); next(); });
  app.use(rateLimit({ windowMs: 60_000, limit: 300, standardHeaders: true, legacyHeaders: false }));

  app.get('/health', (_req, res) => res.json({ ok: true })); // liveness: process is up (used by Docker/load balancers)
  // Readiness: which optional subsystems are enabled. Never reveals keys or values.
  app.get('/ready', (_req, res) => res.json({ ok: true, features: { voice: Boolean(voice), speech_to_text: Boolean(voice?.stt), ai: Boolean(ai), sign_out_others: Boolean(sessions) } }));
  const auth = requireAuth(authenticate, storeFor);
  app.use('/api/voice', auth, voice ? voiceRouter(voice) : (_req, res) => res.status(503).json({ error: 'Voice engine is disabled: set SUPABASE_SERVICE_ROLE_KEY on the server.', code: 'voice_disabled' }));
  app.use('/api/memory', auth, memoryRouter());
  app.use('/api/devices', auth, devicesRouter({ sessions }));
  app.use('/api', auth, ai ? aiRouter(ai) : disabledAi);
  app.use('/api', auth, apiRouter());

  app.use((_req, res) => res.status(404).json({ error: 'Not found' }));

  const onError: ErrorRequestHandler = (err, _req, res, _next) => {
    if (err instanceof ZodError) {
      return res.status(400).json({ error: 'Invalid request', details: err.issues.map((i) => ({ path: i.path.join('.'), message: i.message })) });
    }
    if (err instanceof AiError) return res.status(err.status).json({ error: err.message, code: err.code });
    if (err?.type === 'entity.parse.failed') return res.status(400).json({ error: 'Malformed JSON' });
    if (err?.name === 'MulterError') return res.status(400).json({ error: `Upload rejected: ${err.message}` });
    if (err?.message === 'Origin not allowed') return res.status(403).json({ error: err.message });
    console.error(err);
    res.status(500).json({ error: 'Internal server error' });
  };
  app.use(onError);
  return app;
}
