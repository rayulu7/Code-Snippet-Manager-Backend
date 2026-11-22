import express from 'express';
import { body, validationResult } from 'express-validator';
import mongoose from 'mongoose';
import Snippet from '../models/Snippet.js';
import Collection from '../models/Collection.js';
import User from '../models/User.js';
import SnippetVersion from '../models/SnippetVersion.js';
import Favorite from '../models/Favorite.js';
import { protect, optionalAuth } from '../middleware/auth.js';
import { validateProfanity } from '../utils/profanityFilter.js';

const router = express.Router();

// Allowlist for snippet fields to prevent field injection attacks
const SNIPPET_ALLOWED_FIELDS = ['title', 'description', 'code', 'language', 'tags', 'isPublic'];

// In-memory cache for popular tags (5-minute TTL)
let tagCache = {
  data: null,
  timestamp: 0,
  key: '',
};

export function invalidateTagCache() {
  tagCache = { data: null, timestamp: 0, key: '' };
}

function pickAllowedFields(body, allowedFields) {
  return allowedFields.reduce((acc, key) => {
    if (key in body) acc[key] = body[key];
    return acc;
  }, {});
}

// ─── GET ALL SNIPPETS ─────────────────────────────────────────────────────────
router.get('/', optionalAuth, async (req, res) => {
  try {
    const { language, tags, author, sort = 'newest' } = req.query;
    const query = {};

    const page = Number.parseInt(req.query.page ?? 1, 10);
    const limit = Number.parseInt(req.query.limit ?? 20, 10);
    const safePage = Number.isFinite(page) && page > 0 ? page : 1;
    const safeLimit = Number.isFinite(limit) && limit > 0 && limit <= 100 ? limit : 20;

    if (req.user && req.user._id) {
      query.$or = [
        { isPublic: true },
        { author: new mongoose.Types.ObjectId(req.user._id) }
      ];
    } else {
      query.isPublic = true;
    }

    if (language) query.language = language;

    if (tags) {
      const tagArray = Array.isArray(tags)
        ? tags
        : String(tags).split(',').map((t) => t.trim()).filter(Boolean);
      if (tagArray.length) query.tags = { $in: tagArray };
    }

    if (author) {
      if (mongoose.Types.ObjectId.isValid(author)) {
        query.author = new mongoose.Types.ObjectId(author);
      } else {
        return res.status(400).json({ message: 'Invalid author id' });
      }
    }

    // Sort options
    const sortOptions = {
      newest: { createdAt: -1 },
      oldest: { createdAt: 1 },
      views: { views: -1 },
      likes: { likeCount: -1 },
      forks: { forkCount: -1 },
    };
    const sortQuery = sortOptions[sort] || sortOptions.newest;

    const skip = (safePage - 1) * safeLimit;

    // Parallelize find and countDocuments, exclude unbounded likes array
    const [snippets, total] = await Promise.all([
      Snippet.find(query)
        .select('-likes')
        .populate('author', 'username avatar')
        .populate({
          path: 'forkedFrom',
          select: 'title author',
          populate: { path: 'author', select: 'username' }
        })
        .sort(sortQuery)
        .skip(skip)
        .limit(safeLimit)
        .lean()
        .exec(),
      Snippet.countDocuments(query).exec(),
    ]);

    // Add isLiked field if user is authenticated without leaking likes array
    const userId = req.user?._id?.toString();
    let likedSet = new Set();
    if (userId && snippets.length > 0) {
      const snippetIds = snippets.map(s => s._id);
      const likedDocs = await Snippet.find({
        _id: { $in: snippetIds },
        likes: req.user._id,
      }).distinct('_id');
      likedSet = new Set(likedDocs.map(id => id.toString()));
    }

    const enriched = snippets.map(s => {
      const item = { ...s };
      delete item.likes;
      return {
        ...item,
        isLiked: likedSet.has(s._id.toString()),
      };
    });

    res.json({
      snippets: enriched,
      totalPages: Math.ceil(total / safeLimit),
      currentPage: safePage,
      total,
    });
  } catch (error) {
    console.error('Get snippets error:', error);
    res.status(500).json({ message: 'Server error', error: error.message });
  }
});

// ─── MY SNIPPETS ──────────────────────────────────────────────────────────────
router.get('/my', protect, async (req, res) => {
  try {
    const { sort = 'newest' } = req.query;
    const page = Number.parseInt(req.query.page ?? 1, 10);
    const limit = Number.parseInt(req.query.limit ?? 20, 10);
    const safePage = Number.isFinite(page) && page > 0 ? page : 1;
    const safeLimit = Number.isFinite(limit) && limit > 0 && limit <= 100 ? limit : 20;

    const sortOptions = {
      newest: { createdAt: -1 },
      oldest: { createdAt: 1 },
      views: { views: -1 },
      likes: { likeCount: -1 },
    };
    const sortQuery = sortOptions[sort] || sortOptions.newest;

    const query = { author: req.user._id };
    const skip = (safePage - 1) * safeLimit;

    const [snippets, total] = await Promise.all([
      Snippet.find(query)
        .select('-likes')
        .populate('author', 'username avatar')
        .sort(sortQuery)
        .skip(skip)
        .limit(safeLimit)
        .lean()
        .exec(),
      Snippet.countDocuments(query).exec(),
    ]);

    const userId = req.user._id.toString();
    let likedSet = new Set();
    if (snippets.length > 0) {
      const snippetIds = snippets.map(s => s._id);
      const likedDocs = await Snippet.find({
        _id: { $in: snippetIds },
        likes: req.user._id,
      }).distinct('_id');
      likedSet = new Set(likedDocs.map(id => id.toString()));
    }

    const enriched = snippets.map(s => {
      const item = { ...s };
      delete item.likes;
      return {
        ...item,
        isLiked: likedSet.has(s._id.toString()),
      };
    });

    res.json({
      snippets: enriched,
      totalPages: Math.ceil(total / safeLimit),
      currentPage: safePage,
      total,
    });
  } catch (error) {
    console.error('Get my snippets error:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// ─── GET POPULAR TAGS ─────────────────────────────────────────────────────────
router.get('/tags', async (req, res) => {
  try {
    const { limit = 50, search } = req.query;
    const parsedLimit = Math.min(Math.max(parseInt(limit, 10) || 50, 1), 100);
    const cacheKey = `${parsedLimit}_${search || ''}`;
    const now = Date.now();

    res.set('Cache-Control', 'public, max-age=120, stale-while-revalidate=300');

    if (tagCache.data && tagCache.key === cacheKey && now - tagCache.timestamp < 5 * 60 * 1000) {
      return res.json(tagCache.data);
    }

    const pipeline = [
      { $match: { isPublic: true, tags: { $exists: true, $not: { $size: 0 } } } },
      { $unwind: '$tags' },
    ];

    if (search && typeof search === 'string' && search.trim()) {
      pipeline.push({
        $match: { tags: { $regex: search.trim().toLowerCase(), $options: 'i' } },
      });
    }

    pipeline.push(
      { $group: { _id: '$tags', count: { $sum: 1 } } },
      { $sort: { count: -1 } },
      { $limit: parsedLimit }
    );

    const result = await Snippet.aggregate(pipeline);
    const formatted = result.map(r => ({ tag: r._id, count: r.count }));

    tagCache = {
      data: formatted,
      timestamp: now,
      key: cacheKey,
    };

    res.json(formatted);
  } catch (error) {
    console.error('Get tags error:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// ─── GET PINNED SNIPPETS ───────────────────────────────────────────────────────
router.get('/pinned', optionalAuth, async (req, res) => {
  try {
    const privacyFilter = req.user
      ? { $or: [{ isPublic: true }, { author: req.user._id }] }
      : { isPublic: true };

    const query = { $and: [privacyFilter, { isPinned: true }] };

    const snippets = await Snippet.find(query)
      .select('-likes')
      .populate('author', 'username avatar')
      .sort({ pinnedOrder: 1, pinnedAt: -1 })
      .limit(10)
      .lean();

    const userId = req.user?._id?.toString();
    let likedSet = new Set();
    if (userId && snippets.length > 0) {
      const snippetIds = snippets.map((s) => s._id);
      const likedDocs = await Snippet.find({
        _id: { $in: snippetIds },
        likes: req.user._id,
      }).distinct('_id');
      likedSet = new Set(likedDocs.map((id) => id.toString()));
    }

    const enriched = snippets.map((s) => {
      const item = { ...s };
      delete item.likes;
      return {
        ...item,
        isLiked: likedSet.has(s._id.toString()),
      };
    });

    res.json(enriched);
  } catch (error) {
    console.error('Get pinned snippets error:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// ─── GET RAW SNIPPET (CLI / CURL) ─────────────────────────────────────────────
router.get('/:id/raw', optionalAuth, async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(404).json({ message: 'Snippet not found' });
    }

    const snippet = await Snippet.findById(req.params.id);
    if (!snippet) {
      return res.status(404).json({ message: 'Snippet not found' });
    }

    const authorId = (snippet.author?._id || snippet.author)?.toString();
    if (!snippet.isPublic && (!req.user || authorId !== req.user._id.toString())) {
      return res.status(403).json({ message: 'Access denied' });
    }

    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    return res.status(200).send(snippet.code);
  } catch (error) {
    console.error('Get raw snippet error:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// ─── GET SINGLE SNIPPET ───────────────────────────────────────────────────────
router.get('/:id', optionalAuth, async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(404).json({ message: 'Snippet not found' });
    }

    const snippet = await Snippet.findById(req.params.id)
      .populate('author', 'username avatar')
      .populate({
        path: 'forkedFrom',
        select: 'title author',
        populate: { path: 'author', select: 'username' }
      });

    if (!snippet) return res.status(404).json({ message: 'Snippet not found' });

    const authorId = (snippet.author?._id || snippet.author)?.toString();
    if (!snippet.isPublic && (!req.user || authorId !== req.user._id.toString())) {
      return res.status(403).json({ message: 'Access denied' });
    }

    // Non-blocking view counter: update asynchronously in background
    Snippet.findByIdAndUpdate(req.params.id, { $inc: { views: 1 } })
      .exec()
      .catch((err) => console.error('Failed to increment snippet views:', err));

    const userId = req.user?._id?.toString();
    const plain = snippet.toObject();
    plain.views = (plain.views || 0) + 1;
    plain.isLiked = userId ? (plain.likes || []).some(id => id.toString() === userId) : false;
    delete plain.likes;

    res.json(plain);
  } catch (error) {
    console.error('Get snippet error:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// ─── CREATE SNIPPET ───────────────────────────────────────────────────────────
router.post(
  '/',
  protect,
  [
    body('title').trim().notEmpty().withMessage('Title is required'),
    body('code').notEmpty().withMessage('Code is required'),
    body('language').notEmpty().withMessage('Language is required'),
    body('tags').optional().isArray({ max: 10 }).withMessage('Tags must be an array with at most 10 items'),
    body('tags.*').optional().isString().trim().isLength({ max: 30 }).withMessage('Each tag must be 30 characters or less'),
  ],
  async (req, res) => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        return res.status(400).json({ errors: errors.array() });
      }

      const profanityError = validateProfanity(req.body, ['title', 'description', 'tags']);
      if (profanityError) return res.status(400).json({ message: profanityError });

      // Sanitize: only allow whitelisted fields
      const safeData = pickAllowedFields(req.body, SNIPPET_ALLOWED_FIELDS);

      const snippet = await Snippet.create({ ...safeData, author: req.user._id });
      invalidateTagCache();
      const populated = await Snippet.findById(snippet._id).populate('author', 'username avatar');

      res.status(201).json(populated);
    } catch (error) {
      console.error('Create snippet error:', error);
      res.status(500).json({ message: 'Server error' });
    }
  }
);

// ─── UPDATE SNIPPET ───────────────────────────────────────────────────────────
router.put('/:id', protect, async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(404).json({ message: 'Snippet not found' });
    }

    const snippet = await Snippet.findById(req.params.id);
    if (!snippet) return res.status(404).json({ message: 'Snippet not found' });

    if (snippet.author.toString() !== req.user._id.toString()) {
      return res.status(403).json({ message: 'Not authorized to update this snippet' });
    }

    const profanityError = validateProfanity(req.body, ['title', 'description', 'tags']);
    if (profanityError) return res.status(400).json({ message: profanityError });

    const safeData = pickAllowedFields(req.body, SNIPPET_ALLOWED_FIELDS);

    // Save pre-update state snapshot if code/title/description/language changes
    const isCodeChanged = safeData.code !== undefined && safeData.code !== snippet.code;
    const isTitleChanged = safeData.title !== undefined && safeData.title !== snippet.title;
    const isDescChanged = safeData.description !== undefined && safeData.description !== snippet.description;
    const isLangChanged = safeData.language !== undefined && safeData.language !== snippet.language;

    if (isCodeChanged || isTitleChanged || isDescChanged || isLangChanged) {
      const latestVersionDoc = await SnippetVersion.findOne({ snippet: snippet._id }).sort({ versionNumber: -1 });
      const nextVer = (latestVersionDoc?.versionNumber || 0) + 1;

      let summary = 'Updated snippet metadata';
      if (isCodeChanged) summary = 'Updated snippet code';
      else if (isTitleChanged) summary = 'Updated snippet title';
      else if (isDescChanged) summary = 'Updated snippet description';
      else if (isLangChanged) summary = 'Updated snippet language';

      await SnippetVersion.create({
        snippet: snippet._id,
        versionNumber: nextVer,
        title: snippet.title,
        code: snippet.code,
        description: snippet.description || '',
        language: snippet.language,
        tags: snippet.tags || [],
        changeSummary: summary,
        createdBy: req.user._id,
      });
    }

    invalidateTagCache();

    const updated = await Snippet.findByIdAndUpdate(req.params.id, safeData, {
      new: true,
      runValidators: true,
    }).populate('author', 'username avatar');

    res.json(updated);
  } catch (error) {
    console.error('Update snippet error:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// ─── DELETE SNIPPET ───────────────────────────────────────────────────────────
router.delete('/:id', protect, async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(404).json({ message: 'Snippet not found' });
    }

    const snippet = await Snippet.findById(req.params.id);
    if (!snippet) return res.status(404).json({ message: 'Snippet not found' });

    if (snippet.author.toString() !== req.user._id.toString()) {
      return res.status(403).json({ message: 'Not authorized to delete this snippet' });
    }

    // Clean up references in collections, favorites, and versions
    await Promise.all([
      Collection.updateMany(
        { snippets: req.params.id },
        { $pull: { snippets: req.params.id } }
      ),
      Favorite.deleteMany({ snippet: req.params.id }),
      SnippetVersion.deleteMany({ snippet: req.params.id }),
    ]);

    await Snippet.findByIdAndDelete(req.params.id);
    invalidateTagCache();
    res.json({ message: 'Snippet deleted successfully' });
  } catch (error) {
    console.error('Delete snippet error:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// ─── FORK SNIPPET ─────────────────────────────────────────────────────────────
router.post('/:id/fork', protect, async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(404).json({ message: 'Snippet not found' });
    }

    const original = await Snippet.findById(req.params.id).populate('author', 'username');
    if (!original) return res.status(404).json({ message: 'Snippet not found' });
    if (!original.isPublic) return res.status(403).json({ message: 'Cannot fork private snippet' });

    const forked = await Snippet.create({
      title: `${original.title} (forked)`,
      description: original.description,
      code: original.code,
      language: original.language,
      tags: original.tags,
      isPublic: true,
      author: req.user._id,
      forkedFrom: original._id,
    });

    // Atomic increment of forkCount
    await Snippet.findByIdAndUpdate(original._id, { $inc: { forkCount: 1 } });
    invalidateTagCache();

    const populated = await Snippet.findById(forked._id)
      .populate('author', 'username avatar')
      .populate('forkedFrom', 'title author');

    res.status(201).json(populated);
  } catch (error) {
    console.error('Fork snippet error:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// ─── GET FORKS ────────────────────────────────────────────────────────────────
router.get('/:id/forks', async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(404).json({ message: 'Snippet not found' });
    }

    const [forks, total] = await Promise.all([
      Snippet.find({ forkedFrom: req.params.id })
        .populate('author', 'username')
        .select('author createdAt')
        .sort({ createdAt: -1 })
        .limit(50),
      Snippet.countDocuments({ forkedFrom: req.params.id }),
    ]);

    res.json({
      forks: forks.map(f => ({ username: f.author?.username || 'Unknown', forkedAt: f.createdAt })),
      total,
    });
  } catch (error) {
    console.error('Get forks error:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// ─── LIKE SNIPPET ─────────────────────────────────────────────────────────────
router.post('/:id/like', protect, async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(404).json({ message: 'Snippet not found' });
    }

    const snippet = await Snippet.findById(req.params.id);
    if (!snippet) return res.status(404).json({ message: 'Snippet not found' });

    if (!snippet.isPublic && snippet.author.toString() !== req.user._id.toString()) {
      return res.status(403).json({ message: 'Cannot like private snippet' });
    }

    const alreadyLiked = snippet.likes.some(id => id.toString() === req.user._id.toString());
    if (alreadyLiked) {
      return res.status(400).json({ message: 'Already liked' });
    }

    await Snippet.findByIdAndUpdate(req.params.id, {
      $addToSet: { likes: req.user._id },
      $inc: { likeCount: 1 },
    });

    res.json({ message: 'Liked', likeCount: snippet.likeCount + 1, isLiked: true });
  } catch (error) {
    console.error('Like snippet error:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// ─── UNLIKE SNIPPET ───────────────────────────────────────────────────────────
router.delete('/:id/like', protect, async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(404).json({ message: 'Snippet not found' });
    }

    const snippet = await Snippet.findById(req.params.id);
    if (!snippet) return res.status(404).json({ message: 'Snippet not found' });

    const liked = snippet.likes.some(id => id.toString() === req.user._id.toString());
    if (!liked) return res.status(400).json({ message: 'Not liked yet' });

    await Snippet.findByIdAndUpdate(req.params.id, {
      $pull: { likes: req.user._id },
      $inc: { likeCount: -1 },
    });

    res.json({ message: 'Unliked', likeCount: Math.max(0, snippet.likeCount - 1), isLiked: false });
  } catch (error) {
    console.error('Unlike snippet error:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// ─── PIN SNIPPET ──────────────────────────────────────────────────────────────
router.post('/:id/pin', protect, async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(404).json({ message: 'Snippet not found' });
    }

    const snippet = await Snippet.findById(req.params.id);
    if (!snippet) return res.status(404).json({ message: 'Snippet not found' });

    if (snippet.author.toString() !== req.user._id.toString()) {
      return res.status(403).json({ message: 'Only snippet owner can pin this snippet' });
    }

    const countPinned = await Snippet.countDocuments({ author: req.user._id, isPinned: true });
    if (countPinned >= 6) {
      return res.status(400).json({ message: 'Maximum of 6 pinned snippets allowed' });
    }

    const updated = await Snippet.findByIdAndUpdate(
      req.params.id,
      {
        isPinned: true,
        pinnedBy: req.user._id,
        pinnedAt: new Date(),
        pinnedOrder: countPinned + 1,
      },
      { new: true }
    ).populate('author', 'username avatar');

    res.json({ message: 'Snippet pinned', snippet: updated });
  } catch (error) {
    console.error('Pin snippet error:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// ─── UNPIN SNIPPET ────────────────────────────────────────────────────────────
router.delete('/:id/pin', protect, async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(404).json({ message: 'Snippet not found' });
    }

    const snippet = await Snippet.findById(req.params.id);
    if (!snippet) return res.status(404).json({ message: 'Snippet not found' });

    if (snippet.author.toString() !== req.user._id.toString()) {
      return res.status(403).json({ message: 'Only snippet owner can unpin this snippet' });
    }

    const updated = await Snippet.findByIdAndUpdate(
      req.params.id,
      {
        isPinned: false,
        pinnedBy: null,
        pinnedAt: null,
      },
      { new: true }
    ).populate('author', 'username avatar');

    res.json({ message: 'Snippet unpinned', snippet: updated });
  } catch (error) {
    console.error('Unpin snippet error:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

export default router;
