/**
 * Kostenschatting van een zoekactie — puur rekenwerk, ook in de browser bruikbaar.
 * Google rekent per Text Search-request (max. 20 resultaten per request,
 * max. 3 pagina's = 60 resultaten per zoekterm).
 */
export const RESULTS_PER_PAGE = 20;
export const MAX_PAGES_PER_QUERY = 3;

export interface SearchPlan {
  categories: number;
  perCategory: number;
  pageSize: number;
  pagesPerCategory: number;
  requests: number; // incl. eventuele locatie-opzoeking
  maxResultsReachable: number;
  estimatedCostUsd: number;
}

export function planSearch(input: {
  categories: number;
  maxResults: number;
  pricePer1000Usd: number;
  needsGeocode: boolean;
}): SearchPlan {
  const categories = Math.max(1, input.categories);
  const perCategory = Math.max(1, Math.ceil(input.maxResults / categories));
  const pageSize = Math.min(RESULTS_PER_PAGE, perCategory);
  const pagesPerCategory = Math.min(MAX_PAGES_PER_QUERY, Math.ceil(perCategory / pageSize));
  const requests = categories * pagesPerCategory + (input.needsGeocode ? 1 : 0);
  return {
    categories,
    perCategory,
    pageSize,
    pagesPerCategory,
    requests,
    maxResultsReachable: Math.min(input.maxResults, categories * pagesPerCategory * pageSize),
    estimatedCostUsd: Math.round(requests * input.pricePer1000Usd * 10) / 10000,
  };
}
