import { Router } from 'express';
import { z } from 'zod';
import { requireAuth } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import * as ctrl from '../controllers/githubController.js';

const router = Router();
router.use(requireAuth);

const listReposSchema = z.object({
  query: z.object({
    includeForks: z.enum(['true', 'false']).optional(),
  }),
});

const importSchema = z.object({
  body: z.object({
    repoIds: z.array(z.coerce.number().int().positive()).min(1).max(100),
  }),
});

router.get('/', ctrl.getStats);
router.get('/repos', validate(listReposSchema), ctrl.listRepos);
router.post('/import', validate(importSchema), ctrl.importRepos);

export default router;
