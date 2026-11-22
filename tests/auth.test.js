import { describe, it, expect, vi, beforeEach } from 'vitest';
import mongoose from 'mongoose';
import jwt from 'jsonwebtoken';
import app from '../server.js';
import User from '../models/User.js';
import Snippet from '../models/Snippet.js';
import { callApp, createMockQuery } from './testHelper.js';

describe('Auth & User Profile API (In-Memory Integration)', () => {
  const fakeUserId = new mongoose.Types.ObjectId();
  const getAuthHeader = () => ({
    authorization: `Bearer ${jwt.sign({ id: fakeUserId.toString() }, process.env.JWT_SECRET || 'test-secret-key-1234567890')}`,
  });

  const mockUserInstance = {
    _id: fakeUserId,
    username: 'testdeveloper',
    email: 'dev@example.com',
    password: 'hashedPassword123',
    bio: 'Software engineer',
    website: 'https://example.com',
    avatar: '',
    githubUrl: '',
    comparePassword: vi.fn().mockImplementation(async (pwd) => pwd === 'CorrectPassword123!'),
    save: vi.fn().mockResolvedValue(true),
    toObject: vi.fn().mockReturnValue({
      _id: fakeUserId,
      username: 'testdeveloper',
      email: 'dev@example.com',
      bio: 'Software engineer',
      website: 'https://example.com',
      avatar: '',
    }),
  };

  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('registers a new user successfully', async () => {
    vi.spyOn(User, 'findOne').mockReturnValue(createMockQuery(null));
    vi.spyOn(User, 'create').mockResolvedValue(mockUserInstance);

    const res = await callApp(app, {
      method: 'POST',
      url: '/api/auth/register',
      body: {
        username: 'testdeveloper',
        email: 'dev@example.com',
        password: 'Password123!',
      },
    });

    expect(res.status).toBe(201);
    expect(res.body).toHaveProperty('token');
    expect(res.body).toHaveProperty('username', 'testdeveloper');
    expect(res.body).toHaveProperty('email', 'dev@example.com');
  });

  it('rejects duplicate email or username on registration', async () => {
    vi.spyOn(User, 'findOne').mockReturnValue(createMockQuery(mockUserInstance));

    const res = await callApp(app, {
      method: 'POST',
      url: '/api/auth/register',
      body: {
        username: 'testdeveloper',
        email: 'dev@example.com',
        password: 'Password123!',
      },
    });

    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/already in use|already exists/i);
  });

  it('rejects registration with invalid or short password', async () => {
    const res = await callApp(app, {
      method: 'POST',
      url: '/api/auth/register',
      body: {
        username: 'testdeveloper',
        email: 'dev@example.com',
        password: '123',
      },
    });

    expect(res.status).toBe(400);
  });

  it('logs in an existing user with valid credentials', async () => {
    const userToLogin = {
      ...mockUserInstance,
      comparePassword: vi.fn().mockResolvedValue(true),
    };
    vi.spyOn(User, 'findOne').mockReturnValue(createMockQuery(userToLogin));

    const res = await callApp(app, {
      method: 'POST',
      url: '/api/auth/login',
      body: {
        email: 'dev@example.com',
        password: 'CorrectPassword123!',
      },
    });

    expect(res.status).toBe(200);
    expect(res.body).toHaveProperty('token');
    expect(res.body).toHaveProperty('username', 'testdeveloper');
  });

  it('rejects login with wrong password', async () => {
    const userToLogin = {
      ...mockUserInstance,
      comparePassword: vi.fn().mockResolvedValue(false),
    };
    vi.spyOn(User, 'findOne').mockReturnValue(createMockQuery(userToLogin));

    const res = await callApp(app, {
      method: 'POST',
      url: '/api/auth/login',
      body: {
        email: 'dev@example.com',
        password: 'WrongPassword!',
      },
    });

    expect(res.status).toBe(401);
    expect(res.body.message).toMatch(/invalid credentials/i);
  });

  it('returns profile and aggregated stats on GET /api/auth/me', async () => {
    vi.spyOn(User, 'findById').mockReturnValue(createMockQuery(mockUserInstance));
    vi.spyOn(Snippet, 'countDocuments').mockResolvedValue(5);
    vi.spyOn(Snippet, 'aggregate')
      .mockResolvedValueOnce([{ _id: null, totalViews: 42, totalLikes: 10 }])
      .mockResolvedValueOnce([{ _id: 'javascript', count: 3 }, { _id: 'python', count: 2 }]);

    const res = await callApp(app, {
      method: 'GET',
      url: '/api/auth/me',
      headers: getAuthHeader(),
    });

    expect(res.status).toBe(200);
    expect(res.body).toHaveProperty('stats');
    expect(res.body.stats.snippetCount).toBe(5);
    expect(res.body.stats.totalViews).toBe(42);
    expect(res.body.stats.totalLikes).toBe(10);
    expect(res.body.stats.languageDistribution).toEqual({
      javascript: 3,
      python: 2,
    });
  });

  it('updates profile info on PUT /api/auth/profile', async () => {
    const userToSave = {
      ...mockUserInstance,
      bio: 'Software engineer',
      save: vi.fn().mockImplementation(async function () {
        return this;
      }),
    };
    vi.spyOn(User, 'findById').mockReturnValue(createMockQuery(userToSave));

    const res = await callApp(app, {
      method: 'PUT',
      url: '/api/auth/profile',
      headers: getAuthHeader(),
      body: {
        bio: 'Updated bio for developer',
        website: 'https://newsite.dev',
      },
    });

    expect(res.status).toBe(200);
    expect(res.body.bio).toBe('Updated bio for developer');
  });

  it('clears refresh token cookie on POST /api/auth/logout', async () => {
    vi.spyOn(User, 'findById').mockReturnValue(createMockQuery(mockUserInstance));

    const res = await callApp(app, {
      method: 'POST',
      url: '/api/auth/logout',
      headers: getAuthHeader(),
    });

    expect(res.status).toBe(200);
    expect(res.body.message).toMatch(/logged out/i);
    expect(res.headers['set-cookie']).toBeDefined();
  });
});
