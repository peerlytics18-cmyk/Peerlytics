// The Express app, without listening or starting jobs, so tests can build it with their own
// config. server.js wires it to the real environment.
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import { createHealthRouter } from './routes/health.js';
import { createAccountRouter } from './src/account/routes.js';
import { createAdminRouter } from './src/admin/routes.js';
import { createBillingRouter } from './src/billing/routes.js';
import { sendError } from './src/auth/errors.js';
import { getAdmin } from './src/auth/firebaseAdmin.js';
import { createAuthRouter } from './src/auth/routes.js';
import { createEmailLinkRouter } from './src/auth/emailLinks.js';
import { createCourseRouter } from './src/courses/routes.js';
import { createExtensionRouter } from './src/jobs/deadlines/extensions.js';
import { createSubmissionRouter } from './src/submissions/routes.js';
import { createSectionRouter } from './src/sections/routes.js';
import { createCommentRouter } from './src/comments/routes.js';
import { createWorkspaceRouter } from './src/workspaces/routes.js';
import { createNotificationRouter } from './src/notifications/routes.js';
import { createGradesRouter } from './src/grades/routes.js';
import { createFeedbackRouter } from './src/feedback/routes.js';
import { createMetrics } from './src/metrics/index.js';

/**
 * @param {{ config: ReturnType<import('./config/index.js').loadConfig>,
 *           metrics?: ReturnType<typeof createMetrics>,
 *           getClients?: typeof getAdmin }} deps
 */
export function createApp({ config, metrics = createMetrics(), getClients = getAdmin }) {
  const app = express();

  app.set('trust proxy', 1); // correct req.ip behind Render/hosting proxies (for rate limiting)
  // Prometheus: count and time every request; GET /metrics for the cluster (step 5.3).
  app.use(metrics.middleware);
  app.use(metrics.router());
  app.use(helmet());
  app.use(cors({ origin: config.corsOrigin }));

  app.use(express.json({ limit: '2mb' }));

  app.use('/api', createHealthRouter());

  app.use('/api', createAuthRouter({ getClients }));
  app.use('/api', createEmailLinkRouter({ getClients }));
  app.use('/api', createAccountRouter({ getClients }));
  app.use('/api', createWorkspaceRouter({ getClients }));
  app.use('/api', createNotificationRouter({ getClients }));
  app.use('/api', createGradesRouter({ getClients }));
  app.use('/api', createFeedbackRouter({ getClients }));
  app.use('/api', createSubmissionRouter({ getClients }));
  app.use('/api', createSectionRouter({ getClients }));
  app.use('/api', createCommentRouter({ getClients }));
  app.use('/api', createExtensionRouter({ getClients }));
  app.use('/api', createCourseRouter({ getClients }));
  app.use('/api', createAdminRouter({ getClients }));
  app.use('/api', createBillingRouter({ getClients }));

  app.use((err, _req, res, _next) => {
    // Malformed JSON from express.json() is a bad body, not a server error.
    if (err.type === 'entity.parse.failed') return sendError(res, 400, 'INVALID_BODY');
    console.error(err);
    res.status(500).json({ error: 'Internal server error' });
  });

  return app;
}
