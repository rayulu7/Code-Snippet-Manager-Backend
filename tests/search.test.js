import { describe, it, expect, vi, beforeEach } from 'vitest';
import mongoose from 'mongoose';
import app from '../server.js';
import Snippet from '../models/Snippet.js';
import Collection from '../models/Collection.js';
import SearchLog from '../models/SearchLog.js';
import { callApp, createMockQuery } from './testHelper.js';

describe('Search & Discovery Engine', () => {
  const fakeSnippetId = new mongoose.Types.ObjectId();

  const mockSnippet = {
    _id: fakeSnippetId,
    title: 'Binary Search Tree Implementation',
    description: 'Data structure for efficient search',
    code: 'class BST {}',
    language: 'javascript',
    tags: ['algorithms', 'bst', 'datastructures'],
    isPublic: true,
    views: 120,
    likeCount: 15,
  };

  beforeEach(() => {
    vi.restoreAllMocks();
    vi.spyOn(SearchLog, 'create').mockResolvedValue(true);
  });

  it('performs full-text search with query string >= 3 chars', async () => {
    vi.spyOn(Snippet, 'find').mockReturnValue(createMockQuery([mockSnippet]));
    vi.spyOn(Snippet, 'countDocuments').mockReturnValue(createMockQuery(1));
    vi.spyOn(SearchLog, 'create').mockResolvedValue(true);

    const res = await callApp(app, {
      method: 'GET',
      url: '/api/search?q=Binary&sort=relevance',
    });

    expect(res.status).toBe(200);
    expect(res.body).toHaveProperty('results');
    expect(res.body.results.length).toBe(1);
    expect(res.body.results[0].title).toBe('Binary Search Tree Implementation');
    expect(res.body).toHaveProperty('total', 1);
  });

  it('handles short search query (< 3 chars) using safe regex fallback', async () => {
    vi.spyOn(Snippet, 'find').mockReturnValue(createMockQuery([mockSnippet]));
    vi.spyOn(Snippet, 'countDocuments').mockReturnValue(createMockQuery(1));

    const res = await callApp(app, {
      method: 'GET',
      url: '/api/search?q=js',
    });

    expect(res.status).toBe(200);
    expect(res.body).toHaveProperty('results');
  });

  it('rejects invalid dateFrom or dateTo format to prevent CastError', async () => {
    const res = await callApp(app, {
      method: 'GET',
      url: '/api/search?dateFrom=not-a-valid-date',
    });

    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/invalid dateFrom format/i);
  });

  it('searches collections when type=collections', async () => {
    const mockCollection = {
      _id: new mongoose.Types.ObjectId(),
      name: 'Algorithm Mastery',
      description: 'Exam prep collection',
      isPublic: true,
      snippets: [fakeSnippetId],
    };
    vi.spyOn(Collection, 'find').mockReturnValue(createMockQuery([mockCollection]));
    vi.spyOn(Collection, 'countDocuments').mockReturnValue(createMockQuery(1));

    const res = await callApp(app, {
      method: 'GET',
      url: '/api/search?type=collections&q=Algorithm',
    });

    expect(res.status).toBe(200);
    expect(res.body).toHaveProperty('results');
    expect(res.body.results[0].name).toBe('Algorithm Mastery');
  });

  it('aggregates popular tags with in-memory caching', async () => {
    const mockTags = [
      { _id: 'javascript', count: 10 },
      { _id: 'python', count: 8 },
      { _id: 'algorithms', count: 6 },
    ];
    vi.spyOn(Snippet, 'aggregate').mockResolvedValue(mockTags);

    const res = await callApp(app, {
      method: 'GET',
      url: '/api/snippets/tags',
    });

    expect(res.status).toBe(200);
    expect(Array.isArray(res.body)).toBe(true);
    expect(res.body.length).toBe(3);
    expect(res.body[0]).toHaveProperty('tag', 'javascript');
  });
});
