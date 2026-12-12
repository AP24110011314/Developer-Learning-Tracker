import { User } from '../models/User.js';
import { Project } from '../models/Project.js';
import { GithubStats } from '../models/GithubStats.js';
import { getOverview, getHeatmap, getTopics, getDifficulty } from './stats.js';

function hidden() {
  const err = new Error('Profile not found');
  err.statusCode = 404;
  return err;
}

/** Public profile — never leaks email, passwordHash, or timezone. */
export async function getPublicProfile(username, year) {
  const user = await User.findOne({ username }).lean();
  if (!user || !user.privacy?.profilePublic) throw hidden();

  const userId = String(user._id);
  const [overview, topics, difficulty] = await Promise.all([
    getOverview(userId),
    getTopics(userId, 10),
    getDifficulty(userId),
  ]);

  const showGithub = Boolean(user.privacy?.showGithub);
  const handles = {
    leetcode: user.handles?.leetcode || '',
    codeforces: user.handles?.codeforces || '',
  };
  if (showGithub && user.handles?.github) {
    handles.github = user.handles.github;
  }

  const profile = {
    username: user.username,
    bio: user.bio || '',
    avatar: user.avatar || '',
    handles,
    stats: {
      totalSolved: overview.totalSolved,
      currentStreak: overview.currentStreak,
      longestStreak: overview.longestStreak,
    },
    topTopics: topics,
    byDifficulty: difficulty,
  };

  if (user.privacy?.showHeatmap) {
    const heatmap = await getHeatmap(userId, year);
    profile.heatmap = heatmap.counts;
    profile.heatmapYear = heatmap.year;
  }

  if (user.privacy?.showProjects) {
    profile.featuredProjects = await Project.find({ user: user._id, featured: true })
      .select('name description stack repoUrl liveUrl status learnings')
      .sort({ createdAt: -1 })
      .lean();
  }

  if (showGithub) {
    // Public profile reads stored stats only — never calls GitHub on a page visit.
    const gh = await GithubStats.findOne({ user: user._id }).lean();
    if (gh) {
      profile.github = {
        username: gh.username,
        avatarUrl: gh.avatarUrl || '',
        followers: gh.followers ?? 0,
        publicRepos: gh.publicRepos ?? 0,
        totalStars: gh.totalStars ?? 0,
        topLanguages: gh.topLanguages || [],
        contributionsByDate: gh.contributionsByDate || {},
        totalContributions: gh.totalContributions ?? 0,
        topRepos: gh.topRepos || [],
        lastSyncedAt: gh.lastSyncedAt || null,
      };
    }
  }

  return profile;
}
