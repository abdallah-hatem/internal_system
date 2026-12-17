/**
 * Give an existing partner a real sign-in: his email and a password.
 * Run through `scripts/prod-set-login.sh`, which asks for the password on the
 * terminal; the password arrives on stdin, never on the command line.
 *
 *   echo "$password" | DATABASE_URL=… npx ts-node --transpile-only \
 *     --compiler-options '{"module":"commonjs"}' \
 *     prisma/one-off/set-login.ts "<display name>" "<email>" [--production]
 *
 * Refuses unless the name is exactly one active core partner, the email is
 * free, and the password meets the rule (§20). Signs him out everywhere.
 */
// eslint-disable-next-line @typescript-eslint/no-restricted-imports -- a one-off script owns its own client
import { PrismaClient } from '@prisma/client';
import * as bcrypt from 'bcrypt';
import { isStrongPassword } from '../../src/common/password-rule';
import { assertTarget } from './2026-10-23-cyc-0001-extras.guards';

async function readStdin(): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const c of process.stdin) chunks.push(c as Buffer);
  return Buffer.concat(chunks)
    .toString('utf8')
    .replace(/\r?\n$/, '');
}

async function main() {
  const argv = process.argv.slice(2);
  const [name, rawEmail] = argv.filter((a) => !a.startsWith('--'));
  if (!name || !rawEmail)
    throw new Error('Usage: set-login.ts "<name>" "<email>" [--production]');
  const email = rawEmail.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
    throw new Error(`Not an email: ${email}`);
  const target = assertTarget(process.env.DATABASE_URL, argv);
  const password = await readStdin();
  if (!isStrongPassword(password))
    throw new Error(
      'Password too weak: at least 8 characters, with at least one letter and one digit.',
    );

  const prisma = new PrismaClient();
  try {
    const partners = await prisma.partner.findMany({
      where: {
        displayName: name,
        active: true,
        user: { role: 'CORE_PARTNER', status: 'ACTIVE' },
      },
      select: { userId: true },
    });
    if (partners.length !== 1)
      throw new Error(
        `Expected one active core partner called ${name}, found ${partners.length}.`,
      );
    const userId = partners[0].userId;
    const taken = await prisma.user.findFirst({
      where: { email, id: { not: userId } },
      select: { id: true },
    });
    if (taken) throw new Error(`${email} is already someone else's login.`);
    const passwordHash = await bcrypt.hash(password, 12);
    await prisma.$transaction([
      prisma.user.update({
        where: { id: userId },
        data: { email, passwordHash },
      }),
      prisma.sessionRefreshToken.updateMany({
        where: { userId, revokedAt: null },
        data: { revokedAt: new Date() },
      }),
      prisma.auditLog.create({
        data: {
          actorUserId: null,
          action: 'UPDATE',
          entityType: 'User',
          entityId: userId,
          afterJson: {
            email,
            passwordSet: true,
            by: 'scripts/prod-set-login.sh',
          },
        },
      }),
    ]);
    console.log(
      `Done: ${name} signs in as ${email} on ${target.db}${target.production ? ' (PRODUCTION)' : ''}.`,
    );
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((err: unknown) => {
  console.error('\nFAILED:', err instanceof Error ? err.message : err);
  process.exitCode = 1;
});
