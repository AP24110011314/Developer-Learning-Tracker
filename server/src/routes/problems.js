import { Router } from 'express';
import { z } from 'zod';
import mongoose from 'mongoose';
import { validate, optionalHttpUrl } from '../middleware/validate.js';
import { requireAuth } from '../middleware/auth.js';
import * as ctrl from '../controllers/problemsController.js';

const router = Router();
router.use(requireAuth);

const difficulty = z.enum(['easy', 'medium', 'hard']);
const status = z.enum(['solved', 'revisit', 'stuck']);
const sortOption = z.enum([
  'date_desc',
  'date_asc',
  'difficulty_asc',
  'difficulty_desc',
  'time_desc',
  'time_asc',
]);

const listSchema = z.object({
  query: z.object({
    q: z.string().max(200).optional(),
    difficulty: difficulty.optional(),
    topic: z.string().max(100).optional(),
    status: status.optional(),
    from: z.string().datetime({ offset: true }).or(z.string().regex(/^\d{4}-\d{2}-\d{2}$/)).optional(),
    to: z.string().datetime({ offset: true }).or(z.string().regex(/^\d{4}-\d{2}-\d{2}$/)).optional(),
    sort: sortOption.optional(),
    page: z.coerce.number().int().min(1).max(1000).optional(),
    limit: z.coerce.number().int().min(1).max(100).optional(),
  }),
});

const objectId = z.string().refine((v) => mongoose.isValidObjectId(v), 'Invalid id');

const createSchema = z.object({
  body: z.object({
    title: z.string().min(1).max(300),
    platform: z.string().max(50).optional(),
    url: optionalHttpUrl,
    difficulty: difficulty.optional(),
    topics: z.array(z.string().max(50)).max(30).optional(),
    status: status.optional(),
    timeMinutes: z.number().min(0).max(100000).optional(),
    notes: z.string().max(5000).optional(),
    solvedAt: z.string().datetime({ offset: true }).optional(),
    source: z.enum(['manual', 'sync']).optional(),
    externalId: z.string().max(200).optional(),
  }),
});

const idParamSchema = z.object({
  params: z.object({ id: objectId }),
});

const updateSchema = z.object({
  params: z.object({ id: objectId }),
  body: createSchema.shape.body.partial(),
});

const reviewSchema = z.object({
  params: z.object({ id: objectId }),
  body: z.object({
    outcome: z.enum(['reviewed', 'forgot']),
  }),
});

const csvBodySchema = z.object({
  body: z.object({
    csv: z.string().min(1).max(900000),
  }),
});

router.get('/', validate(listSchema), ctrl.list);
router.get('/due', ctrl.due);
router.get('/export', validate(listSchema), ctrl.exportCsv);
router.post('/import/preview', validate(csvBodySchema), ctrl.previewCsv);
router.post('/import', validate(csvBodySchema), ctrl.importCsv);
router.post('/', validate(createSchema), ctrl.create);
router.get('/:id', validate(idParamSchema), ctrl.getOne);
router.put('/:id', validate(updateSchema), ctrl.update);
router.post('/:id/review', validate(reviewSchema), ctrl.review);
router.delete('/:id', validate(idParamSchema), ctrl.remove);

export default router;
