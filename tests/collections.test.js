import { describe, it, expect, vi, beforeEach } from 'vitest';
import mongoose from 'mongoose';
import jwt from 'jsonwebtoken';
import app from '../server.js';
import Collection from '../models/Collection.js';
import Snippet from '../models/Snippet.js';
import User from '../models/User.js';
import { callApp, createMockQuery } from './testHelper.js';

describe('Collections System & Privacy Guards', () => {
  const fakeUserId = new mongoose.Types.ObjectId();
  const fakeCollectionId = new mongoose.Types.ObjectId();
  const fakeSnippetId = new mongoose.Types.ObjectId();

  const getAuthHeader = () => ({
    authorization: `Bearer ${jwt.sign({ id: fakeUserId.toString() }, process.env.JWT_SECRET || 'test-secret-key-1234567890')}`,
  });

  const mockUserInstance = {
    _id: fakeUserId,
    username: 'collectionowner',
    email: 'owner@example.com',
  };

  const mockCollectionInstance = {
    _id: fakeCollectionId,
    name: 'CS Algorithm Study Pack',
    description: 'Essential algorithms for exams',
    owner: fakeUserId,
    snippets: [fakeSnippetId],
    isPublic: false,
    save: vi.fn().mockResolvedValue(true),
  };

  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('creates a new collection successfully', async () => {
    vi.spyOn(User, 'findById').mockReturnValue(createMockQuery(mockUserInstance));
    vi.spyOn(Collection, 'create').mockResolvedValue(mockCollectionInstance);
    vi.spyOn(Collection, 'findById').mockReturnValue(createMockQuery({
      ...mockCollectionInstance,
      owner: { _id: fakeUserId, username: 'collectionowner' },
    }));

    const res = await callApp(app, {
      method: 'POST',
      url: '/api/collections',
      headers: getAuthHeader(),
      body: {
        name: 'CS Algorithm Study Pack',
        description: 'Essential algorithms for exams',
        isPublic: false,
      },
    });

    expect(res.status).toBe(201);
    expect(res.body).toHaveProperty('name', 'CS Algorithm Study Pack');
  });

  it('rejects collection creation with empty name', async () => {
    vi.spyOn(User, 'findById').mockReturnValue(createMockQuery(mockUserInstance));

    const res = await callApp(app, {
      method: 'POST',
      url: '/api/collections',
      headers: getAuthHeader(),
      body: {
        name: '',
      },
    });

    expect(res.status).toBe(400);
    expect(res.body).toHaveProperty('errors');
  });

  it('returns 404 for invalid ObjectId instead of crashing with 500 CastError', async () => {
    const res = await callApp(app, {
      method: 'GET',
      url: '/api/collections/not-a-valid-object-id',
    });

    expect(res.status).toBe(404);
    expect(res.body.message).toMatch(/not found/i);
  });

  it('prevents making collection public if it contains private snippets (Privacy Guard)', async () => {
    vi.spyOn(User, 'findById').mockReturnValue(createMockQuery(mockUserInstance));
    vi.spyOn(Collection, 'findById').mockReturnValue(createMockQuery(mockCollectionInstance));
    // Simulate that there is 1 private snippet inside this collection
    vi.spyOn(Snippet, 'countDocuments').mockResolvedValue(1);

    const res = await callApp(app, {
      method: 'PUT',
      url: `/api/collections/${fakeCollectionId}`,
      headers: getAuthHeader(),
      body: {
        isPublic: true,
      },
    });

    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/contains private snippets/i);
  });

  it('updates collection details with whitelisted fields', async () => {
    vi.spyOn(User, 'findById').mockReturnValue(createMockQuery(mockUserInstance));
    vi.spyOn(Collection, 'findById').mockReturnValue(createMockQuery(mockCollectionInstance));
    const updated = { ...mockCollectionInstance, name: 'Renamed Collection' };
    vi.spyOn(Collection, 'findByIdAndUpdate').mockReturnValue(createMockQuery(updated));

    const res = await callApp(app, {
      method: 'PUT',
      url: `/api/collections/${fakeCollectionId}`,
      headers: getAuthHeader(),
      body: {
        name: 'Renamed Collection',
        description: 'Updated description',
      },
    });

    expect(res.status).toBe(200);
    expect(res.body.name).toBe('Renamed Collection');
  });

  it('deletes collection and pulls collection ID from snippet references', async () => {
    vi.spyOn(User, 'findById').mockReturnValue(createMockQuery(mockUserInstance));
    vi.spyOn(Collection, 'findById').mockReturnValue(createMockQuery(mockCollectionInstance));
    vi.spyOn(Collection, 'findByIdAndDelete').mockResolvedValue(true);
    vi.spyOn(Snippet, 'updateMany').mockResolvedValue(true);

    const res = await callApp(app, {
      method: 'DELETE',
      url: `/api/collections/${fakeCollectionId}`,
      headers: getAuthHeader(),
    });

    expect(res.status).toBe(200);
    expect(res.body.message).toMatch(/deleted successfully/i);
  });
});
