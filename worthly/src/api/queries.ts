import { queryOptions } from '@tanstack/react-query'
import { getProductById, getProductCategories, getProducts } from './products'

export type ProductListParams = {
  search?: string
  limit?: number
  offset?: number
  category?: string
  sortBy?: string
}

export const productQueryKeys = {
  all: ['products'] as const,
  lists: () => [...productQueryKeys.all, 'list'] as const,
  list: (params: ProductListParams) =>
    [
      ...productQueryKeys.lists(),
      {
        search: params.search?.trim() ?? '',
        limit: params.limit ?? 50,
        offset: params.offset ?? 0,
        category: params.category ?? null,
        sortBy: params.sortBy ?? 'name',
      },
    ] as const,
  details: () => [...productQueryKeys.all, 'detail'] as const,
  detail: (productId: number) => [...productQueryKeys.details(), productId] as const,
  categories: ['product-categories'] as const,
}

export const productQueries = {
  list: (params: ProductListParams) =>
    queryOptions({
      queryKey: productQueryKeys.list(params),
      queryFn: () =>
        getProducts(
          params.search,
          params.limit,
          params.offset,
          params.category,
          params.sortBy,
        ),
    }),
  byId: (productId: number) =>
    queryOptions({
      queryKey: productQueryKeys.detail(productId),
      queryFn: () => getProductById(productId),
    }),
  categories: () =>
    queryOptions({
      queryKey: productQueryKeys.categories,
      queryFn: getProductCategories,
    }),
}
