import http from 'http';
import { Socket } from 'net';
import { vi } from 'vitest';

export function createMockQuery(result) {
  const promise = Promise.resolve(result);
  promise.select = vi.fn().mockReturnValue(promise);
  promise.populate = vi.fn().mockReturnValue(promise);
  promise.sort = vi.fn().mockReturnValue(promise);
  promise.skip = vi.fn().mockReturnValue(promise);
  promise.limit = vi.fn().mockReturnValue(promise);
  promise.distinct = vi.fn().mockReturnValue(Promise.resolve(Array.isArray(result) ? result : []));
  promise.lean = vi.fn().mockReturnValue(promise);
  promise.exec = vi.fn().mockReturnValue(Promise.resolve(result));
  return promise;
}

export function callApp(app, { method = 'GET', url = '/', body = {}, headers = {}, cookies = {} } = {}) {
  return new Promise((resolve) => {
    const socket = new Socket();
    const req = new http.IncomingMessage(socket);
    req.method = method.toUpperCase();
    req.url = url;
    req.headers = {
      'content-type': 'application/json',
      ...headers,
    };
    req.body = body;
    req.cookies = cookies;
    req.ip = '127.0.0.1';

    const res = new http.ServerResponse(req);
    let rawData = '';

    res.write = function (chunk) {
      if (chunk) {
        rawData += Buffer.isBuffer(chunk) ? chunk.toString() : chunk;
      }
      return true;
    };

    res.end = function (chunk) {
      if (chunk) {
        rawData += Buffer.isBuffer(chunk) ? chunk.toString() : chunk;
      }

      let parsedBody = rawData;
      try {
        parsedBody = JSON.parse(rawData);
      } catch {
        // Keep string if not JSON
      }

      resolve({
        status: res.statusCode,
        body: parsedBody,
        text: rawData,
        headers: res.getHeaders(),
      });
    };

    app(req, res);
  });
}
