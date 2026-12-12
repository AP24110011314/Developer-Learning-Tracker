import * as service from '../services/github.js';

export async function getStats(req, res, next) {
  try {
    const stats = await service.getGithubStats(req.user.id);
    res.json(stats);
  } catch (err) {
    next(err);
  }
}

export async function listRepos(req, res, next) {
  try {
    const includeForks = req.query.includeForks === 'true';
    res.json(await service.listGithubRepos(req.user.id, { includeForks }));
  } catch (err) {
    next(err);
  }
}

export async function importRepos(req, res, next) {
  try {
    const result = await service.importGithubRepos(req.user.id, req.body.repoIds);
    res.status(201).json(result);
  } catch (err) {
    next(err);
  }
}
