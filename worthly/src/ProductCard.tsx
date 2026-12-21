import { Bookmark, Package, ArrowUpRight } from 'lucide-react'
import type { ApiProduct } from './api/products'

type ProductCardProps = {
  product: ApiProduct
  saved: boolean
  onToggleSaved: () => void
  onView: () => void
}

function ProductCard({ product, saved, onToggleSaved, onView }: ProductCardProps) {
  return (
    <article className="group flex h-full flex-col overflow-hidden rounded-2xl border border-(--border) bg-(--surface) transition duration-200 hover:-translate-y-1 hover:border-[#16a36a]/50 hover:shadow-xl hover:shadow-black/5">
      <button
        type="button"
        onClick={onView}
        className="relative flex aspect-[16/10] w-full items-center justify-center overflow-hidden bg-(--background) text-left"
        aria-label={`View ${product.name} details`}
      >
        {product.image_url ? (
          <img
            src={product.image_url}
            alt={product.name}
            loading="lazy"
            className="h-full w-full object-contain p-5 transition duration-300 group-hover:scale-[1.03]"
          />
        ) : (
          <div className="flex h-full w-full flex-col items-center justify-center gap-2 text-(--muted)">
            <Package size={38} strokeWidth={1.4} />
            <span className="text-xs">Product image unavailable</span>
          </div>
        )}
        <span className="absolute left-3 top-3 rounded-full border border-(--border) bg-(--surface)/90 px-3 py-1 text-xs font-medium text-(--muted) backdrop-blur">
          {product.category}
        </span>
      </button>

      <div className="flex flex-1 flex-col p-5">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-xs font-semibold uppercase tracking-wide text-[#16a36a]">
              {product.brand || 'Product'}
            </p>
            <h3 className="mt-2 line-clamp-2 min-h-12 text-base font-semibold leading-6">
              {product.name}
            </h3>
          </div>
          <button
            type="button"
            onClick={onToggleSaved}
            aria-label={saved ? `Remove ${product.name} from watchlist` : `Save ${product.name} to watchlist`}
            aria-pressed={saved}
            className="shrink-0 rounded-xl border border-(--border) p-2.5 text-(--muted) transition hover:border-[#16a36a] hover:text-[#16a36a]"
          >
            <Bookmark size={17} fill={saved ? 'currentColor' : 'none'} />
          </button>
        </div>

        {product.model_number && (
          <p className="mt-2 truncate text-xs text-(--muted)">Model: {product.model_number}</p>
        )}

        <div className="mt-auto flex items-center justify-between gap-3 pt-5">
          <span className="text-xs text-(--muted)">Worthly catalogue</span>
          <button
            type="button"
            onClick={onView}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#16a36a] px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-[#128456]"
          >
            View details <ArrowUpRight size={15} />
          </button>
        </div>
      </div>
    </article>
  )
}

export default ProductCard
