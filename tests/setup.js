import { beforeAll, afterAll, beforeEach, vi } from 'vitest';
import mongoose from 'mongoose';

beforeAll(() => {
  process.env.NODE_ENV = 'test';
  process.env.JWT_SECRET = 'test-secret-key-1234567890';
  process.env.JWT_REFRESH_SECRET = 'test-refresh-secret-0987654321';

  // Prevent Mongoose from buffering queries when not connected
  mongoose.set('bufferCommands', false);
  mongoose.set('bufferTimeoutMS', 100);

  // Mock mongoose connect so it never attempts to connect to network sockets
  vi.spyOn(mongoose, 'connect').mockResolvedValue(mongoose);
});

afterAll(() => {
  vi.restoreAllMocks();
});

beforeEach(() => {
  vi.clearAllMocks();
});
