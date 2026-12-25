import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { randomBytes, createHash } from 'node:crypto';
import { chmod, rm } from 'node:fs/promises';

// Actual local Unix-socket HTTP/IPP transport; synthetic scheduler and document.
// No connection to a system CUPS daemon and no physical queue/printer operation.
export async function ownedCupsServer(profile, run) {
  const directory = '/tmp/bridge-cups-owned-' + randomBytes(6).toString('hex');
  const { mkdir } = await import('node:fs/promises');
  await mkdir(directory, { mode: 0o700 });
  const socket = directory + '/cups.sock';
  const sockets = new Set();
  const seen = {
    creates: 0,
    queries: 0,
    cancels: 0,
    documents: 0,
    bytes: 0,
    payloadSha256: '',
    requests: 0,
  };
  const jobs = new Map();
  let failure;
  const expected = Buffer.from(
    Array.from({ length: 65536 }, (_, i) => (i * 31 + 17) & 255),
  );
  const digest = createHash('sha256').update(expected).digest('hex');
  expected.fill(0);
  function field(tag, name, value) {
    const n = Buffer.from(name),
      v = Buffer.isBuffer(value) ? value : Buffer.from(value),
      h = Buffer.alloc(3),
      length = Buffer.alloc(2);
    h[0] = tag;
    h.writeUInt16BE(n.length, 1);
    length.writeUInt16BE(v.length);
    return Buffer.concat([h, n, length, v]);
  }
  function integer(value) {
    const b = Buffer.alloc(4);
    b.writeInt32BE(value);
    return b;
  }
  function response(id, status = 0, identity = false, job) {
    const h = Buffer.alloc(8);
    h[0] = 2;
    h.writeUInt16BE(status, 2);
    h.writeUInt32BE(id, 4);
    const attrs = [
      h,
      Buffer.from([1]),
      field(0x47, 'attributes-charset', 'utf-8'),
      field(0x48, 'attributes-natural-language', 'en'),
    ];
    if (!status && job) {
      attrs.push(Buffer.from([2]), field(0x21, 'job-id', integer(job.id)));
      if (identity) {
        const foreign = profile === 'foreign-identity' && job.queries > 1;
        attrs.push(
          field(0x23, 'job-state', integer(job.state)),
          field(0x42, 'job-name', job.name),
          field(
            0x45,
            'job-printer-uri',
            profile === 'moved-printer' && job.queries > 1
              ? 'ipp://localhost/printers/Foreign'
              : 'ipp://localhost/printers/BridgeOwned',
          ),
          field(
            0x45,
            'job-uuid',
            foreign
              ? 'urn:uuid:ffffffff-ffff-ffff-ffff-ffffffffffff'
              : job.uuid,
          ),
        );
      }
    }
    attrs.push(Buffer.from([3]));
    return Buffer.concat(attrs);
  }
  function decode(body) {
    if (body.length < 9) return;
    assert(body[0] === 2 && body[1] === 0);
    const op = body.readUInt16BE(2),
      id = body.readUInt32BE(4),
      fields = new Map();
    let offset = 8,
      count = 0,
      previous = '';
    while (offset < body.length) {
      const tag = body[offset++];
      if (tag === 3) return { op, id, fields, bytes: offset };
      if (tag < 16) {
        previous = '';
        continue;
      }
      assert(++count <= 32);
      if (offset + 2 > body.length) return;
      const n = body.readUInt16BE(offset);
      offset += 2;
      assert(n <= 255);
      if (offset + n + 2 > body.length) return;
      const name = n
        ? body.subarray(offset, offset + n).toString('utf8')
        : previous;
      offset += n;
      assert(name);
      previous = name;
      const length = body.readUInt16BE(offset);
      offset += 2;
      assert(length <= 1024);
      if (offset + length > body.length) return;
      if (tag === 0x21) assert.equal(length, 4);
      if (!fields.has(name))
        fields.set(
          name,
          tag === 0x21
            ? body.readInt32BE(offset)
            : body.subarray(offset, offset + length).toString('utf8'),
        );
      offset += length;
    }
  }
  function send(reply, item, status = 0, identity = false) {
    let body = response(
      profile === 'wrong-id' && item.op === 5 ? item.id + 1 : item.id,
      status,
      identity,
      item.job,
    );
    if (profile === 'ipp-duplicate-job' && item.op === 5)
      body = Buffer.concat([
        body.subarray(0, -1),
        field(0x21, 'job-id', integer(41)),
        Buffer.from([3]),
      ]);
    const headers = {
      'content-type':
        profile === 'wrong-mime'
          ? 'application/octet-stream'
          : 'application/ipp',
    };
    if (profile === 'content-length') headers['content-length'] = body.length;
    reply.writeHead(200, headers);
    reply.end(body);
  }
  function handle(request, reply) {
    try {
      assert.equal(request.method, 'POST');
      assert.equal(request.url, '/printers/BridgeOwned');
      assert(++seen.requests <= 128);
      assert.equal(request.headers['content-type'], 'application/ipp');
      assert.equal(request.headers.authorization, undefined);
      let prefix = Buffer.alloc(0),
        item,
        total = 0;
      const hash = createHash('sha256');
      request.on('error', () => {});
      request.on('data', (block) => {
        try {
          total += block.length;
          assert(
            total <= (profile === 'backpressure' ? 1048576 : 65536) + 4096,
          );
          if (!item) {
            const joined = Buffer.concat([prefix, block]);
            prefix.fill(0);
            item = decode(joined);
            if (!item) {
              assert(joined.length <= 4096);
              prefix = joined;
              return;
            }
            assert(item.bytes <= 4096);
            assert.equal(
              new URL(item.fields.get('printer-uri')).pathname,
              '/printers/BridgeOwned',
            );
            assert.equal(
              item.fields.get('requesting-user-name'),
              'bridge-owned-probe',
            );
            if (item.op !== 5) {
              item.job = jobs.get(item.fields.get('job-id'));
              assert(item.job);
            }
            if (item.op === 6)
              assert.equal(
                item.fields.get('document-format'),
                'application/vnd.cups-raw',
              );
            if (item.op === 6) {
              seen.documents++;
              hash.update(joined.subarray(item.bytes));
              seen.bytes += joined.length - item.bytes;
            } else assert.equal(joined.length, item.bytes);
            prefix = joined.subarray(0, item.bytes);
            if (profile === 'backpressure' && item.op === 6) request.pause();
          } else {
            assert.equal(item.op, 6);
            hash.update(block);
            seen.bytes += block.length;
          }
        } catch (error) {
          failure ??= error;
          request.destroy();
        }
      });
      request.on('aborted', () => prefix.fill(0));
      request.on('end', () => {
        try {
          assert(item);
          let job = item.job;
          if (item.op === 5) {
            seen.creates++;
            if (profile === 'create-rejected') return send(reply, item, 0x0403);
            const name = item.fields.get('job-name');
            assert.match(name, /^freerdp-bridge-[a-f0-9]{32}$/);
            const id = 40 + seen.creates;
            job = {
              name,
              state: 4,
              id,
              queries: 0,
              uuid:
                'urn:uuid:01234567-89ab-cdef-0123-' +
                String(id).padStart(12, '0'),
            };
            item.job = job;
            jobs.set(id, job);
            if (profile === 'http-conflicting') {
              reply.writeHead(200, {
                'content-type': 'application/ipp',
                'content-length': 100,
                'transfer-encoding': 'chunked',
              });
              reply.end(response(item.id, 0, false, job));
              return;
            }
            if (profile === 'http-chunk-overflow') {
              reply.socket.end(
                'HTTP/1.1 200 OK\r\nContent-Type: application/ipp\r\nTransfer-Encoding: chunked\r\n\r\n4001\r\n',
              );
              return;
            }
            if (profile === 'create-drop') return reply.destroy();
            if (profile === 'deadline' || profile === 'interrupt') return;
            if (profile === 'oversize') {
              reply.writeHead(200, {
                'content-type': 'application/ipp',
                'content-length': 16385,
              });
              reply.flushHeaders();
              return;
            }
            return send(reply, item);
          }
          if (item.op === 9) {
            seen.queries++;
            assert(job);
            job.queries++;
            if (profile === 'shutdown-deadline' && job.queries > 1) return;
            if (profile === 'missing' && job.queries > 1) {
              jobs.delete(job.id);
              return send(reply, item, 0x0406);
            }
            return send(reply, item, 0, true);
          }
          if (item.op === 8) {
            seen.cancels++;
            assert(job);
            if (profile !== 'cancel-ack-only') job.state = 7;
            return send(reply, item);
          }
          assert.equal(item.op, 6);
          assert(job);
          seen.payloadSha256 = hash.digest('hex');
          assert.equal(seen.bytes, 65536);
          assert.equal(seen.payloadSha256, digest);
          if (profile === 'finish-drop') return reply.destroy();
          if (profile === 'finish-rejected') return send(reply, item, 0x0404);
          job.state = 9;
          send(reply, item);
        } catch (error) {
          failure ??= error;
          reply.destroy();
        } finally {
          prefix.fill(0);
        }
      });
    } catch (error) {
      failure ??= error;
      request.destroy();
    }
  }
  const server = createServer(handle);
  server.on('checkContinue', (request, reply) => {
    if (profile !== 'no-continue') reply.writeContinue();
    handle(request, reply);
  });
  server.on('connection', (connection) => {
    sockets.add(connection);
    connection.on('close', () => sockets.delete(connection));
  });
  server.on('clientError', (_error, connection) => connection.destroy());
  server.maxConnections = 20;
  server.maxHeadersCount = 32;
  server.requestTimeout = 3000;
  server.headersTimeout = 3000;
  await new Promise((done, reject) => {
    server.once('error', reject);
    server.listen(socket, done);
  });
  await chmod(socket, 0o600);
  try {
    await run({ socket, seen });
    if (failure) throw failure;
  } finally {
    for (const connection of sockets) connection.destroy();
    await new Promise((done) => server.close(done));
    await rm(directory, { recursive: true, force: true });
  }
}
