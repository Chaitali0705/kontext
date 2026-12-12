// server/prisma/seed.ts

import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

async function main() {
  console.log('🌱 Starting seed...');

  // 1. Create a Team (idempotent: reuse by name if the seed is re-run)
  const existingTeam = await prisma.team.findFirst({ where: { name: 'Kontext Builders' } });
  const team = existingTeam
    ? existingTeam
    : await prisma.team.create({ data: { name: 'Kontext Builders' } });

  // 2. Create a User (Alice)
  const user = await prisma.user.upsert({
    where: { email: 'alice@kontext.app' },
    update: { name: 'Alice Engineer', teamId: team.id },
    create: {
      email: 'alice@kontext.app',
      name: 'Alice Engineer',
      teamId: team.id,
    },
  });

  console.log(`👤 Created user: ${user.name}`);

  // 2b. Create the system/bot user that authors auto-ingested records
  // (GitHub/Jira/Slack). Replaces the old prisma.user.findFirst() author hack.
  const botUser = await prisma.user.upsert({
    where: { email: 'bot@kontext.app' },
    update: { isSystem: true },
    create: {
      email: 'bot@kontext.app',
      name: 'Kontext Ingestion Bot',
      teamId: team.id,
      isSystem: true,
    },
  });

  console.log(`🤖 Created system user: ${botUser.name}`);

  // 3. Create a Project Context (idempotent: reuse by name if re-run)
  const existingContext = await prisma.context.findFirst({ where: { name: 'Kontext MVP', teamId: team.id } });
  const context = existingContext
    ? existingContext
    : await prisma.context.create({
        data: {
          name: 'Kontext MVP',
          description: 'Building the Context Moat for the Hackathon',
          teamId: team.id,
        },
      });

  console.log(`📂 Created context: ${context.name}`);

  // 3b. Map an external source -> this Context so auto-ingestion knows where
  // GitHub events for the repo should land. externalKey = repo full_name.
  const ingestionSource = await prisma.ingestionSource.upsert({
    where: { source_externalKey: { source: 'github', externalKey: 'Chaitali0705/kontext' } },
    update: { contextId: context.id, active: true },
    create: {
      source: 'github',
      externalKey: 'Chaitali0705/kontext',
      contextId: context.id,
      active: true,
    },
  });

  console.log(`🔌 Created ingestion source: ${ingestionSource.source}:${ingestionSource.externalKey}`);

  // 4. Create a Decision (The Moat!) — skip if a sample already exists (idempotent)
  const existingDecision = await prisma.decision.findFirst({
    where: { title: 'Use PostgreSQL + pgvector', contextId: context.id },
  });
  const decision = existingDecision
    ? existingDecision
    : await prisma.decision.create({
        data: {
          title: 'Use PostgreSQL + pgvector',
          content: 'We need a vector database for similarity search.',
          rationale: 'Postgres offers pgvector which lets us keep relational data and vectors in one place, avoiding the complexity of a separate Pinecone instance.',
          tags: ['database', 'architecture', 'vector'],
          constraints: ['Hackathon timeframe', 'Free tier availability'],
          alternatives: ['Pinecone', 'Weaviate', 'Mongo Atlas'],
          outcome: 'success',
          contextId: context.id,
          authorId: user.id,
        },
      });

  console.log(`🧠 Created decision: ${decision.title}`);

  // 5. Create a Failure Log (Learning) — skip if it already exists (idempotent)
  const existingFailure = await prisma.failure.findFirst({
    where: { title: 'Docker on Windows', contextId: context.id },
  });
  if (!existingFailure) {
    await prisma.failure.create({
      data: {
        title: 'Docker on Windows',
        whatFailed: 'Docker Desktop installation',
        whyFailed: 'WSL2 conflicts and resource heaviness.',
        costEstimate: 4, // 4 hours lost
        contextId: context.id,
        authorId: user.id,
      },
    });
  }

  console.log(`⚠️ Created failure log: Docker on Windows`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });