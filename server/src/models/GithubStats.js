import mongoose from 'mongoose';

const languageSchema = new mongoose.Schema(
  {
    name: { type: String, required: true },
    count: { type: Number, required: true, min: 0 },
  },
  { _id: false }
);

const topRepoSchema = new mongoose.Schema(
  {
    repoId: { type: Number, required: true },
    name: { type: String, required: true },
    description: { type: String, default: '' },
    url: { type: String, default: '' },
    homepage: { type: String, default: '' },
    language: { type: String, default: '' },
    stars: { type: Number, default: 0, min: 0 },
    forks: { type: Number, default: 0, min: 0 },
    updatedAt: { type: Date },
  },
  { _id: false }
);

const githubStatsSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, unique: true },
    username: { type: String, required: true, trim: true },
    avatarUrl: { type: String, default: '' },
    followers: { type: Number, default: 0, min: 0 },
    publicRepos: { type: Number, default: 0, min: 0 },
    totalStars: { type: Number, default: 0, min: 0 },
    topLanguages: { type: [languageSchema], default: [] },
    contributionsByDate: { type: mongoose.Schema.Types.Mixed, default: {} },
    totalContributions: { type: Number, default: 0, min: 0 },
    topRepos: { type: [topRepoSchema], default: [] },
    lastSyncedAt: { type: Date, default: Date.now },
  },
  { timestamps: true }
);

export const GithubStats = mongoose.model('GithubStats', githubStatsSchema);
