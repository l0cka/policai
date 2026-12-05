import { getArticles } from '@/lib/data-service';
import {
  checkPublicApiRequest,
  enumParam,
  publicApiError,
  publicApiInternalError,
  publicApiJson,
  publicApiOptions,
} from '@/lib/public-api';
import { parseSourceUrl } from '@/lib/source-url';
import { ARTICLE_TYPES } from '@/types';

export async function GET(request: Request) {
  const limited = await checkPublicApiRequest(request);
  if (limited) return limited;

  try {
    const { searchParams } = parseSourceUrl(request.url);
    const type = enumParam(searchParams, 'type', ARTICLE_TYPES);
    if (type.error) return type.error;

    const citing = searchParams.get('citing')?.trim() || undefined;
    const search = searchParams.get('search')?.trim() || undefined;
    if (search && search.length > 200) {
      return publicApiError('Search must be 200 characters or fewer.');
    }

    const articles = await getArticles({ type: type.value, citing });
    const query = search?.toLowerCase();
    const filtered = query
      ? articles.filter(
          (article) =>
            article.title.toLowerCase().includes(query) ||
            article.summary.toLowerCase().includes(query) ||
            article.slug.toLowerCase().includes(query),
        )
      : articles;

    const data = filtered.map(({ body: _body, ...metadata }) => metadata);

    return publicApiJson({
      data,
      total: data.length,
      success: true,
    });
  } catch (error) {
    return publicApiInternalError('analysis', error);
  }
}

export function OPTIONS() {
  return publicApiOptions();
}
