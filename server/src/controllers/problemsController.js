import * as service from '../services/problems.js';

export async function list(req, res, next) {
  try {
    const result = await service.listProblems(req.user.id, {
      q: req.query.q,
      difficulty: req.query.difficulty,
      topic: req.query.topic,
      status: req.query.status,
      from: req.query.from,
      to: req.query.to,
      sort: req.query.sort,
      page: req.query.page ? Number(req.query.page) : 1,
      limit: req.query.limit ? Number(req.query.limit) : 20,
    });
    res.json(result);
  } catch (err) {
    next(err);
  }
}

export async function create(req, res, next) {
  try {
    const doc = await service.createProblem(req.user.id, req.body);
    res.status(201).json(doc);
  } catch (err) {
    next(err);
  }
}

export async function getOne(req, res, next) {
  try {
    const doc = await service.getProblem(req.user.id, req.params.id);
    res.json(doc);
  } catch (err) {
    next(err);
  }
}

export async function update(req, res, next) {
  try {
    const doc = await service.updateProblem(req.user.id, req.params.id, req.body);
    res.json(doc);
  } catch (err) {
    next(err);
  }
}

export async function due(req, res, next) {
  try {
    const result = await service.getDueProblems(req.user.id);
    res.json(result);
  } catch (err) {
    next(err);
  }
}

export async function review(req, res, next) {
  try {
    const doc = await service.reviewProblem(req.user.id, req.params.id, req.body.outcome);
    res.json(doc);
  } catch (err) {
    next(err);
  }
}

export async function exportCsv(req, res, next) {
  try {
    const csv = await service.exportProblemsCsv(req.user.id, {
      q: req.query.q,
      difficulty: req.query.difficulty,
      topic: req.query.topic,
      status: req.query.status,
      from: req.query.from,
      to: req.query.to,
      sort: req.query.sort,
    });
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="bigo-problems.csv"');
    res.send(csv);
  } catch (err) {
    next(err);
  }
}

export async function previewCsv(req, res, next) {
  try {
    res.json(await service.previewProblemsCsv(req.user.id, req.body.csv));
  } catch (err) {
    next(err);
  }
}

export async function importCsv(req, res, next) {
  try {
    res.status(201).json(await service.importProblemsCsv(req.user.id, req.body.csv));
  } catch (err) {
    next(err);
  }
}

export async function remove(req, res, next) {
  try {
    await service.deleteProblem(req.user.id, req.params.id);
    res.json({ message: 'Deleted' });
  } catch (err) {
    next(err);
  }
}
