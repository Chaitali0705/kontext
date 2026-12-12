// server/src/backfill-embeddings.ts
// One-off maintenance script: fill embeddings for existing Decision/Failure rows
// and (re)build the KnowledgeEdge graph for every context.
//
// Usage (embeddings come from the configured provider — set env accordingly):
//   LLM_PROVIDER=gemini GEMINI_API_KEY=... npx ts-node src/backfill-embeddings.ts
//   LLM_PROVIDER=mock                        npx ts-node src/backfill-embeddings.ts
//
// Safe to re-run: rows that already have embeddings are skipped, and edges are
// recomputed idempotently.

import { PrismaClient } from '@prisma/client';
import { recomputeEdges } from './utils/edgeService';

const prisma = new PrismaClient();

async function main() {
    const contexts = await prisma.context.findMany({ select: { id: true, name: true } });
    console.log(`🔁 Backfilling embeddings + edges for ${contexts.length} context(s)...`);

    for (const c of contexts) {
        const { nodes, edges } = await recomputeEdges(prisma, c.id);
        console.log(`  • [${c.name}] embedded ${nodes} node(s), wrote ${edges} edge(s)`);
    }

    console.log('✅ Backfill complete.');
}

main()
    .catch((e) => {
        console.error('BACKFILL ERROR:', e);
        process.exit(1);
    })
    .finally(async () => {
        await prisma.$disconnect();
    });
