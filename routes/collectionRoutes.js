import express from 'express';
import mongoose from 'mongoose';
import { body, validationResult } from 'express-validator';
import Collection from '../models/Collection.js';
import Snippet from '../models/Snippet.js';
import { protect, optionalAuth } from '../middleware/auth.js';
import { validateProfanity } from '../utils/profanityFilter.js';

const router = express.Router();

router.get('/', optionalAuth, async (req, res) => {
  try {
    const query = {};

    if (req.user) {
      query.$or = [
        { isPublic: true },
        { owner: req.user._id }
      ];
    } else {
      query.isPublic = true;
    }

    const collections = await Collection.find(query)
      .populate('owner', 'username')
      .populate('snippets', 'title language')
      .sort({ createdAt: -1 });

    res.json(collections);
  } catch (error) {
    console.error('Get collections error:', error);
    res.status(500).json({ message: 'Server error' });
  }
});


router.get('/:id', optionalAuth, async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(404).json({ message: 'Collection not found' });
    }

    const collection = await Collection.findById(req.params.id)
      .populate('owner', 'username')
      .populate('snippets');

    if (!collection) {
      return res.status(404).json({ message: 'Collection not found' });
    }


    const ownerId = (collection.owner?._id || collection.owner)?.toString();
    if (!collection.isPublic && (!req.user || ownerId !== req.user._id.toString())) {
      return res.status(403).json({ message: 'Access denied' });
    }

    res.json(collection);
  } catch (error) {
    console.error('Get collection error:', error);
    res.status(500).json({ message: 'Server error' });
  }
});


router.post(
  '/',
  protect,
  [
    body('name').trim().notEmpty().withMessage('Name is required'),
  ],
  async (req, res) => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        return res.status(400).json({ errors: errors.array() });
      }

      // Profanity check
      const profanityError = validateProfanity(req.body, ['name', 'description']);
      if (profanityError) {
        return res.status(400).json({ message: profanityError });
      }

      const collection = await Collection.create({
        ...req.body,
        owner: req.user._id,
      });

      const populatedCollection = await Collection.findById(collection._id)
        .populate('owner', 'username');

      res.status(201).json(populatedCollection);
    } catch (error) {
      console.error('Create collection error:', error);
      res.status(500).json({ message: 'Server error' });
    }
  }
);


router.put('/:id', protect, async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(404).json({ message: 'Collection not found' });
    }

    const collection = await Collection.findById(req.params.id);

    if (!collection) {
      return res.status(404).json({ message: 'Collection not found' });
    }

   
    if (collection.owner.toString() !== req.user._id.toString()) {
      return res.status(403).json({ message: 'Not authorized to update this collection' });
    }

    // Profanity check
    const profanityError = validateProfanity(req.body, ['name', 'description']);
    if (profanityError) {
      return res.status(400).json({ message: profanityError });
    }

    // Whitelist allowed fields to prevent mass assignment
    const updateData = {};
    if (req.body.name !== undefined) updateData.name = req.body.name;
    if (req.body.description !== undefined) updateData.description = req.body.description;
    if (req.body.isPublic !== undefined) updateData.isPublic = Boolean(req.body.isPublic);

    // Privacy Guard: If setting collection to public, ensure it contains NO private snippets
    if (updateData.isPublic === true && collection.snippets && collection.snippets.length > 0) {
      const privateSnippetCount = await Snippet.countDocuments({
        _id: { $in: collection.snippets },
        isPublic: false,
      });
      if (privateSnippetCount > 0) {
        return res.status(400).json({
          message: 'Cannot make collection public because it contains private snippets. Remove private snippets first.',
        });
      }
    }

    const updatedCollection = await Collection.findByIdAndUpdate(
      req.params.id,
      updateData,
      { new: true, runValidators: true }
    )
      .populate('owner', 'username')
      .populate('snippets');

    res.json(updatedCollection);
  } catch (error) {
    console.error('Update collection error:', error);
    res.status(500).json({ message: 'Server error' });
  }
});


router.delete('/:id', protect, async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(404).json({ message: 'Collection not found' });
    }

    const collection = await Collection.findById(req.params.id);

    if (!collection) {
      return res.status(404).json({ message: 'Collection not found' });
    }

   
    if (collection.owner.toString() !== req.user._id.toString()) {
      return res.status(403).json({ message: 'Not authorized to delete this collection' });
    }

    await Promise.all([
      Collection.findByIdAndDelete(req.params.id),
      Snippet.updateMany(
        { collections: req.params.id },
        { $pull: { collections: req.params.id } }
      ),
    ]);

    res.json({ message: 'Collection deleted successfully' });
  } catch (error) {
    console.error('Delete collection error:', error);
    res.status(500).json({ message: 'Server error' });
  }
});


router.post('/:id/snippets/:snippetId', protect, async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(404).json({ message: 'Collection not found' });
    }
    if (!mongoose.Types.ObjectId.isValid(req.params.snippetId)) {
      return res.status(404).json({ message: 'Snippet not found' });
    }

    const collection = await Collection.findById(req.params.id);
    const snippet = await Snippet.findById(req.params.snippetId);

    if (!collection) {
      return res.status(404).json({ message: 'Collection not found' });
    }

    if (!snippet) {
      return res.status(404).json({ message: 'Snippet not found' });
    }

 
    if (collection.owner.toString() !== req.user._id.toString()) {
      return res.status(403).json({ message: 'Not authorized to modify this collection' });
    }

  
    if (!snippet.isPublic && snippet.author.toString() !== req.user._id.toString()) {
      return res.status(403).json({ message: 'Cannot add private snippet to collection' });
    }

 
    // Check if trying to add a private snippet to a public collection
    if (!snippet.isPublic && collection.isPublic) {
      return res.status(400).json({ 
        message: 'Private snippets can only be added to private collections. Make your collection private first.' 
      });
    }

  
    const alreadyInCollection = collection.snippets.some(
      (id) => id.toString() === req.params.snippetId
    );
    if (!alreadyInCollection) {
      collection.snippets.push(req.params.snippetId);
      await Promise.all([
        collection.save(),
        Snippet.findByIdAndUpdate(req.params.snippetId, {
          $addToSet: { collections: collection._id },
        }),
      ]);
    }

    const populatedCollection = await Collection.findById(collection._id)
      .populate('owner', 'username')
      .populate('snippets');

    res.json(populatedCollection);
  } catch (error) {
    console.error('Add snippet to collection error:', error);
    res.status(500).json({ message: 'Server error' });
  }
});


router.delete('/:id/snippets/:snippetId', protect, async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(404).json({ message: 'Collection not found' });
    }
    if (!mongoose.Types.ObjectId.isValid(req.params.snippetId)) {
      return res.status(404).json({ message: 'Snippet not found' });
    }

    const collection = await Collection.findById(req.params.id);

    if (!collection) {
      return res.status(404).json({ message: 'Collection not found' });
    }

    
    if (collection.owner.toString() !== req.user._id.toString()) {
      return res.status(403).json({ message: 'Not authorized to modify this collection' });
    }

    collection.snippets = collection.snippets.filter(
      (id) => id.toString() !== req.params.snippetId
    );
    await Promise.all([
      collection.save(),
      Snippet.findByIdAndUpdate(req.params.snippetId, {
        $pull: { collections: collection._id },
      }),
    ]);

    const populatedCollection = await Collection.findById(collection._id)
      .populate('owner', 'username')
      .populate('snippets');

    res.json(populatedCollection);
  } catch (error) {
    console.error('Remove snippet from collection error:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

export default router;

