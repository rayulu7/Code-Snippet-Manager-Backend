import { describe, it, expect, vi, beforeEach } from 'vitest';
import mongoose from 'mongoose';
import jwt from 'jsonwebtoken';
import app from '../server.js';
import Snippet from '../models/Snippet.js';
import User from '../models/User.js';
import SnippetVersion from '../models/SnippetVersion.js';
import Favorite from '../models/Favorite.js';
import Collection from '../models/Collection.js';
import { callApp, createMockQuery } from './testHelper.js';

describe('Snippet Core CRUD & Developer Endpoints', () => {
  const fakeUserId = new mongoose.Types.ObjectId();
  const fakeSnippetId = new mongoose.Types.ObjectId();
  const getAuthHeader = () => ({
    authorization: `Bearer ${jwt.sign({ id: fakeUserId.toString() }, process.env.JWT_SECRET || 'test-secret-key-1234567890')}`,
  });

  const mockUserInstance = {
    _id: fakeUserId,
    username: 'snippetauthor',
    email: 'author@example.com',
  };

  const mockSnippetInstance = {
    _id: fakeSnippetId,
    title: 'Debounce in JavaScript',
    description: 'Utility for debouncing inputs',
    code: 'function debounce(fn, ms) { return (...args) => {}; }',
    language: 'javascript',
    tags: ['javascript', 'utility'],
    isPublic: true,
    author: fakeUserId,
    views: 10,
    likes: [],
    likeCount: 0,
    forkCount: 0,
    collections: [],
    save: vi.fn().mockResolvedValue(true),
    toObject: vi.fn().mockImplementation(function () {
      return { ...this };
    }),
  };

  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('creates a new snippet successfully', async () => {
    vi.spyOn(User, 'findById').mockReturnValue(createMockQuery(mockUserInstance));
    vi.spyOn(Snippet, 'create').mockResolvedValue(mockSnippetInstance);
    vi.spyOn(Snippet, 'findById').mockReturnValue(createMockQuery({
      ...mockSnippetInstance,
      author: { _id: fakeUserId, username: 'snippetauthor' },
    }));

    const res = await callApp(app, {
      method: 'POST',
      url: '/api/snippets',
      headers: getAuthHeader(),
      body: {
        title: 'Debounce in JavaScript',
        description: 'Utility for debouncing inputs',
        code: 'function debounce(fn, ms) { return (...args) => {}; }',
        language: 'javascript',
        tags: ['javascript', 'utility'],
        isPublic: true,
      },
    });

    expect(res.status).toBe(201);
    expect(res.body).toHaveProperty('title', 'Debounce in JavaScript');
  });

  it('rejects snippet creation when title or code is missing', async () => {
    vi.spyOn(User, 'findById').mockReturnValue(createMockQuery(mockUserInstance));

    const res = await callApp(app, {
      method: 'POST',
      url: '/api/snippets',
      headers: getAuthHeader(),
      body: {
        language: 'javascript',
      },
    });

    expect(res.status).toBe(400);
    expect(res.body).toHaveProperty('errors');
  });

  it('retrieves paginated snippet listings without unbounded likes array', async () => {
    vi.spyOn(Snippet, 'find').mockReturnValue(createMockQuery([mockSnippetInstance]));
    vi.spyOn(Snippet, 'countDocuments').mockReturnValue(createMockQuery(1));

    const res = await callApp(app, {
      method: 'GET',
      url: '/api/snippets?page=1&limit=10',
    });

    expect(res.status).toBe(200);
    expect(res.body).toHaveProperty('snippets');
    expect(Array.isArray(res.body.snippets)).toBe(true);
    expect(res.body.snippets.length).toBe(1);
    expect(res.body.snippets[0]).not.toHaveProperty('likes');
    expect(res.body.snippets[0]).toHaveProperty('isLiked', false);
    expect(res.body).toHaveProperty('total', 1);
  });

  it('returns raw snippet code as text/plain for CLI and cURL', async () => {
    vi.spyOn(Snippet, 'findById').mockResolvedValue(mockSnippetInstance);

    const res = await callApp(app, {
      method: 'GET',
      url: `/api/snippets/${fakeSnippetId}/raw`,
    });

    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toMatch(/text\/plain/);
    expect(res.text).toBe(mockSnippetInstance.code);
  });

  it('blocks raw snippet access to unauthenticated user when snippet is private', async () => {
    const privateSnippet = {
      ...mockSnippetInstance,
      isPublic: false,
      author: new mongoose.Types.ObjectId(),
    };
    vi.spyOn(Snippet, 'findById').mockResolvedValue(privateSnippet);

    const res = await callApp(app, {
      method: 'GET',
      url: `/api/snippets/${fakeSnippetId}/raw`,
    });

    expect(res.status).toBe(403);
    expect(res.body.message).toMatch(/access denied/i);
  });

  it('returns 404 for invalid or non-existent snippet ID', async () => {
    const res = await callApp(app, {
      method: 'GET',
      url: '/api/snippets/invalid-object-id/raw',
    });

    expect(res.status).toBe(404);
  });

  it('allows owner to update snippet details', async () => {
    vi.spyOn(User, 'findById').mockReturnValue(createMockQuery(mockUserInstance));
    vi.spyOn(Snippet, 'findById').mockReturnValue(createMockQuery(mockSnippetInstance));
    vi.spyOn(SnippetVersion, 'findOne').mockReturnValue(createMockQuery(null));
    vi.spyOn(SnippetVersion, 'create').mockResolvedValue(true);
    const updatedSnippet = { ...mockSnippetInstance, title: 'Updated Title' };
    vi.spyOn(Snippet, 'findByIdAndUpdate').mockReturnValue(createMockQuery(updatedSnippet));

    const res = await callApp(app, {
      method: 'PUT',
      url: `/api/snippets/${fakeSnippetId}`,
      headers: getAuthHeader(),
      body: {
        title: 'Updated Title',
        language: 'javascript',
        code: 'function test() {}',
      },
    });

    expect(res.status).toBe(200);
    expect(res.body.title).toBe('Updated Title');
  });

  it('allows owner to delete snippet and cascades cleanup', async () => {
    vi.spyOn(User, 'findById').mockReturnValue(createMockQuery(mockUserInstance));
    vi.spyOn(Snippet, 'findById').mockReturnValue(createMockQuery(mockSnippetInstance));
    vi.spyOn(Snippet, 'findByIdAndDelete').mockResolvedValue(true);
    vi.spyOn(SnippetVersion, 'deleteMany').mockResolvedValue(true);
    vi.spyOn(Favorite, 'deleteMany').mockResolvedValue(true);
    vi.spyOn(Collection, 'updateMany').mockResolvedValue(true);
    vi.spyOn(User, 'updateMany').mockResolvedValue(true);

    const res = await callApp(app, {
      method: 'DELETE',
      url: `/api/snippets/${fakeSnippetId}`,
      headers: getAuthHeader(),
    });

    expect(res.status).toBe(200);
    expect(res.body.message).toMatch(/deleted successfully/i);
  });

  it('toggles like and increments like count', async () => {
    vi.spyOn(User, 'findById').mockReturnValue(createMockQuery(mockUserInstance));
    vi.spyOn(Snippet, 'findById').mockReturnValue(createMockQuery(mockSnippetInstance));
    vi.spyOn(Snippet, 'findByIdAndUpdate').mockReturnValue(createMockQuery({
      ...mockSnippetInstance,
      likeCount: 1,
    }));
    vi.spyOn(User, 'findByIdAndUpdate').mockReturnValue(createMockQuery(mockUserInstance));

    const res = await callApp(app, {
      method: 'POST',
      url: `/api/snippets/${fakeSnippetId}/like`,
      headers: getAuthHeader(),
    });

    expect(res.status).toBe(200);
    expect(res.body).toHaveProperty('isLiked', true);
    expect(res.body).toHaveProperty('likeCount', 1);
  });

  it('returns accurate fork count on GET /:id/forks', async () => {
    vi.spyOn(Snippet, 'findById').mockReturnValue(createMockQuery(mockSnippetInstance));
    vi.spyOn(Snippet, 'find').mockReturnValue(createMockQuery([
      { author: { username: 'forker1' }, createdAt: new Date() },
      { author: { username: 'forker2' }, createdAt: new Date() },
    ]));
    vi.spyOn(Snippet, 'countDocuments').mockResolvedValue(2);

    const res = await callApp(app, {
      method: 'GET',
      url: `/api/snippets/${fakeSnippetId}/forks`,
    });

    expect(res.status).toBe(200);
    expect(res.body).toHaveProperty('total', 2);
    expect(res.body.forks.length).toBe(2);
  });
});
