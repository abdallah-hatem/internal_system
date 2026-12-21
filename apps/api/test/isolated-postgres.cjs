// CI migrates one empty local database. Clone it per integration suite so
// another file's costs, balances and partners cannot change the expected books.
const { TestEnvironment } = require('jest-environment-node');
const { randomUUID } = require('node:crypto');
const { PrismaClient } = require('@prisma/client');

module.exports = class IsolatedPostgres extends TestEnvironment {
  constructor(config, context) {
    super(config, context);
    this.integration = context.testPath.endsWith('.db.spec.ts');
  }

  async setup() {
    await super.setup();
    if (!this.integration) return;
    const env = this.global.process.env;
    const url = new URL(env.INTEGRATION_DATABASE_URL);
    if (
      !['localhost', '127.0.0.1'].includes(url.hostname) ||
      url.pathname !== '/motorcycle_parts_jest_template'
    ) {
      throw new Error('Expected the local CI database template');
    }
    const name = 'motorcycle_parts_test_' + randomUUID().replaceAll('-', '');
    url.pathname = '/postgres';
    this.admin = new PrismaClient({ datasourceUrl: url.href });
    try {
      await this.admin.$executeRawUnsafe(
        `CREATE DATABASE "${name}" TEMPLATE motorcycle_parts_jest_template`,
      );
      this.created = name;
      url.pathname = '/' + name;
      env.INTEGRATION_DATABASE_URL = url.href;
    } catch (error) {
      await this.admin.$disconnect();
      throw error;
    }
  }

  async teardown() {
    try {
      if (this.created) {
        await this.admin.$executeRawUnsafe(`DROP DATABASE "${this.created}"`);
      }
    } finally {
      await this.admin?.$disconnect();
      await super.teardown();
    }
  }
};
