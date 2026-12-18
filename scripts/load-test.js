/**
 * P11 — TechFix Servis Kabineti: 600 Virtual Foydalanuvchilik Yuklama Testi (Load Test)
 * Zero-dependency Node.js HTTP benchmark (GitHub Actions & lokal muhitda ishlaydi)
 *
 * Har bir virtual foydalanuvchi 6 bosqichli real ssenariyni bajaradi:
 * 1. GET  /                   (Bosh sahifa HTML)
 * 2. GET  /api/health         (Server va baza holati)
 * 3. GET  /api/settings       (Malika A39 manzil & Telegram OAuth sozlamalari)
 * 4. POST /api/auth/register  (Yangi mijoz ro'yxatdan o'tishi — Salted SHA-256 + HMAC-SHA256)
 * 5. GET  /api/orders         (IDOR himoyalangan shaxsiy buyurtmalar ro'yxati)
 * 6. POST /api/orders/request (Onlayn ta'mirlash arizasini yuborish)
 */
'use strict';

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { performance } = require('node:perf_hooks');
const { createAppServer } = require('../backend/server');

function parseUsersArg() {
  const arg = process.argv.find((a) => a.startsWith('--users='));
  const envVal = Number(process.env.LOAD_USERS || 0);
  const cliVal = arg ? Number(arg.split('=')[1]) : 0;
  const n = cliVal || envVal || 600;
  return Number.isFinite(n) && n > 0 ? Math.min(n, 5000) : 600;
}

function percentile(sorted, p) {
  if (!sorted.length) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return sorted[idx];
}

function requestOnce(agent, port, { method, reqPath, headers = {}, body = null }) {
  return new Promise((resolve) => {
    const start = performance.now();
    const payload = body ? JSON.stringify(body) : null;
    const reqHeaders = { ...headers };
    if (payload) {
      reqHeaders['Content-Type'] = 'application/json';
      reqHeaders['Content-Length'] = Buffer.byteLength(payload);
    }

    const req = http.request(
      {
        hostname: '127.0.0.1',
        port,
        path: reqPath,
        method,
        headers: reqHeaders,
        agent
      },
      (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => {
          const ms = performance.now() - start;
          const text = Buffer.concat(chunks).toString('utf8');
          let json = null;
          try {
            json = JSON.parse(text);
          } catch {}
          resolve({
            ok: res.statusCode >= 200 && res.statusCode < 300,
            status: res.statusCode || 0,
            ms,
            json
          });
        });
      }
    );

    req.on('error', (err) => {
      resolve({
        ok: false,
        status: 0,
        ms: performance.now() - start,
        error: err.code || err.message
      });
    });

    if (payload) req.write(payload);
    req.end();
  });
}

async function runVirtualUser(userIndex, agent, port, statsByEndpoint) {
  const hi = Math.floor(userIndex / 250) + 1;
  const lo = (userIndex % 250) + 1;
  const ip = `10.11.${hi}.${lo}`;
  const baseHeaders = { 'X-Forwarded-For': ip };
  const results = [];

  const record = (label, res) => {
    results.push(res);
    if (!statsByEndpoint.has(label)) {
      statsByEndpoint.set(label, { count: 0, ok: 0, fail: 0, latencies: [] });
    }
    const bucket = statsByEndpoint.get(label);
    bucket.count += 1;
    if (res.ok) bucket.ok += 1;
    else bucket.fail += 1;
    bucket.latencies.push(res.ms);
  };

  // 1. Landing page HTML
  record('GET /', await requestOnce(agent, port, { method: 'GET', reqPath: '/', headers: baseHeaders }));

  // 2. Health check
  record(
    'GET /api/health',
    await requestOnce(agent, port, { method: 'GET', reqPath: '/api/health', headers: baseHeaders })
  );

  // 3. Site settings
  record(
    'GET /api/settings',
    await requestOnce(agent, port, { method: 'GET', reqPath: '/api/settings', headers: baseHeaders })
  );

  // 4. Customer registration (Salted SHA-256 + HMAC-SHA256)
  const regRes = await requestOnce(agent, port, {
    method: 'POST',
    reqPath: '/api/auth/register',
    headers: baseHeaders,
    body: {
      fullName: `Yuklama Mijoz #${userIndex}`,
      phone: `+998 90 ${String(100 + (userIndex % 899))} ${String(10 + (userIndex % 89))} ${String(10 + ((userIndex * 3) % 89))}`,
      login: `load_u_${userIndex}`,
      password: `LoadPass#${userIndex}`
    }
  });
  record('POST /api/auth/register', regRes);

  const token = regRes.json && regRes.json.token ? regRes.json.token : '';
  const authHeaders = token ? { ...baseHeaders, Authorization: `Bearer ${token}` } : baseHeaders;

  // 5. Authenticated IDOR orders fetch
  record(
    'GET /api/orders',
    await requestOnce(agent, port, { method: 'GET', reqPath: '/api/orders', headers: authHeaders })
  );

  // 6. Online repair request submission
  record(
    'POST /api/orders/request',
    await requestOnce(agent, port, {
      method: 'POST',
      reqPath: '/api/orders/request',
      headers: authHeaders,
      body: {
        deviceType: userIndex % 3 === 0 ? 'Noutbuk' : 'Smartfon',
        deviceModel: userIndex % 3 === 0 ? 'MacBook Air M2' : 'iPhone 15 Pro',
        complaint: 'Ekran almashtirish (yuklama testi)'
      }
    })
  );

  return results;
}

async function main() {
  const users = parseUsersArg();
  const server = createAppServer({ inMemory: true });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', 1024, resolve));
  const { port } = server.address();
  const agent = new http.Agent({ keepAlive: true, maxSockets: Math.min(users, 128) });
  const statsByEndpoint = new Map();

  console.log(`[LOAD TEST] TechFix P11 — ${users} ta bir vaqtdagi (concurrent) foydalanuvchi bilan yuklama testi boshlandi...`);
  const wallStart = performance.now();

  try {
    const tasks = [];
    for (let i = 1; i <= users; i += 1) {
      tasks.push(runVirtualUser(i, agent, port, statsByEndpoint));
    }
    const perUserResults = await Promise.all(tasks);
    const totalMs = performance.now() - wallStart;

    const allRes = perUserResults.flat();
    const totalRequests = allRes.length;
    const okCount = allRes.filter((r) => r.ok).length;
    const failCount = totalRequests - okCount;
    const errorRate = totalRequests ? (failCount / totalRequests) * 100 : 0;
    const latencies = allRes.map((r) => r.ms).sort((a, b) => a - b);
    const sumMs = latencies.reduce((a, b) => a + b, 0);
    const rps = totalRequests / (totalMs / 1000);

    const summary = {
      project: 'P11 TechFix Servis Kabineti',
      concurrentUsers: users,
      requestsPerUser: 6,
      totalRequests,
      succeeded: okCount,
      failed: failCount,
      errorRatePct: Number(errorRate.toFixed(2)),
      totalDurationSec: Number((totalMs / 1000).toFixed(2)),
      throughputRps: Number(rps.toFixed(1)),
      latencyMs: {
        min: Number((latencies[0] || 0).toFixed(1)),
        avg: Number((sumMs / (latencies.length || 1)).toFixed(1)),
        p50: Number(percentile(latencies, 50).toFixed(1)),
        p95: Number(percentile(latencies, 95).toFixed(1)),
        p99: Number(percentile(latencies, 99).toFixed(1)),
        max: Number((latencies[latencies.length - 1] || 0).toFixed(1))
      },
      endpoints: {},
      timestamp: new Date().toISOString()
    };

    for (const [ep, b] of statsByEndpoint.entries()) {
      const sorted = b.latencies.slice().sort((a, b2) => a - b2);
      const avg = sorted.reduce((acc, v) => acc + v, 0) / (sorted.length || 1);
      summary.endpoints[ep] = {
        total: b.count,
        ok: b.ok,
        fail: b.fail,
        avgMs: Number(avg.toFixed(1)),
        p95Ms: Number(percentile(sorted, 95).toFixed(1)),
        maxMs: Number((sorted[sorted.length - 1] || 0).toFixed(1))
      };
    }

    const reportPath = path.resolve(__dirname, '..', 'load-test-report.json');
    fs.writeFileSync(reportPath, JSON.stringify(summary, null, 2), 'utf8');

    console.log('\n================ YUKLAMA TESTI NATIJALARI ================');
    console.log(`Virtual foydalanuvchilar : ${summary.concurrentUsers} ta (bir vaqtda)`);
    console.log(`Jami so'rovlar           : ${summary.totalRequests} ta (6 bosqich × ${users})`);
    console.log(`Muvaffaqiyatli (2xx)     : ${summary.succeeded} ta (${(100 - summary.errorRatePct).toFixed(2)}%)`);
    console.log(`Xatoliklar               : ${summary.failed} ta (${summary.errorRatePct}%)`);
    console.log(`Umumiy davomiylik        : ${summary.totalDurationSec} soniya`);
    console.log(`O'tkazuvchanlik (RPS)    : ${summary.throughputRps} req/sec`);
    console.log(
      `Kechikish (Latency ms)   : min=${summary.latencyMs.min} | p50=${summary.latencyMs.p50} | avg=${summary.latencyMs.avg} | p95=${summary.latencyMs.p95} | p99=${summary.latencyMs.p99} | max=${summary.latencyMs.max}`
    );
    console.log('\nEndpointlar kesimida:');
    for (const [ep, m] of Object.entries(summary.endpoints)) {
      console.log(`  - ${ep.padEnd(26)} ok=${m.ok}/${m.total} | avg=${m.avgMs}ms | p95=${m.p95Ms}ms | max=${m.maxMs}ms`);
    }
    console.log('==========================================================\n');

    if (process.env.GITHUB_STEP_SUMMARY) {
      const mdLines = [
        `## 🚀 P11 TechFix — ${summary.concurrentUsers} Foydalanuvchilik Yuklama Testi (Load Test)`,
        '',
        '| Ko‘rsatkich | Qiymat |',
        '|---|---|',
        `| Bir vaqtdagi foydalanuvchilar | **${summary.concurrentUsers} ta** |`,
        `| Jami HTTP so‘rovlar | **${summary.totalRequests} ta** |`,
        `| Muvaffaqiyatli (2xx) | **${summary.succeeded} ta (${(100 - summary.errorRatePct).toFixed(2)}%)** |`,
        `| Xatoliklar | **${summary.failed} ta (${summary.errorRatePct}%)** |`,
        `| Umumiy vaqt | **${summary.totalDurationSec} soniya** |`,
        `| O‘tkazuvchanlik (Throughput) | **${summary.throughputRps} req/sec** |`,
        `| Latency (p50 / p95 / p99) | **${summary.latencyMs.p50} ms / ${summary.latencyMs.p95} ms / ${summary.latencyMs.p99} ms** |`,
        '',
        '### Endpointlar bo‘yicha natijalar',
        '| Endpoint | Muvaffaqiyatli | O‘rtacha (avg) | p95 | Maksimal |',
        '|---|---:|---:|---:|---:|',
        ...Object.entries(summary.endpoints).map(
          ([ep, m]) => `| \`${ep}\` | ${m.ok} / ${m.total} | ${m.avgMs} ms | ${m.p95Ms} ms | ${m.maxMs} ms |`
        )
      ];
      fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, mdLines.join('\n') + '\n', 'utf8');
    }

    if (summary.errorRatePct > 1) {
      console.error(`[XATO] Xatolik ulushi SLA chegarasidan (1%) oshdi: ${summary.errorRatePct}%`);
      process.exitCode = 1;
    }
  } finally {
    agent.destroy();
    await new Promise((resolve) => server.close(resolve));
  }
}

main().catch((err) => {
  console.error('[LOAD TEST XATOSI]', err);
  process.exit(1);
});
