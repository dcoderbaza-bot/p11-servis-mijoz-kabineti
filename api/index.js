'use strict';

const { createRequestHandler } = require('../backend/server');

const hasPostgres = Boolean(process.env.DATABASE_URL || process.env.POSTGRES_URL);
const handler = createRequestHandler({ inMemory: !hasPostgres });

module.exports = handler;
