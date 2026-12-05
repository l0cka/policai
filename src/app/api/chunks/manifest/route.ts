import { getChunksManifest } from '@/lib/chunks/store';
import { getPolicies } from '@/lib/data-service';
import {
  checkPublicApiRequest,
  publicApiInternalError,
  publicApiJson,
  publicApiOptions,
} from '@/lib/public-api';

export async function GET(request: Request) {
  const limited = await checkPublicApiRequest(request);
  if (limited) return limited;

  try {
    const [manifest, publicPolicies] = await Promise.all([
      getChunksManifest(),
      getPolicies(),
    ]);
    const publicIds = new Set(publicPolicies.map((policy) => policy.id));
    const publicEntries = manifest.entries.filter((entry) =>
      publicIds.has(entry.policyId),
    );

    return publicApiJson({
      success: true,
      data: {
        schemaVersion: manifest.schemaVersion,
        generatedAt: manifest.generatedAt,
        embeddingModel: manifest.embeddingModel,
        embeddingDimensions: manifest.embeddingDimensions,
        totalPoliciesInRegister: publicPolicies.length,
        indexedPolicies: publicEntries.length,
        totalChunks: publicEntries.reduce((sum, entry) => sum + entry.chunkCount, 0),
        entries: publicEntries,
      },
    });
  } catch (error) {
    return publicApiInternalError('chunks/manifest', error);
  }
}

export function OPTIONS() {
  return publicApiOptions();
}
